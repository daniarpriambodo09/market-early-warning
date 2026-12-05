import os
import json
import joblib
import numpy as np
import pandas as pd
import lightgbm as lgb
from sqlalchemy import text
from sklearn.model_selection import TimeSeriesSplit
from sklearn.metrics import classification_report, f1_score, recall_score, roc_auc_score
from pipeline.db import get_engine

os.makedirs("ml_training/models/lightgbm_ew", exist_ok=True)
engine = get_engine(unpooled=True)


def build_dataset():
    df_sent = pd.read_sql("""
        SELECT published_at, sentiment_label, sentiment_score, like_count
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
        ORDER BY published_at ASC
    """, engine)

    df_mkt = pd.read_sql("""
        SELECT tick_time, ticker, close_price, log_return, realized_volatility
        FROM market_ticks
        WHERE ticker IN ('^JKSE', 'IDR=X')
        ORDER BY tick_time ASC
    """, engine)

    df_sent["published_at"] = pd.to_datetime(df_sent["published_at"], utc=True)
    df_mkt["tick_time"] = pd.to_datetime(df_mkt["tick_time"], utc=True)

    # 1. Agregasi sentimen ke bucket 15 menit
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

    # 2. Pivot data pasar (^JKSE dan IDR=X) pada resolusi 15 menit
    df_mkt["bucket_time"] = df_mkt["tick_time"].dt.floor("15min")
    df_mkt = df_mkt.sort_values("tick_time").drop_duplicates(subset=["ticker", "bucket_time"], keep="last")

    ihsg = df_mkt[df_mkt["ticker"] == "^JKSE"][["bucket_time", "close_price", "log_return", "realized_volatility"]].rename(
        columns={"close_price": "ihsg_close", "log_return": "ihsg_return", "realized_volatility": "ihsg_volatility_1h"}
    )
    usdidr = df_mkt[df_mkt["ticker"] == "IDR=X"][["bucket_time", "close_price", "log_return", "realized_volatility"]].rename(
        columns={"close_price": "usdidr_close", "log_return": "usdidr_return", "realized_volatility": "usdidr_volatility_1h"}
    )

    # 3. Selaraskan timeline intraday pada rentang aktif pasar & komentar
    sent_start = df_sent["bucket_time"].quantile(0.05).floor("15min")
    min_time = max(sent_start, df_mkt["bucket_time"].min())
    max_time = min(df_sent["bucket_time"].max(), df_mkt["bucket_time"].max())

    grid = pd.DataFrame({"bucket_time": pd.date_range(start=min_time, end=max_time, freq="15min", tz="UTC")})
    df = grid.merge(agg_sent, on="bucket_time", how="left")
    df = df.merge(ihsg, on="bucket_time", how="left")
    df = df.merge(usdidr, on="bucket_time", how="left")

    df[["ihsg_close", "ihsg_volatility_1h", "usdidr_close", "usdidr_volatility_1h"]] = (
        df[["ihsg_close", "ihsg_volatility_1h", "usdidr_close", "usdidr_volatility_1h"]].ffill().bfill()
    )
    df[["ihsg_return", "usdidr_return"]] = df[["ihsg_return", "usdidr_return"]].fillna(0.0)
    df["comment_volume"] = df["comment_volume"].fillna(0).astype(int)
    df["avg_sentiment_15m"] = df["avg_sentiment_15m"].fillna(0.0)
    df["weighted_sum"] = df["weighted_sum"].fillna(0.0)
    df["weight_total"] = df["weight_total"].fillna(0.0)
    df["neg_count"] = df["neg_count"].fillna(0.0)

    # 4. Strict Backward-Looking Rolling Features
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
    df["comment_volume_1h"] = vol_1h
    df["comment_volume_4h"] = df["comment_volume"].rolling(16, min_periods=1).sum()

    df["hour_utc"] = df["bucket_time"].dt.hour
    df["day_of_week"] = df["bucket_time"].dt.day_of_week

    # Simpan salinan lengkap untuk backfill dashboard
    full_timeline = df.copy()

    # 5. Filter hari kerja (Senin-Jumat) & jam aktif perdagangan/pra-bursa (00:00 - 11:00 UTC / 07:00 - 18:00 WIB)
    active_mask = (df["day_of_week"] < 5) & (df["hour_utc"] >= 0) & (df["hour_utc"] <= 11)
    df = df[active_mask].reset_index(drop=True)

    # 6. Target Non-Overlapping: Besarnya pergerakan return & shock pasar murni 1 jam ke depan (t+1 s/d t+4)
    fwd_ihsg_shock = df["ihsg_return"].abs().shift(-1).rolling(4, min_periods=1).sum().shift(-3)
    fwd_idr_shock = df["usdidr_return"].abs().shift(-1).rolling(4, min_periods=1).sum().shift(-3)

    ihsg_z = (fwd_ihsg_shock - fwd_ihsg_shock.mean()) / (fwd_ihsg_shock.std() + 1e-8)
    idr_z = (fwd_idr_shock - fwd_idr_shock.mean()) / (fwd_idr_shock.std() + 1e-8)
    df["future_shock_1h"] = np.maximum(ihsg_z, idr_z)
    df = df.dropna(subset=["future_shock_1h"]).reset_index(drop=True)

    # Ambang kuantil dari 80% data awal (bebas data leakage)
    split_idx = int(len(df) * 0.8)
    train_shocks = df.loc[:split_idx, "future_shock_1h"]
    nonzero_shocks = train_shocks[train_shocks > train_shocks.min()]
    q_waspada = float(nonzero_shocks.quantile(0.55)) if len(nonzero_shocks) > 10 else float(train_shocks.quantile(0.65))
    q_siaga = float(nonzero_shocks.quantile(0.85)) if len(nonzero_shocks) > 10 else float(train_shocks.quantile(0.85))

    def assign_level(val):
        if val >= q_siaga:
            return 2  # Siaga Gejolak
        elif val > q_waspada:
            return 1  # Waspada
        return 0      # Normal

    df["warning_level"] = df["future_shock_1h"].apply(assign_level)
    return df, full_timeline, {"q_waspada": q_waspada, "q_siaga": q_siaga}


