import os
import pandas as pd
from pipeline.db import get_engine

os.makedirs("ml_training/data", exist_ok=True)
engine = get_engine(unpooled=True)

# 1. Tarik seluruh komentar YouTube dari Neon
df_comments = pd.read_sql("""
    SELECT comment_id, source_id, published_at, clean_text, like_count
    FROM sentiment_stream
    WHERE clean_text IS NOT NULL AND LENGTH(clean_text) >= 4
    ORDER BY published_at ASC
""", engine)

df_comments.to_csv("ml_training/data/neon_comments_raw.csv", index=False)
print(f"Berhasil ekspor {len(df_comments)} komentar ke ml_training/data/neon_comments_raw.csv")

# 2. Ambil 400 sampel acak untuk pelabelan domain-specific (bisa dilabeli manual / semi-otomatis)
sample_size = min(400, len(df_comments))
df_sample = df_comments.sample(n=sample_size, random_state=42)[["comment_id", "clean_text"]].copy()
df_sample["label"] = ""  # Isi dengan: -1 (Negatif), 0 (Netral), 1 (Positif)
df_sample.to_csv("ml_training/data/youtube_to_label.csv", index=False)
print(f"File pelabelan siap: ml_training/data/youtube_to_label.csv ({sample_size} baris)")