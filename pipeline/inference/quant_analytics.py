import json
import numpy as np
import pandas as pd
import lightgbm as lgb
from scipy import stats
from sklearn.linear_model import Ridge
from sqlalchemy import text
from pipeline.db import get_engine


def _fit_quantile_forecast(
    df_train: pd.DataFrame,
    latest_row: pd.DataFrame,
    feature_cols: list[str],
    target_col: str,
    current_price: float,
    alphas: tuple[float, ...] = (0.1, 0.5, 0.9),
) -> list[float]:
    X_train = df_train[feature_cols].fillna(0.0)
    y_train = df_train[target_col].values
    X_latest = latest_row[feature_cols].fillna(0.0)

    preds = []
    if len(df_train) >= 40:
        for alpha in alphas:
            model = lgb.LGBMRegressor(
                objective="quantile",
                alpha=alpha,
                n_estimators=80,
                max_depth=3,
                learning_rate=0.05,
                min_child_samples=10,
                random_state=42,
                verbose=-1,
            )
            model.fit(X_train, y_train)
            pred_ret = float(model.predict(X_latest)[0])
            preds.append(current_price * float(np.exp(np.clip(pred_ret, -0.1, 0.1))))
    else:
        ridge = Ridge(alpha=1.0)
        ridge.fit(X_train, y_train)
        resid = y_train - ridge.predict(X_train)
        base_ret = float(ridge.predict(X_latest)[0])
        for alpha in alphas:
            q_resid = float(np.quantile(resid, alpha))
            pred_ret = base_ret + q_resid
            preds.append(current_price * float(np.exp(np.clip(pred_ret, -0.1, 0.1))))

    preds.sort()
    return preds


def _compute_granger_pvalue(vol: np.ndarray, sent: np.ndarray, max_lag: int = 4) -> tuple[float, float]:
    """
    Uji kausalitas Granger (sent -> vol) dengan membandingkan model OLS terbatas
    (hanya lag vol) vs model tak terbatas (lag vol + lag sent) menggunakan uji F.
    Mengembalikan (f_stat, p_value).
    """
    n = len(vol)
    if n <= max_lag * 3 + 5:
        return 0.0, 1.0

    y = vol[max_lag:]
    n_obs = len(y)

    # Matriks lag volatilitas (terbatas)
    X_rest_cols = [np.ones(n_obs)]
    for lag in range(1, max_lag + 1):
        X_rest_cols.append(vol[max_lag - lag : n - lag])
    X_rest = np.column_stack(X_rest_cols)

    # Matriks lag volatilitas + lag sentimen (tak terbatas)
    X_full_cols = list(X_rest_cols)
    for lag in range(1, max_lag + 1):
        X_full_cols.append(sent[max_lag - lag : n - lag])
    X_full = np.column_stack(X_full_cols)

    beta_rest, _, _, _ = np.linalg.lstsq(X_rest, y, rcond=None)
    rss_rest = float(np.sum((y - X_rest @ beta_rest) ** 2))

    beta_full, _, _, _ = np.linalg.lstsq(X_full, y, rcond=None)
    rss_full = float(np.sum((y - X_full @ beta_full) ** 2))

    df1 = max_lag
    df2 = n_obs - X_full.shape[1]
    if df2 <= 0 or rss_full <= 1e-18:
        return 0.0, 1.0

    f_stat = max(0.0, ((rss_rest - rss_full) / df1) / (rss_full / df2))
    p_value = float(stats.f.sf(f_stat, df1, df2))
    return round(f_stat, 4), round(p_value, 6)


