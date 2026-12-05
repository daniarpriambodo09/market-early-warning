"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { motion } from "motion/react";
import { ArrowRight, Activity, Cpu, Database, Layers } from "lucide-react";
import type { DashboardPayload } from "@/types/dashboard";

gsap.registerPlugin(ScrollTrigger);

const EASE_EDITORIAL: [number, number, number, number] = [0.22, 1, 0.36, 1];

const CHAPTERS = [
  {
    id: "babak-01",
    num: "01",
    kicker: "TELEMETRI PASAR INTRADAY",
    title: "Telemetri Pasar Intraday",
    description:
      "Pemantauan fluktuasi harga dan rezim volatilitas ^JKSE & IDR=X per interval 15 menit. Setiap siklus mikro-batch mencatat log-return dan realized volatility untuk mendeteksi anomali likuiditas sebelum menyebar ke sentimen luas.",
    image: "/images/isi-1.jpg",
    imageAlt: "Visualisasi telemetri pasar modal intraday IHSG dan kurs USD/IDR",
    metrics: [
      { label: "Instrumen", value: "^JKSE · IDR=X" },
      { label: "Resolusi", value: "15 Menit" },
      { label: "Fitur Pasar", value: "Log-Return & Vol 1H" },
    ],
  },
  {
    id: "babak-02",
    num: "02",
    kicker: "EKSTRAKSI SENTIMEN WACANA EKONOMI",
    title: "Ekstraksi Sentimen Wacana Ekonomi",
    description:
      "Pemrosesan komentar berita ekonomi Indonesia menggunakan model IndoBERT ONNX INT8 hasil fine-tuning. Kuantisasi INT8 memungkinkan inferensi CPU berkecepatan tinggi langsung di pipeline tanpa ketergantungan GPU.",
    image: "/images/isi-2.jpg",
    imageAlt: "Pemrosesan wacana ekonomi Indonesia dengan IndoBERT ONNX INT8",
    metrics: [
      { label: "Val Accuracy", value: "92,16%" },
      { label: "Ukuran Model", value: "119,5 MB" },
      { label: "Latensi CPU", value: "73,33 ms/komentar" },
    ],
  },
  {
    id: "babak-03",
    num: "03",
    kicker: "FUSI MULTIMODAL & PREDIKSI DINI",
    title: "Fusi Multimodal & Prediksi Dini",
    description:
      "Penggabungan fitur rolling window bebas data leakage ke dalam model LightGBM 4-Fold CV untuk memprediksi 3 tingkat risiko 1 jam ke depan: Normal, Waspada, dan Siaga Gejolak.",
    image: "/images/isi-3.jpg",
    imageAlt: "Fusi fitur multimodal sentimen dan volatilitas pasar pada LightGBM",
    metrics: [
      { label: "Out-of-Fold ROC-AUC", value: "0,7129" },
      { label: "Horizon Prediksi", value: "1 Jam ke Depan" },
      { label: "Validasi", value: "LightGBM 4-Fold CV" },
    ],
  },
];

function getWarningMeta(level: number | undefined) {
  if (level === 2) {
    return {
      label: "SIAGA GEJOLAK",
      dotClass: "bg-rose-500",
      textClass: "text-rose-400",
      borderClass: "border-rose-500/30",
    };
  }
  if (level === 1) {
    return {
      label: "WASPADA",
      dotClass: "bg-amber-400",
      textClass: "text-amber-300",
      borderClass: "border-amber-400/30",
    };
  }
  return {
    label: "NORMAL",
    dotClass: "bg-emerald-400",
    textClass: "text-emerald-300",
    borderClass: "border-emerald-400/30",
  };
}

