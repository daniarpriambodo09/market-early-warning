import re
import numpy as np
import pandas as pd
from sklearn.cluster import MiniBatchKMeans
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import StandardScaler
from sqlalchemy import text
from pipeline.db import get_engine

INDONESIAN_STOPWORDS = {
    "yang", "dan", "di", "ke", "dari", "ini", "itu", "untuk", "pada", "tidak",
    "bisa", "ada", "atau", "dengan", "juga", "akan", "karena", "sudah", "saya",
    "kita", "kami", "mereka", "anda", "dia", "apa", "siapa", "mana", "kapan",
    "bagaimana", "kenapa", "mengapa", "sebagai", "oleh", "dalam", "atas",
    "bawah", "antara", "seperti", "hanya", "saja", "lebih", "kurang", "sangat",
    "sekali", "banyak", "sedikit", "semua", "setiap", "harus", "wajib", "boleh",
    "perlu", "mau", "ingin", "sudah", "belum", "masih", "sedang", "telah",
    "pernah", "akan", "jika", "kalau", "bila", "agar", "supaya", "tetapi",
    "tapi", "namun", "melainkan", "sedangkan", "padahal", "walaupun", "meski",
    "meskipun", "karena", "sebab", "akibat", "sehingga", "maka", "jadi",
    "lagi", "pula", "pun", "lah", "kah", "tah", "nya", "ku", "mu",
    "yg", "ga", "gak", "gk", "ngga", "nggak", "aja", "kalo", "kl", "tp",
    "udah", "sdh", "krn", "bgt", "nih", "sih", "dong", "deh", "ya", "yah",
    "pake", "banget", "udh", "emg", "emang", "sampe", "bkn", "jgn", "knp",
    "kok", "mah", "tuh", "gitu", "gini", "doang", "cuma", "cuman",
    "bang", "pak", "bu", "mas", "mbak", "bro", "bos", "om", "dll", "dsb",
    "rp", "pt", "tbk", "com", "co", "id", "www", "http", "https", "amp",
    "hari", "tahun", "bulan", "minggu", "jam", "menit", "lalu", "nanti",
    "sekarang", "skrg", "kemarin", "besok", "saat", "waktu", "hal", "orang",
    "para", "buat", "bikin", "kasih", "lihat", "liat", "tau", "tahu", "bilang",
    "kata", "katanya", "jadi", "sama", "lain", "bukan", "jangan", "tak", "tdk",
    "dgn", "utk", "dr", "pd", "sm", "klo", "biar", "pas", "lg", "blm",
}


