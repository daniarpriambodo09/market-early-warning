# Struktur Proyek `market-early-warning`

Struktur direktori bersih (mengecualikan `.venv/`, `node_modules/`, `.next/`, `.git/`, `__pycache__/`, `.env*`, dan file lock/autogen).

```text
market-early-warning/
├── .agent/
│   └── rules/
│       └── anti-slop-editorial.md        # Aturan desain editorial, tipografi & animasi
├── .github/
│   └── workflows/
│       └── pipeline.yml                  # GitHub Actions untuk jadwal eksekusi pipeline
├── dashboard/                            # Aplikasi web Next.js App Router (Frontend & API)
│   ├── public/
│   │   └── images/                       # Aset visual editorial lokal
│   │       ├── hero-2.jpg
│   │       ├── isi-1.jpg
│   │       ├── isi-2.jpg
│   │       └── isi-3.jpg
│   ├── src/
│   │   ├── app/
│   │   │   ├── api/
│   │   │   │   ├── chat/
│   │   │   │   │   └── route.ts          # Endpoint streaming Analis AI (Groq + Neon context)
│   │   │   │   └── dashboard/
│   │   │   │       └── route.ts          # Endpoint telemetri Neon (logs, incidents, topics, sources)
│   │   │   ├── dashboard/
│   │   │   │   └── page.tsx              # Konsol pemantauan real-time, replay & What-If simulator
│   │   │   ├── favicon.ico
│   │   │   ├── globals.css               # Konfigurasi Tailwind v4 & sistem tipografi global
│   │   │   ├── layout.tsx                # Root layout (Inter Tight, Inter, Instrument Serif + Lenis)
│   │   │   └── page.tsx                  # Halaman awal storytelling interaktif (GSAP + Motion)
│   │   ├── components/
│   │   │   ├── MarketAnalystChat.tsx     # Slide-over drawer Asisten Riset Pasar AI (Markdown)
│   │   │   └── SmoothScrollProvider.tsx  # Sinkronisasi Lenis + GSAP ScrollTrigger
│   │   └── types/
│   │       └── dashboard.ts              # Definisi tipe TypeScript bersama
│   ├── eslint.config.mjs
│   ├── next.config.ts
│   ├── package.json
│   └── tsconfig.json
├── database/
│   └── init.sql                          # Skema awal tabel Neon PostgreSQL
├── ml_training/                          # Eksperimen, pelabelan, dan pelatihan model ML
│   ├── data/
│   │   ├── early_warning_features.csv
│   │   ├── neon_comments_raw.csv
│   │   ├── youtube_labeled.csv
│   │   └── youtube_to_label.csv
│   ├── models/
│   │   ├── indobert_onnx_int8/           # Model IndoBERT terkuantisasi INT8 (119,5 MB)
│   │   │   ├── config.json
│   │   │   ├── model_quantized.onnx
│   │   │   ├── special_tokens_map.json
│   │   │   ├── tokenizer.json
│   │   │   ├── tokenizer_config.json
│   │   │   └── vocab.txt
│   │   └── lightgbm_ew/                  # Model klasifikasi 3 rezim risiko LightGBM 4-Fold CV
│   │       ├── lgbm_early_warning.joblib
│   │       └── metadata.json
│   ├── export_from_neon.py
│   ├── requirements.txt
│   └── train_early_warning.py
├── pipeline/                             # Pipeline micro-batch 15 menit (Python -> Neon)
│   ├── collectors/
│   │   ├── __init__.py
│   │   ├── market_fetcher.py             # Kolektor harga intraday IHSG (^JKSE) & USD/IDR (IDR=X)
│   │   ├── news_rss_fetcher.py           # Kolektor headline berita ekonomi RSS publik
│   │   └── youtube_fetcher.py            # Kolektor komentar kanal berita ekonomi YouTube
│   ├── inference/
│   │   ├── __init__.py
│   │   ├── indobert_onnx.py              # Inferensi CPU IndoBERT ONNX INT8
│   │   ├── quant_analytics.py            # Quantile Forecasting (t+1j) & Lead-Lag Granger Causality
│   │   ├── score_comments.py             # Penilaian sentimen batch ke Neon
│   │   ├── topic_and_anomaly.py          # Topic Clustering (TF-IDF+KMeans) & IsolationForest
│   │   └── volatility_predictor.py       # Utilitas prediksi volatilitas
│   ├── __init__.py
│   ├── db.py                             # Koneksi SQLAlchemy ke Neon PostgreSQL
│   ├── requirements.txt
│   ├── run_cycle.py                      # Orkestrator siklus micro-batch end-to-end
│   └── scheduler.py                      # Penjadwal eksekusi berkala
├── .env.example
├── .gitignore
├── docker-compose.yml
├── PROJECT_STRUCTURE.md                  # File struktur direktori proyek ini
└── README.md
```
