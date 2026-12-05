import json
import time
import joblib
import numpy as np
import pandas as pd
from datetime import datetime, timezone
from sqlalchemy import text

from pipeline.db import get_engine
from pipeline.collectors.market_fetcher import fetch_and_store_market
from pipeline.collectors.youtube_fetcher import fetch_and_store_youtube
from pipeline.collectors.news_rss_fetcher import fetch_and_store_news_rss
from pipeline.inference.score_comments import run_sentiment_scoring
from pipeline.inference.topic_and_anomaly import (
    run_topic_clustering,
    compute_and_store_anomaly_score,
)
from pipeline.inference.quant_analytics import run_quant_analytics


def infer_latest_warning():
    engine = get_engine(unpooled=True)
    model = joblib.load("ml_training/models/lightgbm_ew/lgbm_early_warning.joblib")
    with open("ml_training/models/lightgbm_ew/metadata.json", "r") as f:
        meta = json.load(f)
    feature_cols = meta["feature_cols"]

    # Ambil data sentimen & pasar 24 jam terakhir untuk menghitung rolling window secara akurat
    df_sent = pd.read_sql("""
        SELECT published_at, sentiment_label, sentiment_score, like_count
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
          AND published_at >= NOW() - INTERVAL '24 hours'
        ORDER BY published_at ASC
    """, engine)

    df_mkt = pd.read_sql("""
        SELECT tick_time, ticker, close_price, log_return, realized_volatility
        FROM market_ticks
        WHERE ticker IN ('^JKSE', 'IDR=X')
          AND tick_time >= NOW() - INTERVAL '7 days'
        ORDER BY tick_time ASC
    """, engine)

    now_bucket = pd.Timestamp.now(tz="UTC").floor("15min")
    start_bucket = now_bucket - pd.Timedelta(hours=12)
    grid = pd.DataFrame({"bucket_time": pd.date_range(start=start_bucket, end=now_bucket, freq="15min", tz="UTC")})

    if not df_sent.empty:
        df_sent["published_at"] = pd.to_datetime(df_sent["published_at"], utc=True)
        df_sent["bucket_time"] = df_sent["published_at"].dt.floor("15min")
        df_sent["is_neg"] = (df_sent["sentiment_label"] == -1).astype(int)
        df_sent["weight"] = np.log1p(df_sent["like_count"].clip(lower=0)) + 1.0
        df_sent["weighted_score"] = df_sent["sentiment_score"] * df_sent["weight"]

        agg_sent = df_sent.groupby("bucket_time").agg(
            comment_volume=("sentiment_score", "count"),
            avg_sentiment_15m=("sentiment_score", "mean"),
            weighted_sum=("weighted_score", "sum"),
            weight_total=("weight", "sum"),
            neg_count=("is_neg", "sum")
        ).reset_index()
        df = grid.merge(agg_sent, on="bucket_time", how="left")
    else:
        df = grid.copy()
        for col in ["comment_volume", "avg_sentiment_15m", "weighted_sum", "weight_total", "neg_count"]:
            df[col] = 0.0

    df_mkt["tick_time"] = pd.to_datetime(df_mkt["tick_time"], utc=True)
    df_mkt["bucket_time"] = df_mkt["tick_time"].dt.floor("15min")
    df_mkt = df_mkt.sort_values("tick_time").drop_duplicates(subset=["ticker", "bucket_time"], keep="last")

    ihsg = df_mkt[df_mkt["ticker"] == "^JKSE"][["bucket_time", "close_price", "log_return", "realized_volatility"]].rename(
        columns={"close_price": "ihsg_close", "log_return": "ihsg_return", "realized_volatility": "ihsg_volatility_1h"}
    )
    usdidr = df_mkt[df_mkt["ticker"] == "IDR=X"][["bucket_time", "close_price", "log_return", "realized_volatility"]].rename(
        columns={"close_price": "usdidr_close", "log_return": "usdidr_return", "realized_volatility": "usdidr_volatility_1h"}
    )

    df = df.merge(ihsg, on="bucket_time", how="left").merge(usdidr, on="bucket_time", how="left")
    df = df.sort_values("bucket_time").reset_index(drop=True)

    for col in ["ihsg_close", "usdidr_close"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df.loc[df[col] <= 0, col] = np.nan

    market_cols = ["ihsg_close", "ihsg_volatility_1h", "usdidr_close", "usdidr_volatility_1h"]
    df[market_cols] = df[market_cols].ffill().bfill()

    # Fallback jika seluruh grid 12 jam berada di luar jam bursa (akhir pekan / libur panjang)
    if df["ihsg_close"].isna().any() and not ihsg.empty:
        valid_ihsg = ihsg.dropna(subset=["ihsg_close"])
        valid_ihsg = valid_ihsg[valid_ihsg["ihsg_close"] > 0]
        if not valid_ihsg.empty:
            last_ihsg = valid_ihsg.iloc[-1]
            df["ihsg_close"] = df["ihsg_close"].fillna(float(last_ihsg["ihsg_close"]))
            vol_val = float(last_ihsg["ihsg_volatility_1h"]) if pd.notna(last_ihsg["ihsg_volatility_1h"]) else 0.0
            df["ihsg_volatility_1h"] = df["ihsg_volatility_1h"].fillna(vol_val)

    if df["usdidr_close"].isna().any() and not usdidr.empty:
        valid_fx = usdidr.dropna(subset=["usdidr_close"])
        valid_fx = valid_fx[valid_fx["usdidr_close"] > 0]
        if not valid_fx.empty:
            last_fx = valid_fx.iloc[-1]
            df["usdidr_close"] = df["usdidr_close"].fillna(float(last_fx["usdidr_close"]))
            vol_val = float(last_fx["usdidr_volatility_1h"]) if pd.notna(last_fx["usdidr_volatility_1h"]) else 0.0
            df["usdidr_volatility_1h"] = df["usdidr_volatility_1h"].fillna(vol_val)

    df[["ihsg_return", "usdidr_return", "ihsg_volatility_1h", "usdidr_volatility_1h"]] = (
        df[["ihsg_return", "usdidr_return", "ihsg_volatility_1h", "usdidr_volatility_1h"]].fillna(0.0)
    )
    df[["comment_volume", "avg_sentiment_15m", "weighted_sum", "weight_total", "neg_count"]] = (
        df[["comment_volume", "avg_sentiment_15m", "weighted_sum", "weight_total", "neg_count"]].fillna(0.0)
    )

    vol_1h = df["comment_volume"].rolling(4, min_periods=1).sum()
    df["avg_sentiment_1h"] = (
        (df["avg_sentiment_15m"] * df["comment_volume"]).rolling(4, min_periods=1).sum()
        / vol_1h.replace(0, np.nan)
    ).ffill().fillna(0.0)

    df["weighted_sentiment_1h"] = (
        df["weighted_sum"].rolling(4, min_periods=1).sum()
        / df["weight_total"].rolling(4, min_periods=1).sum().replace(0, np.nan)
    ).ffill().fillna(0.0)

    df["negative_ratio_1h"] = (
        df["neg_count"].rolling(4, min_periods=1).sum()
        / vol_1h.replace(0, np.nan)
    ).ffill().fillna(0.0)

    avg_sent_4h = (
        (df["avg_sentiment_15m"] * df["comment_volume"]).rolling(16, min_periods=1).sum()
        / df["comment_volume"].rolling(16, min_periods=1).sum().replace(0, np.nan)
    ).ffill().fillna(0.0)

    df["sentiment_momentum"] = df["avg_sentiment_1h"] - avg_sent_4h
    df["comment_volume_4h"] = df["comment_volume"].rolling(16, min_periods=1).sum()
    df["hour_utc"] = df["bucket_time"].dt.hour
    df["day_of_week"] = df["bucket_time"].dt.day_of_week

    latest = df.iloc[[-1]]
    probs = model.predict_proba(latest[feature_cols])[0]
    pred_level = int(np.argmax(probs))

    row = latest.iloc[0]
    driver = "negative_ratio_1h" if row["negative_ratio_1h"] > 0.5 else (
        "usdidr_volatility_1h" if row["usdidr_volatility_1h"] > row["ihsg_volatility_1h"] else "ihsg_volatility_1h"
    )

    upsert_sql = text("""
        INSERT INTO early_warning_logs (
            bucket_time, comment_volume, avg_sentiment_15m, avg_sentiment_1h,
            weighted_sentiment_1h, negative_ratio_1h, sentiment_momentum,
            ihsg_close, ihsg_volatility_1h, usdidr_close, usdidr_volatility_1h,
            warning_level, prob_normal, prob_waspada, prob_siaga, top_feature_driver
        )
        VALUES (
            :bucket_time, :comment_volume, :avg_sentiment_15m, :avg_sentiment_1h,
            :weighted_sentiment_1h, :negative_ratio_1h, :sentiment_momentum,
            :ihsg_close, :ihsg_volatility_1h, :usdidr_close, :usdidr_volatility_1h,
            :warning_level, :prob_normal, :prob_waspada, :prob_siaga, :top_feature_driver
        )
        ON CONFLICT (bucket_time) DO UPDATE SET
            comment_volume = EXCLUDED.comment_volume,
            avg_sentiment_15m = EXCLUDED.avg_sentiment_15m,
            avg_sentiment_1h = EXCLUDED.avg_sentiment_1h,
            weighted_sentiment_1h = EXCLUDED.weighted_sentiment_1h,
            negative_ratio_1h = EXCLUDED.negative_ratio_1h,
            sentiment_momentum = EXCLUDED.sentiment_momentum,
            ihsg_close = EXCLUDED.ihsg_close,
            ihsg_volatility_1h = EXCLUDED.ihsg_volatility_1h,
            usdidr_close = EXCLUDED.usdidr_close,
            usdidr_volatility_1h = EXCLUDED.usdidr_volatility_1h,
            warning_level = EXCLUDED.warning_level,
            prob_normal = EXCLUDED.prob_normal,
            prob_waspada = EXCLUDED.prob_waspada,
            prob_siaga = EXCLUDED.prob_siaga,
            top_feature_driver = EXCLUDED.top_feature_driver;
    """)

    with engine.begin() as conn:
        conn.execute(upsert_sql, {
            "bucket_time": row["bucket_time"].to_pydatetime(),
            "comment_volume": int(row["comment_volume"]),
            "avg_sentiment_15m": float(row["avg_sentiment_15m"]),
            "avg_sentiment_1h": float(row["avg_sentiment_1h"]),
            "weighted_sentiment_1h": float(row["weighted_sentiment_1h"]),
            "negative_ratio_1h": float(row["negative_ratio_1h"]),
            "sentiment_momentum": float(row["sentiment_momentum"]),
            "ihsg_close": float(row["ihsg_close"]),
            "ihsg_volatility_1h": float(row["ihsg_volatility_1h"]),
            "usdidr_close": float(row["usdidr_close"]),
            "usdidr_volatility_1h": float(row["usdidr_volatility_1h"]),
            "warning_level": pred_level,
            "prob_normal": float(probs[0]),
            "prob_waspada": float(probs[1]),
            "prob_siaga": float(probs[2]),
            "top_feature_driver": driver
        })

    status_map = {0: "NORMAL", 1: "WASPADA", 2: "SIAGA GEJOLAK"}
    print(f"[{datetime.now(timezone.utc).isoformat()}] Status Terbaru: {status_map[pred_level]} "
          f"(P_Normal={probs[0]:.2f}, P_Waspada={probs[1]:.2f}, P_Siaga={probs[2]:.2f}) | Driver: {driver}")


def run_once():
    print("=== Memulai Siklus Micro-Batch Early Warning ===")
    fetch_and_store_market(period="5d", interval="15m")
    fetch_and_store_youtube(pages_per_channel=1)
    fetch_and_store_news_rss(unpooled=True)
    run_sentiment_scoring(unpooled=True)
    infer_latest_warning()
    run_topic_clustering(unpooled=True)
    compute_and_store_anomaly_score(unpooled=True)
    run_quant_analytics(unpooled=True)
    print("=== Siklus Selesai ===\n")


if __name__ == "__main__":
    import sys
    if "--daemon" in sys.argv:
        while True:
            try:
                run_once()
            except Exception as e:
                print(f"[ERROR Siklus]: {e}")
            time.sleep(900)  # Jalankan setiap 15 menit (900 detik)
    else:
        run_once()