def run_quant_analytics(unpooled: bool = False):
    """
    Menjalankan:
    (a) Short-Horizon Quantile Forecasting (t+1 Jam) untuk IHSG & USD/IDR
    (b) Lead-Lag Cross-Correlation (15m, 30m, 45m, 60m) & Granger Causality
    lalu menyimpannya ke baris terbaru tabel early_warning_logs.
    """
    engine = get_engine(unpooled=unpooled)

    df = pd.read_sql(
        """
        SELECT
            bucket_time,
            comment_volume,
            avg_sentiment_15m,
            weighted_sentiment_1h,
            negative_ratio_1h,
            sentiment_momentum,
            ihsg_close,
            ihsg_volatility_1h,
            usdidr_close,
            usdidr_volatility_1h
        FROM early_warning_logs
        ORDER BY bucket_time ASC
        """,
        engine,
    )

    if len(df) < 20:
        print("Quant Analytics: Data early_warning_logs belum cukup (< 20 baris).")
        return None

    for col in ["ihsg_close", "usdidr_close"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df.loc[df[col] <= 0, col] = np.nan
    df[["ihsg_close", "usdidr_close", "ihsg_volatility_1h", "usdidr_volatility_1h"]] = (
        df[["ihsg_close", "usdidr_close", "ihsg_volatility_1h", "usdidr_volatility_1h"]].ffill().bfill()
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

    # Target t+1 jam (4 bucket ke depan)
    df["ihsg_fwd_return_1h"] = np.log(
        df["ihsg_close"].shift(-4).replace(0, np.nan)
        / df["ihsg_close"].replace(0, np.nan)
    )
    df["usdidr_fwd_return_1h"] = np.log(
        df["usdidr_close"].shift(-4).replace(0, np.nan)
        / df["usdidr_close"].replace(0, np.nan)
    )

    feature_cols = [
        "ihsg_close",
        "ihsg_return",
        "ihsg_volatility_1h",
        "usdidr_close",
        "usdidr_return",
        "usdidr_volatility_1h",
        "weighted_sentiment_1h",
        "negative_ratio_1h",
        "sentiment_momentum",
        "comment_volume_4h",
    ]

    latest_row = df.iloc[[-1]]
    current_ihsg = float(latest_row["ihsg_close"].iloc[0])
    current_usdidr = float(latest_row["usdidr_close"].iloc[0])

    df_train_ihsg = df.dropna(subset=["ihsg_fwd_return_1h"]).copy()
    df_train_usdidr = df.dropna(subset=["usdidr_fwd_return_1h"]).copy()

    ihsg_low, ihsg_mid, ihsg_high = _fit_quantile_forecast(
        df_train_ihsg,
        latest_row,
        feature_cols,
        "ihsg_fwd_return_1h",
        current_ihsg,
        alphas=(0.1, 0.5, 0.9),
    )

    usdidr_low, usdidr_high = _fit_quantile_forecast(
        df_train_usdidr,
        latest_row,
        feature_cols,
        "usdidr_fwd_return_1h",
        current_usdidr,
        alphas=(0.1, 0.9),
    )

    # Lead-Lag Cross-Correlation (Sentimen t-lag -> Volatilitas IHSG t)
    vol_series = df["ihsg_volatility_1h"].fillna(0.0).to_numpy(dtype=float)
    sent_series = df["weighted_sentiment_1h"].fillna(0.0).to_numpy(dtype=float)

    lags_config = [
        (4, "-60m", "60 Menit"),
        (3, "-45m", "45 Menit"),
        (2, "-30m", "30 Menit"),
        (1, "-15m", "15 Menit"),
    ]
    cross_correlations = []
    for k, lag_code, lag_label in lags_config:
        if len(vol_series) > k + 5:
            x = sent_series[:-k]
            y = vol_series[k:]
            if np.std(x) > 1e-12 and np.std(y) > 1e-12:
                corr = float(np.corrcoef(x, y)[0, 1])
            else:
                corr = 0.0
        else:
            corr = 0.0
        cross_correlations.append(
            {
                "lag": lag_code,
                "label": lag_label,
                "correlation": round(corr, 4),
            }
        )

    f_stat, p_val = _compute_granger_pvalue(vol_series, sent_series, max_lag=4)
    lead_lag_payload = {
        "granger_f_stat": f_stat,
        "granger_p_value": p_val,
        "is_significant": bool(p_val < 0.05),
        "sample_size": int(len(df)),
        "lags": cross_correlations,
    }

    latest_bucket_time = latest_row["bucket_time"].iloc[0].to_pydatetime()

    update_sql = text("""
        UPDATE early_warning_logs
        SET
            ihsg_pred_low = :ihsg_pred_low,
            ihsg_pred_mid = :ihsg_pred_mid,
            ihsg_pred_high = :ihsg_pred_high,
            usdidr_pred_low = :usdidr_pred_low,
            usdidr_pred_high = :usdidr_pred_high,
            lead_lag_metrics = CAST(:lead_lag_metrics AS jsonb)
        WHERE bucket_time = :bucket_time;
    """)

    with engine.begin() as conn:
        conn.execute(
            update_sql,
            {
                "bucket_time": latest_bucket_time,
                "ihsg_pred_low": round(ihsg_low, 2),
                "ihsg_pred_mid": round(ihsg_mid, 2),
                "ihsg_pred_high": round(ihsg_high, 2),
                "usdidr_pred_low": round(usdidr_low, 2),
                "usdidr_pred_high": round(usdidr_high, 2),
                "lead_lag_metrics": json.dumps(lead_lag_payload),
            },
        )

    print(
        f"Quant Analytics selesai: IHSG t+1h=[{ihsg_low:.2f}, {ihsg_mid:.2f}, {ihsg_high:.2f}] | "
        f"USD/IDR=[{usdidr_low:.0f}, {usdidr_high:.0f}] | Granger p={p_val:.4f}"
    )
    return lead_lag_payload


if __name__ == "__main__":
    run_quant_analytics(unpooled=True)