def train_and_evaluate():
    df, full_timeline, thresholds = build_dataset()

    market_cols = [
        "ihsg_close", "ihsg_return", "ihsg_volatility_1h",
        "usdidr_close", "usdidr_return", "usdidr_volatility_1h",
        "hour_utc", "day_of_week"
    ]
    # 4 fitur sentimen paling informatif & non-redundan untuk menghindari overfitting
    sentiment_cols = [
        "comment_volume_4h",
        "avg_sentiment_15m",
        "weighted_sentiment_1h",
        "negative_ratio_1h"
    ]
    feature_cols = market_cols + sentiment_cols

    print(f"Rentang waktu aktif: {df['bucket_time'].min()} s/d {df['bucket_time'].max()}")
    print(f"Total bucket jam aktif bursa: {len(df)}")
    print("Distribusi Kelas Keseluruhan:\n", df["warning_level"].value_counts().sort_index())

    # Bobot kelas lebih tinggi pada Waspada (1) & Siaga (2) untuk memaksimalkan Early Warning Recall
    params = dict(
        objective="multiclass",
        num_class=3,
        class_weight={0: 1.0, 1: 2.5, 2: 4.0},
        n_estimators=80,
        max_depth=4,
        learning_rate=0.04,
        num_leaves=12,
        min_child_samples=6,
        colsample_bytree=0.8,
        subsample=0.8,
        random_state=42,
        verbose=-1
    )

    # 1. Evaluasi Expanding-Window Time-Series Cross-Validation (4 Splits)
    tscv = TimeSeriesSplit(n_splits=4)
    cv_f1_mkt, cv_f1_multi = [], []
    cv_rec_alert_mkt, cv_rec_alert_multi = [], []
    oof_true, oof_pred_multi, oof_prob_multi = [], [], []

    for fold, (tr_idx, val_idx) in enumerate(tscv.split(df), start=1):
        tr_df, val_df = df.iloc[tr_idx], df.iloc[val_idx]

        # Baseline: Market Only
        m_mkt = lgb.LGBMClassifier(**params)
        m_mkt.fit(tr_df[market_cols], tr_df["warning_level"])
        p_mkt = m_mkt.predict(val_df[market_cols])

        # Multimodal: Market + IndoBERT Sentiment
        m_full = lgb.LGBMClassifier(**params)
        m_full.fit(tr_df[feature_cols], tr_df["warning_level"])
        p_full = m_full.predict(val_df[feature_cols])
        pr_full = m_full.predict_proba(val_df[feature_cols])

        present_labels = sorted(val_df["warning_level"].unique())
        cv_f1_mkt.append(f1_score(val_df["warning_level"], p_mkt, labels=present_labels, average="macro", zero_division=0))
        cv_f1_multi.append(f1_score(val_df["warning_level"], p_full, labels=present_labels, average="macro", zero_division=0))

        # Recall gabungan untuk kelas peringatan (Waspada=1 atau Siaga=2)
        y_alert_true = (val_df["warning_level"] >= 1).astype(int)
        cv_rec_alert_mkt.append(recall_score(y_alert_true, (p_mkt >= 1).astype(int), zero_division=0))
        cv_rec_alert_multi.append(recall_score(y_alert_true, (p_full >= 1).astype(int), zero_division=0))

        oof_true.extend(val_df["warning_level"].tolist())
        oof_pred_multi.extend(p_full.tolist())
        oof_prob_multi.extend(pr_full.tolist())

    mean_f1_mkt = float(np.mean(cv_f1_mkt))
    mean_f1_multi = float(np.mean(cv_f1_multi))
    mean_rec_mkt = float(np.mean(cv_rec_alert_mkt))
    mean_rec_multi = float(np.mean(cv_rec_alert_multi))

    print("\n=== Studi Ablasi (4-Fold Expanding Time-Series CV) ===")
    print(f"1. Baseline (Market Only)           -> Mean Macro F1: {mean_f1_mkt:.4f} | Alert Recall (Waspada+Siaga): {mean_rec_mkt:.4f}")
    print(f"2. Multimodal (Market + IndoBERT)   -> Mean Macro F1: {mean_f1_multi:.4f} | Alert Recall (Waspada+Siaga): {mean_rec_multi:.4f}")

    print("\n=== Out-of-Fold Classification Report (Multimodal LightGBM) ===")
    print(classification_report(
        oof_true,
        oof_pred_multi,
        labels=[0, 1, 2],
        target_names=["Normal (0)", "Waspada (1)", "Siaga (2)"],
        zero_division=0
    ))

    try:
        oof_auc = roc_auc_score(oof_true, np.array(oof_prob_multi), multi_class="ovr", average="macro")
        print(f"Out-of-Fold Macro ROC-AUC: {oof_auc:.4f}")
    except ValueError:
        oof_auc = 0.0

    # 2. Latih Model Final pada Seluruh Data Aktif untuk Produksi & Dashboard
    final_model = lgb.LGBMClassifier(**params)
    final_model.fit(df[feature_cols], df["warning_level"])

    fi = pd.DataFrame({
        "feature": feature_cols,
        "importance": final_model.feature_importances_
    }).sort_values("importance", ascending=False)
    print("\nFeature Importance (Final Production Model):")
    print(fi.to_string(index=False))

    joblib.dump(final_model, "ml_training/models/lightgbm_ew/lgbm_early_warning.joblib")
    with open("ml_training/models/lightgbm_ew/metadata.json", "w") as f:
        json.dump({
            "feature_cols": feature_cols,
            "thresholds": thresholds,
            "metrics": {
                "cv_macro_f1_market_only": round(mean_f1_mkt, 4),
                "cv_macro_f1_multimodal": round(mean_f1_multi, 4),
                "cv_alert_recall_market_only": round(mean_rec_mkt, 4),
                "cv_alert_recall_multimodal": round(mean_rec_multi, 4),
                "oof_macro_roc_auc": round(oof_auc, 4)
            }
        }, f, indent=2)

    # 3. Backfill ke Neon menggunakan timeline lengkap agar grafik dashboard mulus
    all_probs = final_model.predict_proba(full_timeline[feature_cols])
    all_preds = np.argmax(all_probs, axis=1)

    upsert_ew = text("""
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

    records = []
    for idx, (_, row) in enumerate(full_timeline.iterrows()):
        driver = "negative_ratio_1h" if row["negative_ratio_1h"] > 0.5 else (
            "usdidr_volatility_1h" if row["usdidr_volatility_1h"] > row["ihsg_volatility_1h"] else "ihsg_volatility_1h"
        )
        records.append({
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
            "warning_level": int(all_preds[idx]),
            "prob_normal": float(all_probs[idx][0]),
            "prob_waspada": float(all_probs[idx][1]),
            "prob_siaga": float(all_probs[idx][2]),
            "top_feature_driver": driver
        })

    with engine.begin() as conn:
        conn.execute(text("TRUNCATE TABLE early_warning_logs RESTART IDENTITY;"))
        conn.execute(upsert_ew, records)
    print(f"\nBerhasil mengisi {len(records)} baris log peringatan aktif ke tabel early_warning_logs di Neon!")


if __name__ == "__main__":
    train_and_evaluate()