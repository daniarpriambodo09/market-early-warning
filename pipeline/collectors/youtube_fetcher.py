import os
import re
from datetime import datetime
from dotenv import load_dotenv
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from sqlalchemy import text
from pipeline.db import get_engine

load_dotenv()

# Langsung gunakan Uploads Playlist ID agar hemat kuota & 100% akurat
# (Prefix 'UU' adalah uploads playlist dari Channel ID 'UC...')
TARGET_PLAYLISTS = [
    {"channel_name": "CNBC Indonesia", "uploads_id": "UUu3V4f94_eH203a6220143A"},
    {"channel_name": "Kontan TV", "uploads_id": "UU7H-czpqOvWWtWeYc_Sfsxw"},
    {"channel_name": "Bisniscom", "uploads_id": "UUkbPZYboMBv-IiqFFu995bA"},
    {"channel_name": "KompasTV", "uploads_id": "UU5BMIWZe9isJXLZZWPWvBlg"},
    {"channel_name": "Metro TV", "uploads_id": "UUzl0OrB3-ehunyotIQvK77A"},
]

ECON_KEYWORDS = [
    "ihsg", "saham", "rupiah", "kurs", "dolar", "usd", "idr",
    "inflasi", "bi rate", "suku bunga", "bank indonesia", "the fed",
    "ekonomi", "resesi", "ekspor", "impor", "apbn", "pajak",
    "emas", "minyak", "komoditas", "bursa", "bei", "idx", "investasi",
    "bank", "perbankan", "kredit", "utang", "pdb", "pertumbuhan", "s&p", "asing"
]

def get_youtube_client():
    api_key = os.getenv("YOUTUBE_API_KEY")
    if not api_key:
        raise ValueError("YOUTUBE_API_KEY belum diatur di file .env")
    return build("youtube", "v3", developerKey=api_key)

def clean_comment_text(raw: str) -> str:
    text_clean = re.sub(r"<[^>]+>", " ", raw)
    text_clean = re.sub(r"http\S+|www\.\S+", "", text_clean)
    text_clean = re.sub(r"\s+", " ", text_clean).strip()
    return text_clean

def is_economic_video(title: str) -> bool:
    title_lower = title.lower()
    return any(kw in title_lower for kw in ECON_KEYWORDS)

def fetch_and_store_youtube(
    pages_per_channel: int = 1,
    max_comments_per_video: int = 100,
    unpooled: bool = False
):
    """
    Menarik video ekonomi & komentarnya ke Neon.
    pages_per_channel=1 -> ~50 video terbaru (untuk micro-batch real-time)
    pages_per_channel=6 -> ~300 video terakhir (untuk backfill historis)
    """
    youtube = get_youtube_client()
    engine = get_engine(unpooled=unpooled)

    upsert_source_sql = text("""
        INSERT INTO monitored_sources (source_id, platform, channel_name, title, published_at)
        VALUES (:source_id, 'youtube', :channel_name, :title, :published_at)
        ON CONFLICT (source_id) DO UPDATE SET
            title = EXCLUDED.title,
            is_active = TRUE;
    """)

    upsert_comment_sql = text("""
        INSERT INTO sentiment_stream (
            comment_id, source_id, published_at, raw_text, clean_text, like_count,
            platform, channel_name, source_url
        )
        VALUES (
            :comment_id, :source_id, :published_at, :raw_text, :clean_text, :like_count,
            'YouTube', :channel_name, :source_url
        )
        ON CONFLICT (comment_id) DO UPDATE SET
            like_count = EXCLUDED.like_count,
            platform = EXCLUDED.platform,
            channel_name = EXCLUDED.channel_name,
            source_url = EXCLUDED.source_url;
    """)

    total_videos = 0
    total_comments = 0

    for pl in TARGET_PLAYLISTS:
        print(f"Memeriksa {pl['channel_name']} ({pl['uploads_id']})...")
        next_page_token = None

        for page in range(pages_per_channel):
            try:
                pl_res = youtube.playlistItems().list(
                    part="snippet",
                    playlistId=pl["uploads_id"],
                    maxResults=50,
                    pageToken=next_page_token
                ).execute()
            except HttpError as e:
                print(f"  -> Error playlistItems {pl['channel_name']}: {e}")
                break

            for item in pl_res.get("items", []):
                snippet = item["snippet"]
                video_id = snippet["resourceId"]["videoId"]
                title = snippet["title"]
                published_at = datetime.fromisoformat(snippet["publishedAt"].replace("Z", "+00:00"))

                if not is_economic_video(title):
                    continue

                with engine.begin() as conn:
                    conn.execute(upsert_source_sql, {
                        "source_id": video_id,
                        "channel_name": pl["channel_name"],
                        "title": title,
                        "published_at": published_at
                    })
                total_videos += 1

                try:
                    c_res = youtube.commentThreads().list(
                        part="snippet",
                        videoId=video_id,
                        maxResults=min(max_comments_per_video, 100),
                        order="relevance",
                        textFormat="plainText"
                    ).execute()
                except HttpError:
                    continue

                comment_records = []
                for c_item in c_res.get("items", []):
                    top_comment = c_item["snippet"]["topLevelComment"]
                    c_id = top_comment["id"]
                    c_snip = top_comment["snippet"]
                    raw_text = c_snip.get("textDisplay", "")
                    clean_text = clean_comment_text(raw_text)

                    if len(clean_text) < 4:
                        continue

                    c_pub = datetime.fromisoformat(c_snip["publishedAt"].replace("Z", "+00:00"))
                    comment_records.append({
                        "comment_id": c_id,
                        "source_id": video_id,
                        "published_at": c_pub,
                        "raw_text": raw_text,
                        "clean_text": clean_text,
                        "like_count": int(c_snip.get("likeCount", 0)),
                        "channel_name": pl["channel_name"],
                        "source_url": f"https://www.youtube.com/watch?v={video_id}",
                    })

                if comment_records:
                    with engine.begin() as conn:
                        conn.execute(upsert_comment_sql, comment_records)
                    total_comments += len(comment_records)

            next_page_token = pl_res.get("nextPageToken")
            if not next_page_token:
                break

        print(f"  -> Akumulasi sementara: {total_videos} video ekonomi, {total_comments} komentar.")

    print(f"Selesai Backfill! Total {total_videos} video ekonomi & {total_comments} komentar tersimpan di Neon.")

if __name__ == "__main__":
    # Tarik 5 halaman (250 video terakhir per channel) untuk mengisi korpus historis
    fetch_and_store_youtube(pages_per_channel=5, max_comments_per_video=100, unpooled=True)