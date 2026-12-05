import pandas as pd
from sqlalchemy import text
from pipeline.db import get_engine
from pipeline.inference.indobert_onnx import IndoBERTSentimentONNX

def run_sentiment_scoring(unpooled: bool = False):
    engine = get_engine(unpooled=unpooled)
    df = pd.read_sql("""
        SELECT comment_id, clean_text
        FROM sentiment_stream
        WHERE sentiment_label IS NULL AND clean_text IS NOT NULL
    """, engine)

    if df.empty:
        print("Seluruh komentar di Neon sudah memiliki skor sentimen.")
        return

    print(f"Memulai inferensi ONNX INT8 untuk {len(df)} komentar...")
    scorer = IndoBERTSentimentONNX()
    preds = scorer.predict_batch(df["clean_text"].tolist(), batch_size=32)

    update_sql = text("""
        UPDATE sentiment_stream
        SET sentiment_label = :sentiment_label,
            prob_neg = :prob_neg,
            prob_neu = :prob_neu,
            prob_pos = :prob_pos,
            sentiment_score = :sentiment_score,
            inference_latency_ms = :inference_latency_ms
        WHERE comment_id = :comment_id;
    """)

    records = []
    for cid, pred in zip(df["comment_id"].tolist(), preds):
        records.append({"comment_id": cid, **pred})

    with engine.begin() as conn:
        conn.execute(update_sql, records)

    avg_latency = sum(r["inference_latency_ms"] for r in records) / len(records)
    print(f"Selesai! {len(records)} komentar diperbarui di Neon.")
    print(f"Rata-rata latensi inferensi CPU: {avg_latency:.2f} ms/komentar")

if __name__ == "__main__":
    run_sentiment_scoring(unpooled=True)