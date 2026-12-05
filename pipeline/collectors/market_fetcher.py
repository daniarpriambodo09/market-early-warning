import numpy as np
import pandas as pd
import yfinance as yf
from sqlalchemy import text
from pipeline.db import get_engine

TICKERS = {
    "^JKSE": "IHSG",
    "IDR=X": "USD/IDR",
    "^JKFINA": "IDX Finance",
    "GC=F": "Gold Futures",
    "BZ=F": "Brent Crude Oil",
}

def fetch_and_store_market(period: str = "5d", interval: str = "15m", unpooled: bool = False):
    """
    Menarik data pasar dari Yahoo Finance, menghitung log_return & realized_volatility,
    lalu menyimpannya ke tabel market_ticks di Neon.
    """
    engine = get_engine(unpooled=unpooled)
    upsert_sql = text("""
        INSERT INTO market_ticks (
            tick_time, ticker, open_price, high_price, low_price,
            close_price, volume, log_return, realized_volatility
        )
        VALUES (
            :tick_time, :ticker, :open_price, :high_price, :low_price,
            :close_price, :volume, :log_return, :realized_volatility
        )
        ON CONFLICT (ticker, tick_time) DO UPDATE SET
            open_price = EXCLUDED.open_price,
            high_price = EXCLUDED.high_price,
            low_price = EXCLUDED.low_price,
            close_price = EXCLUDED.close_price,
            volume = EXCLUDED.volume,
            log_return = EXCLUDED.log_return,
            realized_volatility = EXCLUDED.realized_volatility;
    """)

    total_rows = 0

    for ticker, name in TICKERS.items():
        print(f"Menarik data {name} ({ticker}) | period={period}, interval={interval}...")
        df = yf.download(ticker, period=period, interval=interval, progress=False, auto_adjust=False)

        if df.empty:
            print(f"  -> Data kosong untuk {ticker}")
            continue

        # Ratakan MultiIndex column jika dikembalikan oleh yfinance versi baru
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)

        df = df.reset_index()
        time_col = "Datetime" if "Datetime" in df.columns else "Date"

        # Pastikan timestamp memiliki zona waktu UTC
        df["tick_time"] = pd.to_datetime(df[time_col], utc=True)
        df = df.sort_values("tick_time").drop_duplicates(subset=["tick_time"])

        # Hitung metrik volatilitas kuantitatif
        df["log_return"] = np.log(df["Close"] / df["Close"].shift(1))
        # Rolling window 12 periode (setara 3 jam pada interval 15m, atau 12 hari pada 1d)
        df["realized_volatility"] = df["log_return"].rolling(window=12, min_periods=2).std()

        records = []
        for _, row in df.iterrows():
            if pd.isna(row["Close"]):
                continue
            records.append({
                "tick_time": row["tick_time"].to_pydatetime(),
                "ticker": ticker,
                "open_price": None if pd.isna(row["Open"]) else float(row["Open"]),
                "high_price": None if pd.isna(row["High"]) else float(row["High"]),
                "low_price": None if pd.isna(row["Low"]) else float(row["Low"]),
                "close_price": float(row["Close"]),
                "volume": 0 if pd.isna(row["Volume"]) else int(row["Volume"]),
                "log_return": None if pd.isna(row["log_return"]) else float(row["log_return"]),
                "realized_volatility": None if pd.isna(row["realized_volatility"]) else float(row["realized_volatility"]),
            })

        if records:
            with engine.begin() as conn:
                conn.execute(upsert_sql, records)
            total_rows += len(records)
            print(f"  -> Berhasil menyimpan {len(records)} baris untuk {ticker}")

    print(f"Selesai! Total {total_rows} baris market_ticks diproses.")

if __name__ == "__main__":
    # Backfill historis awal: 2 tahun harian (1d) dan 60 hari intraday (15m)
    fetch_and_store_market(period="2y", interval="1d", unpooled=True)
    fetch_and_store_market(period="60d", interval="15m", unpooled=True)