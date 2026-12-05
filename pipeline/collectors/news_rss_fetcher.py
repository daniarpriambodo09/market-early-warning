import hashlib
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import requests
from sqlalchemy import text
from pipeline.db import get_engine

RSS_FEEDS = [
    {
        "source_id": "rss_google_news_ekonomi",
        "channel_name": "Google News Ekonomi",
        "url": "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=id&gl=ID&ceid=ID:id",
    },
    {
        "source_id": "rss_antara_ekonomi",
        "channel_name": "Antara Ekonomi",
        "url": "https://www.antaranews.com/rss/ekonomi.xml",
    },
    {
        "source_id": "rss_cnbc_market",
        "channel_name": "CNBC Indonesia",
        "url": "https://www.cnbcindonesia.com/market/rss",
    },
    {
        "source_id": "rss_kontan_investasi",
        "channel_name": "Kontan",
        "url": "https://rss.kontan.co.id/news/investasi",
    },
]


def _clean_headline(raw: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", raw or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _parse_pubdate(pub_str: str | None) -> datetime:
    if not pub_str:
        return datetime.now(timezone.utc)
    try:
        dt = parsedate_to_datetime(pub_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def fetch_and_store_news_rss(max_items_per_feed: int = 20, unpooled: bool = False):
    """Menarik headline berita ekonomi Indonesia dari RSS publik ke tabel sentiment_stream."""
    engine = get_engine(unpooled=unpooled)

    upsert_source_sql = text("""
        INSERT INTO monitored_sources (source_id, platform, channel_name, title, published_at)
        VALUES (:source_id, 'Portal Berita', :channel_name, :title, :published_at)
        ON CONFLICT (source_id) DO UPDATE SET
            title = EXCLUDED.title,
            is_active = TRUE;
    """)

    upsert_news_sql = text("""
        INSERT INTO sentiment_stream (
            comment_id, source_id, published_at, raw_text, clean_text, like_count,
            platform, channel_name, source_url
        )
        VALUES (
            :comment_id, :source_id, :published_at, :raw_text, :clean_text, 0,
            'Portal Berita', :channel_name, :source_url
        )
        ON CONFLICT (comment_id) DO UPDATE SET
            platform = EXCLUDED.platform,
            channel_name = EXCLUDED.channel_name,
            source_url = EXCLUDED.source_url;
    """)

    total_stored = 0
    headers = {"User-Agent": "GarudaPulse-MarketEarlyWarning/1.0"}

    for feed in RSS_FEEDS:
        try:
            resp = requests.get(feed["url"], headers=headers, timeout=12)
            resp.raise_for_status()
            root = ET.fromstring(resp.content)
        except Exception as e:
            print(f"  -> Lewati RSS {feed['channel_name']}: {e}")
            continue

        items = root.findall(".//item")[:max_items_per_feed]
        if not items:
            continue

        with engine.begin() as conn:
            conn.execute(
                upsert_source_sql,
                {
                    "source_id": feed["source_id"],
                    "channel_name": feed["channel_name"],
                    "title": f"RSS Feed {feed['channel_name']}",
                    "published_at": datetime.now(timezone.utc),
                },
            )

        records = []
        for item in items:
            title_raw = item.findtext("title") or ""
            link = (item.findtext("link") or "").strip()
            pub_dt = _parse_pubdate(item.findtext("pubDate"))
            clean_title = _clean_headline(title_raw)
            if len(clean_title) < 10:
                continue

            # Untuk Google News, ekstrak nama media asli jika ada suffix " - NamaMedia"
            channel_label = feed["channel_name"]
            if feed["source_id"] == "rss_google_news_ekonomi" and " - " in clean_title:
                parts = clean_title.rsplit(" - ", 1)
                if len(parts[1]) <= 32:
                    clean_title = parts[0].strip()
                    channel_label = parts[1].strip()

            uid_seed = f"{feed['source_id']}:{link or clean_title}"
            comment_id = "rss_" + hashlib.sha256(uid_seed.encode("utf-8")).hexdigest()[:24]

            records.append(
                {
                    "comment_id": comment_id,
                    "source_id": feed["source_id"],
                    "published_at": pub_dt,
                    "raw_text": title_raw,
                    "clean_text": clean_title,
                    "channel_name": channel_label,
                    "source_url": link or feed["url"],
                }
            )

        if records:
            with engine.begin() as conn:
                conn.execute(upsert_news_sql, records)
            total_stored += len(records)
            print(f"  -> RSS {feed['channel_name']}: {len(records)} berita disimpan.")

    print(f"Selesai tarik RSS Portal Berita! Total {total_stored} headline tersimpan di Neon.")
    return total_stored


if __name__ == "__main__":
    fetch_and_store_news_rss(unpooled=True)