def _preprocess_for_tfidf(text_val: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", (text_val or "").lower())
    tokens = [
        t for t in cleaned.split()
        if len(t) >= 3 and t not in INDONESIAN_STOPWORDS and not t.isdigit()
    ]
    return " ".join(tokens)


def run_topic_clustering(unpooled: bool = False, n_clusters: int = 5):
    """
    Membaca korpus teks sentiment_stream 24 jam terakhir (dengan fallback minimal 200 teks terbaru)
    dan mengelompokkannya ke 4-5 klaster isu ekonomi menggunakan TF-IDF + MiniBatchKMeans.
    Memperbarui kolom topic_cluster di Neon PostgreSQL.
    """
    engine = get_engine(unpooled=unpooled)

    df = pd.read_sql(
        """
        SELECT comment_id, clean_text, sentiment_label
        FROM sentiment_stream
        WHERE clean_text IS NOT NULL
          AND sentiment_label IS NOT NULL
          AND published_at >= NOW() - INTERVAL '24 hours'
        ORDER BY published_at DESC
        """,
        engine,
    )

    if len(df) < 25:
        df = pd.read_sql(
            """
            SELECT comment_id, clean_text, sentiment_label
            FROM sentiment_stream
            WHERE clean_text IS NOT NULL
              AND sentiment_label IS NOT NULL
            ORDER BY published_at DESC
            LIMIT 250
            """,
            engine,
        )

    if df.empty:
        print("Topic Clustering: Tidak ada dokumen terskor untuk diklaster.")
        return []

    df["proc_text"] = df["clean_text"].apply(_preprocess_for_tfidf)
    valid_mask = df["proc_text"].str.len() > 0
    df_valid = df[valid_mask].copy()

    if len(df_valid) < 10:
        print("Topic Clustering: Dokumen valid terlalu sedikit setelah stopword filtering.")
        return []

    k = min(n_clusters, max(2, len(df_valid) // 12))
    vectorizer = TfidfVectorizer(
        max_features=800,
        ngram_range=(1, 2),
        min_df=2,
        max_df=0.85,
    )
    X = vectorizer.fit_transform(df_valid["proc_text"])
    if X.shape[1] < k:
        print("Topic Clustering: Fitur TF-IDF terlalu sedikit.")
        return []

    kmeans = MiniBatchKMeans(
        n_clusters=k,
        random_state=42,
        batch_size=128,
        n_init=5,
    )
    labels = kmeans.fit_predict(X)
    df_valid["cluster_id"] = labels

    terms = np.array(vectorizer.get_feature_names_out())
    centers = kmeans.cluster_centers_

    cluster_names: dict[int, str] = {}
    topic_summary = []

    for cid in range(k):
        top_idx = centers[cid].argsort()[::-1][:4]
        top_words = [terms[i] for i in top_idx]
        # Format label ringkas dari 3 kata kunci teratas
        label_str = " · ".join(w.title() for w in top_words[:3])
        cluster_names[cid] = label_str

        sub = df_valid[df_valid["cluster_id"] == cid]
        neg_ratio = float((sub["sentiment_label"] == -1).mean()) if len(sub) > 0 else 0.0
        topic_summary.append(
            {
                "topic_cluster": label_str,
                "keywords": top_words,
                "doc_count": int(len(sub)),
                "negative_ratio": round(neg_ratio, 4),
            }
        )

    df_valid["topic_cluster"] = df_valid["cluster_id"].map(cluster_names)

    update_sql = text("""
        UPDATE sentiment_stream
        SET topic_cluster = :topic_cluster
        WHERE comment_id = :comment_id;
    """)

    records = [
        {"comment_id": row["comment_id"], "topic_cluster": row["topic_cluster"]}
        for _, row in df_valid.iterrows()
    ]

    with engine.begin() as conn:
        conn.execute(update_sql, records)

    print(f"Topic Clustering selesai: {len(records)} dokumen diperbarui ke {k} klaster.")
    return topic_summary


def compute_and_store_anomaly_score(unpooled: bool = False) -> float:
    """
    Menghitung skor anomali (0-100) menggunakan IsolationForest pada fitur gabungan
    pasar (ihsg_return, usdidr_return, ihsg_volatility_1h) dan sentimen
    (negative_ratio_1h, comment_volume_4h), lalu menyimpannya ke early_warning_logs.
    """
    engine = get_engine(unpooled=unpooled)

    df = pd.read_sql(
        """
        SELECT
            bucket_time,
            ihsg_close,
            usdidr_close,
            ihsg_volatility_1h,
            negative_ratio_1h,
            comment_volume
        FROM early_warning_logs
        ORDER BY bucket_time ASC
        """,
        engine,
    )

    if len(df) < 20:
        print("Anomaly Detection: Data early_warning_logs belum cukup (< 20 baris).")
        return 0.0

    for col in ["ihsg_close", "usdidr_close"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df.loc[df[col] <= 0, col] = np.nan
    df[["ihsg_close", "usdidr_close", "ihsg_volatility_1h"]] = (
        df[["ihsg_close", "usdidr_close", "ihsg_volatility_1h"]].ffill().bfill()
    )

    df["ihsg_return"] = np.log(
        df["ihsg_close"].replace(0, np.nan)
        / df["ihsg_close"].shift(1).replace(0, np.nan)
    ).fillna(0.0)
    df["usdidr_return"] = np.log(
        df["usdidr_close"].replace(0, np.nan)
        / df["usdidr_close"].shift(1).replace(0, np.nan)
    ).fillna(0.0)
    df["comment_volume_4h"] = df["comment_volume"].rolling(16, min_periods=1).sum()

    feature_cols = [
        "ihsg_return",
        "usdidr_return",
        "ihsg_volatility_1h",
        "negative_ratio_1h",
        "comment_volume_4h",
    ]
    X = df[feature_cols].fillna(0.0).values

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    iso = IsolationForest(
        n_estimators=150,
        contamination=0.05,
        random_state=42,
    )
    iso.fit(X_scaled)

    # decision_function: positif = normal, negatif = anomali
    raw_scores = iso.decision_function(X_scaled)
    # Normalisasi terbalik ke skala 0..100 (semakin tinggi semakin anomali)
    s_min = float(np.percentile(raw_scores, 1))
    s_max = float(np.percentile(raw_scores, 99))
    denom = (s_max - s_min) if (s_max - s_min) > 1e-6 else 1.0

    anomaly_scores = np.clip(((s_max - raw_scores) / denom) * 100.0, 0.0, 100.0)
    df["anomaly_score"] = np.round(anomaly_scores, 2)

    # Perbarui seluruh bucket yang anomaly_score-nya NULL + bucket terbaru
    to_update = df.tail(96)
    update_sql = text("""
        UPDATE early_warning_logs
        SET anomaly_score = :anomaly_score
        WHERE bucket_time = :bucket_time;
    """)

    records = [
        {
            "bucket_time": row["bucket_time"].to_pydatetime(),
            "anomaly_score": float(row["anomaly_score"]),
        }
        for _, row in to_update.iterrows()
    ]

    with engine.begin() as conn:
        conn.execute(update_sql, records)

    latest_score = float(df["anomaly_score"].iloc[-1])
    print(f"Anomaly Detection (IsolationForest): Skor anomali terbaru = {latest_score:.2f}/100")
    return latest_score


if __name__ == "__main__":
    run_topic_clustering(unpooled=True)
    compute_and_store_anomaly_score(unpooled=True)