export default function StorytellingPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const heroBgRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const scrollySectionRef = useRef<HTMLDivElement>(null);
  const pinnedVisualRef = useRef<HTMLDivElement>(null);
  const chapterRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [activeChapter, setActiveChapter] = useState(0);
  const [telemetry, setTelemetry] = useState<DashboardPayload | null>(null);

  useEffect(() => {
    let mounted = true;
    fetch("/api/dashboard")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DashboardPayload | null) => {
        if (mounted && data) setTelemetry(data);
      })
      .catch(() => {
        /* fallback gracefully when offline */
      });
    return () => {
      mounted = false;
    };
  }, []);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      if (progressRef.current) {
        gsap.to(progressRef.current, {
          scaleX: 1,
          ease: "none",
          scrollTrigger: {
            trigger: rootRef.current,
            start: "top top",
            end: "bottom bottom",
            scrub: true,
          },
        });
      }

      if (heroBgRef.current) {
        gsap.to(heroBgRef.current, {
          yPercent: 12,
          ease: "none",
          scrollTrigger: {
            trigger: heroBgRef.current,
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });
      }

      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px)", () => {
        if (scrollySectionRef.current && pinnedVisualRef.current) {
          ScrollTrigger.create({
            trigger: scrollySectionRef.current,
            start: "top top",
            end: "bottom bottom",
            pin: pinnedVisualRef.current,
            pinSpacing: false,
          });
        }
      });

      chapterRefs.current.forEach((el, idx) => {
        if (!el) return;
        ScrollTrigger.create({
          trigger: el,
          start: "top center",
          end: "bottom center",
          onEnter: () => setActiveChapter(idx),
          onEnterBack: () => setActiveChapter(idx),
        });
      });
    }, rootRef);

    return () => ctx.revert();
  }, []);

  const latest = telemetry?.latest;
  const warningMeta = getWarningMeta(latest?.warning_level);

  const ihsgFormatted = latest?.ihsg_close
    ? Number(latest.ihsg_close).toLocaleString("id-ID", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "—";

  const usdidrFormatted = latest?.usdidr_close
    ? `Rp${Number(latest.usdidr_close).toLocaleString("id-ID", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      })}`
    : "—";

  return (
    <div ref={rootRef} className="relative bg-[#090D16] text-[#F8FAFC]">
      {/* Reading Progress Bar */}
      <div className="fixed top-0 left-0 right-0 z-50 h-[2px] bg-transparent pointer-events-none">
        <div
          ref={progressRef}
          className="h-full w-full origin-left scale-x-0 bg-[#E2E8F0]"
        />
      </div>

      {/* HERO SECTION EDITORIAL */}
      <section className="relative min-h-screen overflow-hidden flex flex-col justify-between">
        {/* Parallax Background Image */}
        <div
          ref={heroBgRef}
          className="absolute inset-0 -top-[6%] -bottom-[6%] pointer-events-none"
        >
          <Image
            src="/images/hero-2.jpg"
            alt="Latar editorial sistem peringatan dini pasar modal Indonesia"
            fill
            priority
            sizes="100vw"
            className="object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#090D16]/90 via-[#090D16]/60 to-transparent" />
          <div className="absolute inset-0 bg-[#090D16]/35" />
        </div>

        {/* Live Market Telemetry Ribbon */}
        <header className="relative z-10 border-b border-white/10 bg-[#090D16]/75">
          <div className="mx-auto max-w-7xl px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium tracking-widest uppercase text-slate-300">
                GARUDAPULSE · RISET MULTIMODAL
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs tabular-nums">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">IHSG (^JKSE)</span>
                <span className="text-white font-semibold">{ihsgFormatted}</span>
              </div>
              <div className="h-3 w-px bg-white/15 hidden sm:block" />
              <div className="flex items-center gap-2">
                <span className="text-slate-400">USD/IDR</span>
                <span className="text-white font-semibold">{usdidrFormatted}</span>
              </div>
              <div className="h-3 w-px bg-white/15 hidden sm:block" />
              <div
                className={`flex items-center gap-2 px-2.5 py-1 border ${warningMeta.borderClass} bg-[#090D16]/80`}
              >
                <span className={`h-2 w-2 rounded-full ${warningMeta.dotClass}`} />
                <span className="text-slate-400">LIGHTGBM:</span>
                <span className={`font-semibold ${warningMeta.textClass}`}>
                  {warningMeta.label}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Hero Editorial Typography */}
        <div className="relative z-10 mx-auto w-full max-w-7xl px-6 py-20 md:py-28 flex-1 flex flex-col justify-end">
          <div className="max-w-4xl">
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE_EDITORIAL }}
              className="text-xs font-medium uppercase tracking-[0.2em] text-slate-300 mb-6 tabular-nums"
            >
              LAPORAN TEKNIS &amp; TELEMETRI REAL-TIME · INTERVAL 15 MENIT
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1, ease: EASE_EDITORIAL }}
              className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08] text-white"
            >
              Sistem Peringatan Dini Gejolak Pasar Modal Indonesia Berbasis
              Analisis Sentimen{" "}
              <em className="font-italic font-normal text-white">Multimodal</em>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2, ease: EASE_EDITORIAL }}
              className="mt-6 max-w-2xl text-base sm:text-lg leading-relaxed text-slate-200"
            >
              Menggabungkan dinamika mikrostruktur{" "}
              <span className="font-medium text-white">^JKSE</span> dan{" "}
              <span className="font-medium text-white">USD/IDR</span> dengan
              ekstraksi sentimen wacana ekonomi berbahasa Indonesia melalui
              IndoBERT ONNX INT8 dan klasifikasi risiko LightGBM 4-Fold CV.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.3, ease: EASE_EDITORIAL }}
              className="mt-10 flex flex-wrap items-center gap-6"
            >
              <motion.div
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
              >
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-3 bg-[#F8FAFC] text-[#090D16] px-6 py-3.5 text-sm font-semibold tracking-tight hover:bg-white transition-colors"
                >
                  <span>Buka Live Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </motion.div>

              <div className="flex items-center gap-6 text-xs font-medium tabular-nums text-slate-300">
                <span>VAL ACC 92,16%</span>
                <span className="text-slate-600">/</span>
                <span>ROC-AUC 0,7129</span>
                <span className="text-slate-600">/</span>
                <span>CPU 73,33 ms</span>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* TRANSITION TO LIGHT EDITORIAL SURFACE */}
      <main className="bg-[#F8FAFC] text-[#090D16] border-t border-[#E2E8F0]">
        {/* SCROLLYTELLING 3 BABAK (PINNED SPLIT-SCREEN) */}
        <section
          ref={scrollySectionRef}
          className="relative mx-auto max-w-7xl px-6 py-20 lg:py-0"
        >
          <div className="lg:grid lg:grid-cols-12 lg:gap-12">
            {/* Left Column: 3 Narrative Chapters */}
            <div className="lg:col-span-6 space-y-24 lg:space-y-0">
              {CHAPTERS.map((chapter, idx) => {
                const isActive = activeChapter === idx;
                return (
                  <div
                    key={chapter.id}
                    ref={(el) => {
                      chapterRefs.current[idx] = el;
                    }}
                    className="lg:min-h-screen flex flex-col justify-center py-8 lg:py-24 border-b border-[#E2E8F0] last:border-b-0 lg:border-b-0"
                  >
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{ duration: 0.55, ease: EASE_EDITORIAL }}
                      className={`transition-opacity duration-300 ${
                        isActive ? "lg:opacity-100" : "lg:opacity-45"
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-4">
                        <span className="text-xs font-semibold tabular-nums px-2 py-0.5 border border-[#090D16] text-[#090D16]">
                          BABAK {chapter.num}
                        </span>
                        <span className="text-xs font-medium tracking-widest uppercase text-slate-500">
                          {chapter.kicker}
                        </span>
                      </div>

                      <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#090D16] leading-tight">
                        {chapter.title}
                      </h2>

                      <p className="mt-5 text-base sm:text-lg leading-relaxed text-slate-600">
                        {chapter.description}
                      </p>

                      {/* Technical Metrics Strip */}
                      <div className="mt-8 grid grid-cols-3 border-t border-b border-[#E2E8F0] divide-x divide-[#E2E8F0]">
                        {chapter.metrics.map((m) => (
                          <div key={m.label} className="py-4 px-3 first:pl-0">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                              {m.label}
                            </p>
                            <p className="mt-1 font-display text-base font-semibold tabular-nums text-[#090D16]">
                              {m.value}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* Mobile Visual Frame (stacked vertically on mobile) */}
                      <div className="mt-8 relative aspect-[16/10] w-full overflow-hidden border border-[#E2E8F0] lg:hidden">
                        <Image
                          src={chapter.image}
                          alt={chapter.imageAlt}
                          fill
                          sizes="100vw"
                          className="object-cover"
                        />
                      </div>
                    </motion.div>
                  </div>
                );
              })}
            </div>

            {/* Right Column: Pinned Split-Screen Visual Frame (Desktop) */}
            <div className="hidden lg:block lg:col-span-6">
              <div
                ref={pinnedVisualRef}
                className="h-screen flex flex-col justify-center py-12"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden border border-[#E2E8F0] bg-[#090D16]">
                  {CHAPTERS.map((chapter, idx) => (
                    <div
                      key={chapter.id}
                      className={`absolute inset-0 transition-opacity duration-500 ease-out ${
                        activeChapter === idx
                          ? "opacity-100 z-10"
                          : "opacity-0 z-0 pointer-events-none"
                      }`}
                    >
                      <Image
                        src={chapter.image}
                        alt={chapter.imageAlt}
                        fill
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        className="object-cover"
                      />
                    </div>
                  ))}

                  {/* Editorial Caption Overlay */}
                  <div className="absolute bottom-0 left-0 right-0 z-20 bg-[#090D16]/85 border-t border-white/15 px-5 py-3.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-200 tabular-nums">
                      FIG. {CHAPTERS[activeChapter].num} —{" "}
                      {CHAPTERS[activeChapter].title.toUpperCase()}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                      {activeChapter + 1} / {CHAPTERS.length}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ASYMMETRIC BENTO ARCHITECTURE SUMMARY & CLOSING CTA */}
        <section className="border-t border-[#E2E8F0] bg-[#F8FAFC]">
          <div className="mx-auto max-w-7xl px-6 py-24">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.55, ease: EASE_EDITORIAL }}
              className="max-w-2xl mb-14"
            >
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500 mb-3 tabular-nums">
                ARSITEKTUR PIPELINE MICRO-BATCH 15 MENIT
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#090D16]">
                Alur Pemrosesan Terintegrasi dari Koleksi hingga Peringatan Dini
              </h2>
            </motion.div>

            {/* Asymmetric Bento Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Large Primary Card (7 cols) */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, ease: EASE_EDITORIAL }}
                className="lg:col-span-7 bg-white border border-[#E2E8F0] p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs font-medium uppercase tracking-wider text-slate-500 tabular-nums">
                      01 · INGESTI &amp; INFERENSI CPU
                    </span>
                    <Cpu className="w-4 h-4 text-slate-700" />
                  </div>
                  <h3 className="text-xl font-bold text-[#090D16]">
                    Kolektor Pasar &amp; Wacana Publik menuju IndoBERT ONNX INT8
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    Setiap 15 menit, pipeline menarik data tick <span className="font-medium text-[#090D16]">^JKSE</span> &amp;{" "}
                    <span className="font-medium text-[#090D16]">IDR=X</span> serta komentar ekonomi
                    terbaru. Komentar diskor oleh IndoBERT terkuantisasi INT8
                    langsung di CPU tanpa memerlukan infrastruktur GPU.
                  </p>
                </div>
                <div className="mt-8 pt-6 border-t border-[#E2E8F0] grid grid-cols-3 gap-4 tabular-nums">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Val Accuracy</p>
                    <p className="font-display text-xl font-bold text-[#090D16]">92,16%</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Model Size</p>
                    <p className="font-display text-xl font-bold text-[#090D16]">119,5 MB</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Latensi CPU</p>
                    <p className="font-display text-xl font-bold text-[#090D16]">73,33 ms</p>
                  </div>
                </div>
              </motion.div>

              {/* Secondary Card (5 cols) */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: 0.08, ease: EASE_EDITORIAL }}
                className="lg:col-span-5 bg-white border border-[#E2E8F0] p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs font-medium uppercase tracking-wider text-slate-500 tabular-nums">
                      02 · AGREGASI ROLLING WINDOW
                    </span>
                    <Layers className="w-4 h-4 text-slate-700" />
                  </div>
                  <h3 className="text-xl font-bold text-[#090D16]">
                    Fitur Bebas Data Leakage
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    Menghitung <span className="font-medium text-[#090D16]">weighted_sentiment_1h</span>,{" "}
                    <span className="font-medium text-[#090D16]">negative_ratio_1h</span>, dan{" "}
                    <span className="font-medium text-[#090D16]">sentiment_momentum</span> secara
                    kausal agar prediksi murni menggunakan informasi masa lalu.
                  </p>
                </div>
                <div className="mt-8 pt-6 border-t border-[#E2E8F0] text-xs tabular-nums text-slate-600 flex items-center justify-between">
                  <span>Jendela Observasi: 1H &amp; 4H</span>
                  <span className="text-[#090D16] font-semibold">Interval 15m</span>
                </div>
              </motion.div>

              {/* Bottom Left Card (5 cols) */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: 0.12, ease: EASE_EDITORIAL }}
                className="lg:col-span-5 bg-white border border-[#E2E8F0] p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs font-medium uppercase tracking-wider text-slate-500 tabular-nums">
                      03 · KLASIFIKASI &amp; PENYIMPANAN
                    </span>
                    <Database className="w-4 h-4 text-slate-700" />
                  </div>
                  <h3 className="text-xl font-bold text-[#090D16]">
                    LightGBM 4-Fold CV &amp; Neon PostgreSQL
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    Probabilitas tiga rezim risiko disimpan ke{" "}
                    <span className="font-medium text-[#090D16]">early_warning_logs</span> dan
                    komentar terskor ke{" "}
                    <span className="font-medium text-[#090D16]">sentiment_stream</span>.
                  </p>
                </div>
                <div className="mt-8 pt-6 border-t border-[#E2E8F0] text-xs tabular-nums flex items-center justify-between">
                  <span className="text-slate-500 font-medium">OOF ROC-AUC</span>
                  <span className="font-display text-[#090D16] font-bold text-lg">0,7129</span>
                </div>
              </motion.div>

              {/* Bottom Right CTA Navigation Card (7 cols) */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: 0.16, ease: EASE_EDITORIAL }}
                className="lg:col-span-7 bg-[#090D16] text-white border border-[#090D16] p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                      KONSOL PEMANTAUAN REAL-TIME
                    </span>
                    <Activity className="w-4 h-4 text-emerald-400" />
                  </div>
                  <h3 className="text-2xl font-bold tracking-tight text-white">
                    Pantau Status Rezim Pasar &amp; Aliran Sentimen Langsung
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-300 max-w-xl">
                    Akses grafik korelasi intraday IHSG terhadap indeks sentimen
                    tertimbang 1 jam, distribusi probabilitas LightGBM, serta
                    filter komentar ekonomi terbaru langsung dari Neon PostgreSQL.
                  </p>
                </div>

                <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-xs font-medium text-slate-400 tabular-nums">
                    STATUS AKTIF: {warningMeta.label}
                  </span>
                  <motion.div
                    whileHover={{ x: 2 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
                  >
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center gap-2.5 bg-[#F8FAFC] text-[#090D16] px-5 py-3 text-sm font-semibold hover:bg-white transition-colors"
                    >
                      <span>Buka Live Dashboard</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </motion.div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
