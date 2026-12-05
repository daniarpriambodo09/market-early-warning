"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  RefreshCw,
  Download,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  SlidersHorizontal,
  ThumbsUp,
  History,
  ExternalLink,
  Layers,
  Radar,
  TrendingUp,
  GitCommitHorizontal,
  MessageSquareText,
} from "lucide-react";
import { MarketAnalystChat } from "@/components/MarketAnalystChat";
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Cell,
  LabelList,
  Brush,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import type {
  DashboardPayload,
  IncidentLog,
  SentimentComment,
  TimeRange,
} from "@/types/dashboard";

const EASE_EDITORIAL: [number, number, number, number] = [0.22, 1, 0.36, 1];

type FilterTab = "all" | -1 | 0 | 1;
type SourceFilterTab = "all" | "YouTube" | "Portal Berita";

const FILTER_TABS: { key: FilterTab; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: -1, label: "Negatif" },
  { key: 0, label: "Netral" },
  { key: 1, label: "Positif" },
];

const SOURCE_TABS: { key: SourceFilterTab; label: string }[] = [
  { key: "all", label: "Semua Sumber" },
  { key: "YouTube", label: "YouTube" },
  { key: "Portal Berita", label: "Portal Berita" },
];

const RANGE_TABS: { key: TimeRange; label: string }[] = [
  { key: "24h", label: "24 Jam" },
  { key: "7d", label: "7 Hari" },
  { key: "all", label: "Semua Periode" },
];

function sanitizeCommentText(text: string): string {
  return text
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, "$1")
    .replace(/\*/g, "")
    .trim();
}

function getStatusConfig(level: number | undefined) {
  if (level === 2) {
    return {
      label: "SIAGA GEJOLAK",
      desc: "Probabilitas tinggi gejolak volatilitas pasar dalam 1 jam ke depan.",
      badgeBg: "bg-rose-50",
      badgeBorder: "border-rose-200",
      badgeText: "text-rose-700",
      dot: "bg-rose-600",
      accentBorder: "border-l-rose-600",
      Icon: ShieldAlert,
    };
  }
  if (level === 1) {
    return {
      label: "WASPADA",
      desc: "Peningkatan tekanan sentimen negatif atau fluktuasi kurs/indeks terdeteksi.",
      badgeBg: "bg-amber-50",
      badgeBorder: "border-amber-200",
      badgeText: "text-amber-700",
      dot: "bg-amber-500",
      accentBorder: "border-l-amber-500",
      Icon: AlertTriangle,
    };
  }
  return {
    label: "NORMAL",
    desc: "Kondisi sentimen publik dan volatilitas intraday berada pada rezim stabil.",
    badgeBg: "bg-emerald-50",
    badgeBorder: "border-emerald-200",
    badgeText: "text-emerald-700",
    dot: "bg-emerald-600",
    accentBorder: "border-l-emerald-600",
    Icon: ShieldCheck,
  };
}

function formatWIB(iso: string | undefined) {
  if (!iso) return "—";
  try {
    return (
      new Date(iso).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB"
    );
  } catch {
    return iso;
  }
}

function formatAxisTick(iso: string, range: TimeRange) {
  try {
    const d = new Date(iso);
    if (range === "24h") {
      return d.toLocaleTimeString("id-ID", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
    return d.toLocaleDateString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
    });
  } catch {
    return iso;
  }
}

function getSentimentBadge(label: SentimentComment["sentiment_label"]) {
  if (label === -1) {
    return {
      text: "NEGATIF",
      className: "bg-rose-50 text-rose-700 border-rose-200",
    };
  }
  if (label === 1) {
    return {
      text: "POSITIF",
      className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    };
  }
  return {
    text: "NETRAL",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  };
}

function computeStressTestProjection(
  negRatio: number,
  vol4h: number,
  ihsgVol: number
) {
  const n = Math.max(0, Math.min(1, negRatio));
  const c = Math.max(0, Math.min(1, vol4h / 150));
  const v = Math.max(0, Math.min(3.0, (ihsgVol - 0.0005) / 0.0045));

  const logitNormal = 2.4 - 2.6 * n - 1.2 * c - 2.8 * v;
  const logitWaspada = -0.2 + 2.2 * n + 1.1 * c + 1.8 * v;
  const logitSiaga = -2.8 + 3.4 * n + 1.6 * c + 3.6 * v;

  const maxLogit = Math.max(logitNormal, logitWaspada, logitSiaga);
  const expN = Math.exp(logitNormal - maxLogit);
  const expW = Math.exp(logitWaspada - maxLogit);
  const expS = Math.exp(logitSiaga - maxLogit);
  const sum = expN + expW + expS;

  const probNormal = (expN / sum) * 100;
  const probWaspada = (expW / sum) * 100;
  const probSiaga = (expS / sum) * 100;

  let level: 0 | 1 | 2 = 0;
  if (probSiaga >= probWaspada && probSiaga >= probNormal) {
    level = 2;
  } else if (probWaspada >= probNormal) {
    level = 1;
  }

  return { probNormal, probWaspada, probSiaga, level };
}

interface ChartPoint {
  bucket_time: string;
  time: string;
  fullTime: string;
  ihsg: number;
  usdidr: number;
  sentiment: number;
  negativeRatio: number;
  warningLevel: number;
  isEscalation: boolean;
  volume: number;
}

function isMarketSessionWIB(iso: string): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(iso));

    const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);

    const isWeekday = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday);
    const totalMinutes = hour * 60 + minute;
    return isWeekday && totalMinutes >= 9 * 60 && totalMinutes <= 16 * 60 + 15;
  } catch {
    return false;
  }
}

function CustomChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const pt = payload[0].payload;
  const st = getStatusConfig(pt.warningLevel);
  const marketActive = isMarketSessionWIB(pt.bucket_time);

  return (
    <div className="bg-white border border-[#E2E8F0] shadow-sm p-3.5 min-w-[240px] text-xs tabular-nums space-y-2">
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-[#E2E8F0]">
        <div>
          <div className="font-medium text-slate-600">{pt.fullTime}</div>
          <div
            className={`text-[10px] font-medium mt-0.5 ${
              marketActive ? "text-emerald-700" : "text-slate-400"
            }`}
          >
            {marketActive ? "Sesi Bursa Aktif" : "Bursa Tutup (Off-Market)"}
          </div>
        </div>
        <span
          className={`px-2 py-0.5 text-[10px] font-semibold border ${st.badgeBg} ${st.badgeBorder} ${st.badgeText}`}
        >
          {st.label}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">IHSG (^JKSE)</span>
          <span className="font-semibold text-[#090D16]">
            {pt.ihsg.toLocaleString("id-ID", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Kurs USD/IDR</span>
          <span className="font-semibold text-[#090D16]">
            Rp{pt.usdidr.toLocaleString("id-ID", { maximumFractionDigits: 0 })}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Sentimen 1J</span>
          <span className="font-semibold text-[#090D16]">
            {pt.sentiment.toFixed(3)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Rasio Negatif</span>
          <span className="font-semibold text-rose-700">
            {(pt.negativeRatio * 100).toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [range, setRange] = useState<TimeRange>("7d");
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");
  const [activeSource, setActiveSource] = useState<SourceFilterTab>("all");
  const [showIhsg, setShowIhsg] = useState<boolean>(true);
  const [showSentiment, setShowSentiment] = useState<boolean>(true);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [selectedIncident, setSelectedIncident] = useState<IncidentLog | null>(
    null
  );

  // What-If Simulator overrides (null means synced to actual latest)
  const [simNegRatio, setSimNegRatio] = useState<number | null>(null);
  const [simVol4h, setSimVol4h] = useState<number | null>(null);
  const [simIhsgVol, setSimIhsgVol] = useState<number | null>(null);

  const loadData = useCallback(
    async (targetRange: TimeRange, isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await fetch(`/api/dashboard?range=${targetRange}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: DashboardPayload = await res.json();
        setData(json);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Gagal mengambil data telemetri dari Neon PostgreSQL."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/dashboard?range=${range}`, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<DashboardPayload>;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Gagal mengambil data telemetri dari Neon PostgreSQL."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range]);

  const latest = data?.latest ?? null;
  const summary = data?.summary;
  const status = getStatusConfig(latest?.warning_level);
  const StatusIcon = status.Icon;

  const actualNegRatio = latest
    ? Math.max(0, Math.min(1, Number(latest.negative_ratio_1h ?? 0)))
    : 0.25;
  const actualVol4h = latest
    ? Math.max(0, Math.min(150, Number(latest.comment_volume_4h ?? 0)))
    : 12;
  const actualIhsgVol = latest
    ? Math.max(0.0001, Math.min(0.025, Number(latest.ihsg_volatility_1h ?? 0.0012)))
    : 0.0012;

  const effectiveNegRatio = simNegRatio ?? actualNegRatio;
  const effectiveVol4h = simVol4h ?? actualVol4h;
  const effectiveIhsgVol = simIhsgVol ?? actualIhsgVol;

  const simResult = useMemo(
    () =>
      computeStressTestProjection(
        effectiveNegRatio,
        effectiveVol4h,
        effectiveIhsgVol
      ),
    [effectiveNegRatio, effectiveVol4h, effectiveIhsgVol]
  );
  const simStatus = getStatusConfig(simResult.level);
  const SimStatusIcon = simStatus.Icon;

  const chartData: ChartPoint[] = useMemo(() => {
    if (!data?.logs) return [];
    return data.logs.map((row, idx) => {
      const warningLevel = Number(row.warning_level ?? 0);
      const prevWarningLevel =
        idx > 0 ? Number(data.logs[idx - 1].warning_level ?? 0) : 0;
      const isEscalation = warningLevel >= 1 && prevWarningLevel < warningLevel;
      return {
        bucket_time: row.bucket_time,
        time: formatAxisTick(row.bucket_time, range),
        fullTime: formatWIB(row.bucket_time),
        ihsg: Number(row.ihsg_close),
        usdidr: Number(row.usdidr_close),
        sentiment: Number(Number(row.weighted_sentiment_1h).toFixed(4)),
        negativeRatio: Number(row.negative_ratio_1h ?? 0),
        warningLevel,
        isEscalation,
        volume: Number(row.comment_volume),
      };
    });
  }, [data, range]);

  const filteredComments = useMemo(() => {
    if (!data?.comments) return [];
    return data.comments.filter((c) => {
      const matchSent =
        activeFilter === "all" || c.sentiment_label === activeFilter;
      const matchSrc =
        activeSource === "all" ||
        (c.platform || "YouTube") === activeSource;
      return matchSent && matchSrc;
    });
  }, [data, activeFilter, activeSource]);

  const handleSelectIncident = (incident: IncidentLog) => {
    setSelectedIncident(incident);
    const existsInCurrent = chartData.some(
      (d) => d.bucket_time === incident.bucket_time
    );
    if (!existsInCurrent && range !== "all") {
      setRange("all");
    }
  };

  const handleExportCSV = () => {
    if (!data?.logs || data.logs.length === 0) return;
    const headers = [
      "bucket_time",
      "ihsg_close",
      "usdidr_close",
      "weighted_sentiment_1h",
      "negative_ratio_1h",
      "warning_level",
      "prob_normal",
      "prob_waspada",
      "prob_siaga",
    ];
    const rows = data.logs.map((row) =>
      [
        row.bucket_time,
        row.ihsg_close,
        row.usdidr_close,
        row.weighted_sentiment_1h,
        row.negative_ratio_1h,
        row.warning_level,
        row.prob_normal,
        row.prob_waspada,
        row.prob_siaga,
      ].join(",")
    );
    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `garudapulse-telemetry-${range}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const probNormal = latest
    ? Math.round(Number(latest.prob_normal) * 1000) / 10
    : 0;
  const probWaspada = latest
    ? Math.round(Number(latest.prob_waspada) * 1000) / 10
    : 0;
  const probSiaga = latest
    ? Math.round(Number(latest.prob_siaga) * 1000) / 10
    : 0;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#090D16]">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 border-b border-[#E2E8F0]">
        <div className="mx-auto max-w-7xl px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#090D16] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Cerita Sistem</span>
            </Link>
            <span className="hidden sm:inline-block h-4 w-px bg-[#E2E8F0]" />
            <span className="hidden sm:inline-block text-xs font-medium uppercase tracking-widest text-slate-500">
              GARUDAPULSE · KONSOL REAL-TIME
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <span className="hidden lg:inline-block text-xs text-slate-500 tabular-nums mr-2">
              Pembaruan: {formatWIB(latest?.bucket_time ?? data?.fetched_at)}
            </span>

            <motion.button
              type="button"
              onClick={() => setChatOpen(true)}
              whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-2 border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#090D16] transition-colors cursor-pointer"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>Tanya Analis AI</span>
            </motion.button>

            <motion.button
              type="button"
              onClick={handleExportCSV}
              disabled={!data?.logs?.length}
              whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-2 border border-[#E2E8F0] bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-[#090D16] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh CSV</span>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => loadData(range, true)}
              disabled={refreshing}
              whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-2 border border-[#090D16] bg-[#090D16] hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>{refreshing ? "Memuat..." : "Refresh"}</span>
            </motion.button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8 space-y-6">
        {error && (
          <div className="border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
            Koneksi telemetri terganggu: {error}
          </div>
        )}

        {/* Real-Time Early Warning Status Banner */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EASE_EDITORIAL }}
          className={`bg-white border border-[#E2E8F0] border-l-4 ${status.accentBorder} p-6`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-semibold border ${status.badgeBg} ${status.badgeBorder} ${status.badgeText}`}
                >
                  <span className={`h-2 w-2 rounded-full ${status.dot}`} />
                  STATUS LIGHTGBM: {status.label}
                </span>
                {(() => {
                  const anom =
                    latest?.anomaly_score !== null &&
                    latest?.anomaly_score !== undefined
                      ? Number(latest.anomaly_score)
                      : null;
                  const anomClass =
                    anom !== null && anom >= 70
                      ? "bg-rose-50 border-rose-200 text-rose-700"
                      : anom !== null && anom >= 40
                      ? "bg-amber-50 border-amber-200 text-amber-700"
                      : "bg-slate-50 border-slate-200 text-slate-700";
                  return (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold border tabular-nums ${anomClass}`}
                    >
                      <Radar className="w-3.5 h-3.5" />
                      <span>
                        SKOR ANOMALI (ISOLATION FOREST):{" "}
                        {anom !== null ? `${anom.toFixed(1)}/100` : "—"}
                      </span>
                    </span>
                  );
                })()}
                <span className="text-xs text-slate-500 tabular-nums">
                  Pemicu Utama:{" "}
                  <strong className="text-[#090D16] font-semibold">
                    {latest?.top_feature_driver ?? "—"}
                  </strong>
                </span>
              </div>

              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#090D16] flex items-center gap-2.5">
                <StatusIcon className="w-5 h-5 shrink-0" />
                <span>Status Peringatan Dini Pasar Modal (Horizon 1 Jam)</span>
              </h1>
              <p className="text-sm text-slate-600">{status.desc}</p>
            </div>

            {/* Probability Bars */}
            <div className="lg:col-span-5 space-y-3 border-t lg:border-t-0 lg:border-l border-[#E2E8F0] pt-4 lg:pt-0 lg:pl-6">
              <div className="space-y-1">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-slate-600 font-medium">prob_normal</span>
                  <span className="font-semibold text-emerald-700">
                    {probNormal.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-500"
                    style={{ width: `${Math.min(100, probNormal)}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-slate-600 font-medium">prob_waspada</span>
                  <span className="font-semibold text-amber-700">
                    {probWaspada.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-500"
                    style={{ width: `${Math.min(100, probWaspada)}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-slate-600 font-medium">prob_siaga</span>
                  <span className="font-semibold text-rose-700">
                    {probSiaga.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 transition-all duration-500"
                    style={{ width: `${Math.min(100, probSiaga)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* 4 KPI Cards (Inter Tight + tabular-nums) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.05, ease: EASE_EDITORIAL }}
            className="bg-white border border-[#E2E8F0] p-5"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              IHSG (^JKSE)
            </p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#090D16]">
              {loading
                ? "..."
                : latest?.ihsg_close
                ? Number(latest.ihsg_close).toLocaleString("id-ID", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })
                : "—"}
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              Volatilitas 1H:{" "}
              {latest?.ihsg_volatility_1h !== undefined
                ? Number(latest.ihsg_volatility_1h).toFixed(5)
                : "—"}
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1, ease: EASE_EDITORIAL }}
            className="bg-white border border-[#E2E8F0] p-5"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              KURS USD/IDR (IDR=X)
            </p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#090D16]">
              {loading
                ? "..."
                : latest?.usdidr_close
                ? `Rp${Number(latest.usdidr_close).toLocaleString("id-ID", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  })}`
                : "—"}
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              Volatilitas 1H:{" "}
              {latest?.usdidr_volatility_1h !== undefined
                ? Number(latest.usdidr_volatility_1h).toFixed(5)
                : "—"}
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.15, ease: EASE_EDITORIAL }}
            className="bg-white border border-[#E2E8F0] p-5"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              TOTAL KORPUS SENTIMEN PUBLIK
            </p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#090D16]">
              {loading
                ? "..."
                : summary
                ? summary.total_comments.toLocaleString("id-ID")
                : "0"}
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              <span className="text-rose-700 font-medium">
                -{summary?.negative_count ?? 0}
              </span>{" "}
              · <span>0:{summary?.neutral_count ?? 0}</span> ·{" "}
              <span className="text-emerald-700 font-medium">
                +{summary?.positive_count ?? 0}
              </span>
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.2, ease: EASE_EDITORIAL }}
            className="bg-white border border-[#E2E8F0] p-5"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              LATENSI CPU INDOBERT ONNX INT8
            </p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#090D16]">
              {loading
                ? "..."
                : summary
                ? `${Number(summary.avg_latency_ms).toFixed(2)} ms`
                : "—"}
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              119,5 MB · 92,16% Val Acc
            </p>
          </motion.div>
        </section>

        {/* Chart + Historical Incident Replay */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* ComposedChart (8 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.25, ease: EASE_EDITORIAL }}
            className="lg:col-span-8 bg-white border border-[#E2E8F0] p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 tabular-nums">
                    KORELASI MULTIMODAL INTRADAY ({chartData.length} BUCKET · 15 MENIT)
                  </p>
                  <h2 className="mt-1 font-display text-lg font-bold text-[#090D16]">
                    Pergerakan IHSG (^JKSE) vs. Indeks Sentimen Tertimbang 1 Jam
                  </h2>
                </div>

                {/* Time Range Selector Tabs with layoutId */}
                <div className="inline-flex border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                  {RANGE_TABS.map((tab) => {
                    const isActive = range === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setRange(tab.key)}
                        className={`relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          isActive
                            ? "text-white"
                            : "text-slate-600 hover:text-[#090D16]"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="chartRangePill"
                            transition={{
                              duration: 0.3,
                              ease: EASE_EDITORIAL,
                            }}
                            className="absolute inset-0 bg-[#090D16]"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Incident Replay Banner */}
              {selectedIncident && (
                <div className="mb-4 border border-amber-200 bg-amber-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-800 tabular-nums space-y-0.5">
                    <div className="font-semibold text-[#090D16]">
                      Replay Insiden:{" "}
                      {selectedIncident.warning_level === 2
                        ? "SIAGA GEJOLAK"
                        : "WASPADA"}{" "}
                      · {formatWIB(selectedIncident.bucket_time)}
                    </div>
                    <div className="text-slate-600">
                      IHSG:{" "}
                      {Number(selectedIncident.ihsg_close).toLocaleString(
                        "id-ID",
                        { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                      )}{" "}
                      · Rasio Negatif:{" "}
                      {(Number(selectedIncident.negative_ratio_1h) * 100).toFixed(
                        1
                      )}
                      % · Pemicu: {selectedIncident.top_feature_driver}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedIncident(null)}
                    className="inline-flex items-center gap-1.5 border border-[#090D16] bg-white px-3 py-1.5 text-xs font-semibold text-[#090D16] hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset ke Live</span>
                  </button>
                </div>
              )}
            </div>

            {/* Interactive Series Legend */}
            <div className="flex flex-wrap items-center gap-3 pb-3 text-xs">
              <button
                type="button"
                onClick={() => setShowIhsg((v) => !v)}
                className={`inline-flex items-center gap-2 px-2.5 py-1 border transition-opacity cursor-pointer ${
                  showIhsg
                    ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#090D16]"
                    : "border-[#E2E8F0] bg-white text-slate-400 opacity-60"
                }`}
              >
                <span className="h-0.5 w-3.5 bg-[#090D16]" />
                <span className="font-medium">IHSG (^JKSE)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSentiment((v) => !v)}
                className={`inline-flex items-center gap-2 px-2.5 py-1 border transition-opacity cursor-pointer ${
                  showSentiment
                    ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#090D16]"
                    : "border-[#E2E8F0] bg-white text-slate-400 opacity-60"
                }`}
              >
                <span className="h-2.5 w-2.5 bg-slate-400/50 border border-slate-500" />
                <span className="font-medium">Sentimen Tertimbang 1J</span>
              </button>

              <span className="ml-auto hidden sm:inline-flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#D97706]" />
                  Waspada
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
                  Siaga
                </span>
              </span>
            </div>

            <div className="h-[360px] w-full">
              {chartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  {loading
                    ? "Memuat data grafik dari Neon PostgreSQL..."
                    : "Belum ada data log pada tabel early_warning_logs."}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="sentimentAreaGrad"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#64748B"
                          stopOpacity={0.28}
                        />
                        <stop
                          offset="100%"
                          stopColor="#64748B"
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="bucket_time"
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      tickLine={false}
                      axisLine={{ stroke: "#E2E8F0" }}
                      minTickGap={32}
                      tickFormatter={(val: string) =>
                        formatAxisTick(val, range)
                      }
                    />
                    <YAxis
                      yAxisId="left"
                      domain={["auto", "auto"]}
                      tick={{ fontSize: 11, fill: "#090D16" }}
                      tickLine={false}
                      axisLine={false}
                      width={64}
                      tickFormatter={(val: number) =>
                        val.toLocaleString("id-ID", {
                          maximumFractionDigits: 0,
                        })
                      }
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[-1, 1]}
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      tickLine={false}
                      axisLine={false}
                      width={46}
                      tickFormatter={(val: number) => val.toFixed(1)}
                    />
                    <ReferenceLine
                      yAxisId="right"
                      y={0}
                      stroke="#94A3B8"
                      strokeDasharray="4 4"
                    />
                    {selectedIncident && (
                      <ReferenceLine
                        yAxisId="left"
                        x={selectedIncident.bucket_time}
                        stroke={
                          selectedIncident.warning_level === 2
                            ? "#E11D48"
                            : "#D97706"
                        }
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    )}
                    <Tooltip content={<CustomChartTooltip />} />
                    {showSentiment && (
                      <Area
                        yAxisId="right"
                        type="monotone"
                        dataKey="sentiment"
                        name="weighted_sentiment_1h"
                        stroke="#64748B"
                        strokeWidth={1.5}
                        fill="url(#sentimentAreaGrad)"
                      />
                    )}
                    {showIhsg && (
                      <Line
                        yAxisId="left"
                        type="monotone"
                        dataKey="ihsg"
                        name="IHSG (^JKSE)"
                        stroke="#090D16"
                        strokeWidth={2}
                        dot={(dotProps) => {
                          const { cx, cy, payload } = dotProps as {
                            cx?: number;
                            cy?: number;
                            payload?: ChartPoint;
                          };
                          if (
                            cx == null ||
                            cy == null ||
                            !payload ||
                            !payload.isEscalation
                          ) {
                            return (
                              <g
                                key={`dot-empty-${payload?.bucket_time ?? cx}`}
                              />
                            );
                          }
                          const fill =
                            payload.warningLevel === 2 ? "#E11D48" : "#D97706";
                          return (
                            <circle
                              key={`dot-warn-${payload.bucket_time}`}
                              cx={cx}
                              cy={cy}
                              r={4}
                              fill={fill}
                              stroke="#FFFFFF"
                              strokeWidth={1.5}
                            />
                          );
                        }}
                        activeDot={{ r: 4.5, fill: "#090D16" }}
                      />
                    )}
                    <Brush
                      dataKey="time"
                      height={24}
                      stroke="#CBD5E1"
                      fill="#F8FAFC"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </motion.div>

          {/* Historical Incident Log Panel (4 cols) */}
          <motion.aside
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3, ease: EASE_EDITORIAL }}
            className="lg:col-span-4 bg-white border border-[#E2E8F0] p-6 flex flex-col"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  HISTORICAL INCIDENT REPLAY
                </p>
                <h2 className="mt-1 font-display text-base font-bold text-[#090D16]">
                  Log Insiden Waspada &amp; Siaga Terdeteksi
                </h2>
              </div>
              <History className="w-4 h-4 text-slate-500 shrink-0" />
            </div>

            <div className="mt-3 divide-y divide-[#E2E8F0] overflow-y-auto max-h-[340px] pr-1">
              {!data?.incidents || data.incidents.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  Belum ada insiden Waspada atau Siaga Gejolak yang tercatat.
                </p>
              ) : (
                data.incidents.map((inc) => {
                  const isSelected =
                    selectedIncident?.bucket_time === inc.bucket_time;
                  const isSiaga = inc.warning_level === 2;
                  return (
                    <button
                      key={inc.bucket_time}
                      type="button"
                      onClick={() => handleSelectIncident(inc)}
                      className={`w-full text-left py-3 px-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-slate-100 border-l-2 border-l-[#090D16]"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-semibold border ${
                            isSiaga
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-700 border-amber-200"
                          }`}
                        >
                          {isSiaga ? "SIAGA GEJOLAK" : "WASPADA"}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {formatWIB(inc.bucket_time)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                        <span>
                          IHSG{" "}
                          {Number(inc.ihsg_close).toLocaleString("id-ID", {
                            maximumFractionDigits: 0,
                          })}
                        </span>
                        <span>
                          Neg {(Number(inc.negative_ratio_1h) * 100).toFixed(0)}%
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.aside>
        </section>

        {/* Interactive Stress-Test & What-If Simulator */}
        <section className="bg-white border border-[#E2E8F0] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                PANEL SIMULASI SIDANG TA · ANALISIS SENSITIVITAS
              </p>
              <h2 className="mt-1 font-display text-xl font-bold text-[#090D16] flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-600" />
                <span>
                  Simulator Stress-Test Rezim Pasar (What-If Analysis)
                </span>
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                setSimNegRatio(null);
                setSimVol4h(null);
                setSimIhsgVol(null);
              }}
              className="inline-flex items-center gap-1.5 border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#090D16] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Kondisi Aktual</span>
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Parameter Sliders */}
            <div className="lg:col-span-7 space-y-6">
              {/* Slider 1: negative_ratio_1h */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <label
                    htmlFor="sim-neg-ratio"
                    className="font-medium text-[#090D16]"
                  >
                    Rasio Sentimen Negatif 1 Jam (negative_ratio_1h)
                  </label>
                  <span className="font-display text-base font-bold tabular-nums text-[#090D16]">
                    {(effectiveNegRatio * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  id="sim-neg-ratio"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(effectiveNegRatio * 100)}
                  onChange={(e) =>
                    setSimNegRatio(Number(e.target.value) / 100)
                  }
                  className="w-full accent-[#090D16] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>0% (Optimis)</span>
                  <span>50%</span>
                  <span>100% (Tekanan Ekstrem)</span>
                </div>
              </div>

              {/* Slider 2: comment_volume_4h */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <label
                    htmlFor="sim-vol-4h"
                    className="font-medium text-[#090D16]"
                  >
                    Volume Diskusi Berita 4 Jam (comment_volume_4h)
                  </label>
                  <span className="font-display text-base font-bold tabular-nums text-[#090D16]">
                    {Math.round(effectiveVol4h)} komentar
                  </span>
                </div>
                <input
                  id="sim-vol-4h"
                  type="range"
                  min={0}
                  max={150}
                  step={1}
                  value={Math.round(effectiveVol4h)}
                  onChange={(e) => setSimVol4h(Number(e.target.value))}
                  className="w-full accent-[#090D16] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>0 komentar</span>
                  <span>75 komentar</span>
                  <span>150 komentar</span>
                </div>
              </div>

              {/* Slider 3: ihsg_volatility_1h */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <label
                    htmlFor="sim-ihsg-vol"
                    className="font-medium text-[#090D16]"
                  >
                    Volatilitas Intraday IHSG 1 Jam (ihsg_volatility_1h)
                  </label>
                  <span className="font-display text-base font-bold tabular-nums text-[#090D16]">
                    {effectiveIhsgVol.toFixed(4)}
                  </span>
                </div>
                <input
                  id="sim-ihsg-vol"
                  type="range"
                  min={0.0001}
                  max={0.025}
                  step={0.0001}
                  value={effectiveIhsgVol}
                  onChange={(e) => setSimIhsgVol(Number(e.target.value))}
                  className="w-full accent-[#090D16] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>0.0001 (Tenang)</span>
                  <span>0.0125</span>
                  <span>0.0250 (Gejolak Tinggi)</span>
                </div>
              </div>
            </div>

            {/* Right Column: Projected Status Output */}
            <div
              className={`lg:col-span-5 bg-[#F8FAFC] border border-[#E2E8F0] border-l-4 ${simStatus.accentBorder} p-6 space-y-5`}
            >
              <div className="space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  PROYEKSI STATUS PERINGATAN DINI
                </span>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold border ${simStatus.badgeBg} ${simStatus.badgeBorder} ${simStatus.badgeText}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${simStatus.dot}`} />
                    {simStatus.label}
                  </span>
                  <SimStatusIcon className="w-4 h-4 text-slate-700" />
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  {simStatus.desc}
                </p>
              </div>

              <div className="space-y-3 pt-4 border-t border-[#E2E8F0]">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-slate-600 font-medium">Normal</span>
                    <span className="font-semibold text-emerald-700">
                      {simResult.probNormal.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-200"
                      style={{ width: `${simResult.probNormal}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-slate-600 font-medium">Waspada</span>
                    <span className="font-semibold text-amber-700">
                      {simResult.probWaspada.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-200"
                      style={{ width: `${simResult.probWaspada}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-slate-600 font-medium">
                      Siaga Gejolak
                    </span>
                    <span className="font-semibold text-rose-700">
                      {simResult.probSiaga.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-rose-600 transition-all duration-200"
                      style={{ width: `${simResult.probSiaga}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Proyeksi Rentang Pasar (t+1 Jam) & Analisis Kausalitas Lead-Lag */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Kartu Proyeksi Rentang Pasar (Horizon t+1 Jam) - 6 cols */}
          <div className="lg:col-span-6 bg-white border border-[#E2E8F0] p-6 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  SHORT-HORIZON QUANTILE FORECASTING (α = 0,1 · 0,5 · 0,9)
                </p>
                <h2 className="mt-1 font-display text-lg font-bold text-[#090D16] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-slate-600" />
                  <span>Proyeksi Rentang Pasar (Horizon t+1 Jam)</span>
                </h2>
              </div>
              <span className="px-2.5 py-1 text-[11px] font-semibold border border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 tabular-nums">
                LightGBM Quantile
              </span>
            </div>

            {latest?.ihsg_pred_low == null || latest?.usdidr_pred_low == null ? (
              <p className="py-10 text-center text-xs text-slate-400">
                {loading
                  ? "Memuat proyeksi kuantil t+1 jam..."
                  : "Proyeksi kuantil belum tersedia untuk bucket terbaru."}
              </p>
            ) : (
              <div className="mt-5 space-y-5">
                {/* IHSG Quantile Range */}
                <div className="border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      IHSG (^JKSE) · t+1 Jam
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      Aktual:{" "}
                      <strong className="text-[#090D16]">
                        {Number(latest.ihsg_close).toLocaleString("id-ID", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-1">
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Batas Bawah (P10)
                      </p>
                      <p className="font-display text-xl font-bold tabular-nums text-rose-700">
                        {Number(latest.ihsg_pred_low).toLocaleString("id-ID", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="text-center border-x border-[#E2E8F0] px-2">
                      <p className="text-[11px] text-slate-500">Median (P50)</p>
                      <p className="font-display text-xl font-bold tabular-nums text-[#090D16]">
                        {Number(latest.ihsg_pred_mid).toLocaleString("id-ID", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">
                        Batas Atas (P90)
                      </p>
                      <p className="font-display text-xl font-bold tabular-nums text-emerald-700">
                        {Number(latest.ihsg_pred_high).toLocaleString("id-ID", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>
                </div>

                {/* USD/IDR Quantile Range */}
                <div className="border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Kurs USD/IDR (IDR=X) · t+1 Jam
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      Aktual:{" "}
                      <strong className="text-[#090D16]">
                        Rp
                        {Number(latest.usdidr_close).toLocaleString("id-ID", {
                          maximumFractionDigits: 0,
                        })}
                      </strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Batas Bawah (P10)
                      </p>
                      <p className="font-display text-xl font-bold tabular-nums text-emerald-700">
                        Rp
                        {Number(latest.usdidr_pred_low).toLocaleString("id-ID", {
                          maximumFractionDigits: 0,
                        })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">
                        Batas Atas (P90)
                      </p>
                      <p className="font-display text-xl font-bold tabular-nums text-rose-700">
                        Rp
                        {Number(latest.usdidr_pred_high).toLocaleString(
                          "id-ID",
                          {
                            maximumFractionDigits: 0,
                          }
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Panel Analisis Kausalitas & Lead-Lag (Sentimen -> Volatilitas Pasar) - 6 cols */}
          <div className="lg:col-span-6 bg-white border border-[#E2E8F0] p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  CROSS-CORRELATION &amp; GRANGER CAUSALITY
                </p>
                <h2 className="mt-1 font-display text-lg font-bold text-[#090D16] flex items-center gap-2">
                  <GitCommitHorizontal className="w-4 h-4 text-slate-600" />
                  <span>
                    Analisis Kausalitas &amp; Lead-Lag (Sentimen → Volatilitas)
                  </span>
                </h2>
              </div>

              {latest?.lead_lag_metrics && (
                <span
                  className={`px-2.5 py-1 text-[11px] font-semibold border tabular-nums ${
                    latest.lead_lag_metrics.is_significant
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-slate-50 border-slate-200 text-slate-700"
                  }`}
                >
                  Granger p ={" "}
                  {Number(latest.lead_lag_metrics.granger_p_value).toFixed(4)}{" "}
                  ·{" "}
                  {latest.lead_lag_metrics.is_significant
                    ? "Signifikan (p < 0,05)"
                    : "Observasi (p ≥ 0,05)"}
                </span>
              )}
            </div>

            {!latest?.lead_lag_metrics?.lags ? (
              <p className="py-10 text-center text-xs text-slate-400">
                {loading
                  ? "Memuat metrik korelasi silang & uji Granger..."
                  : "Metrik lead-lag belum tersedia."}
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={latest.lead_lag_metrics.lags}
                      margin={{ top: 24, right: 12, left: -4, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="lag"
                        tick={{ fontSize: 11, fill: "#090D16" }}
                        tickLine={false}
                        axisLine={{ stroke: "#E2E8F0" }}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "#64748B" }}
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tickFormatter={(v: number) => v.toFixed(3)}
                      />
                      <ReferenceLine y={0} stroke="#CBD5E1" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          borderColor: "#E2E8F0",
                          borderRadius: "0px",
                          fontSize: "12px",
                        }}
                        formatter={(val) => [
                          Number(val).toFixed(4),
                          "Korelasi Silang (r)",
                        ]}
                      />
                      <Bar dataKey="correlation" maxBarSize={42}>
                        <LabelList
                          dataKey="correlation"
                          position="top"
                          formatter={(v) => Number(v).toFixed(3)}
                          style={{
                            fontSize: "11px",
                            fill: "#0F172A",
                            fontVariantNumeric: "tabular-nums",
                            fontWeight: 600,
                          }}
                        />
                        {(() => {
                          const maxAbs = Math.max(
                            ...latest.lead_lag_metrics.lags.map((l) =>
                              Math.abs(l.correlation)
                            )
                          );
                          return latest.lead_lag_metrics.lags.map((entry) => {
                            const isMax =
                              maxAbs > 0 &&
                              Math.abs(entry.correlation) === maxAbs;
                            return (
                              <Cell
                                key={entry.lag}
                                fill={isMax ? "#0F172A" : "#94A3B8"}
                              />
                            );
                          });
                        })()}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                  <span>
                    Uji F Granger:{" "}
                    <strong className="text-[#090D16]">
                      {Number(
                        latest.lead_lag_metrics.granger_f_stat
                      ).toFixed(3)}
                    </strong>
                  </span>
                  <span>
                    Sampel:{" "}
                    <strong className="text-[#090D16]">
                      {latest.lead_lag_metrics.sample_size.toLocaleString(
                        "id-ID"
                      )}{" "}
                      bucket
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Klaster Isu Ekonomi Dominan (Topic Clustering) & Distribusi Sumber */}
        <section className="bg-white border border-[#E2E8F0] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                PEMODELAN TOPIK TF-IDF + MINIBATCH K-MEANS
              </p>
              <h2 className="mt-1 font-display text-lg font-bold text-[#090D16] flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-600" />
                <span>Klaster Isu Ekonomi Dominan (Topic Clustering)</span>
              </h2>
            </div>

            {data?.sources && data.sources.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-slate-600">
                {(["YouTube", "Portal Berita"] as const).map((plat) => {
                  const totalPlat = data.sources
                    .filter((s) => s.platform === plat)
                    .reduce((acc, s) => acc + Number(s.doc_count), 0);
                  return (
                    <span
                      key={plat}
                      className="px-2.5 py-1 border border-[#E2E8F0] bg-[#F8FAFC] font-medium"
                    >
                      {plat}:{" "}
                      <strong className="text-[#090D16]">
                        {totalPlat.toLocaleString("id-ID")}
                      </strong>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {!data?.topics || data.topics.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              {loading
                ? "Memuat klaster isu ekonomi..."
                : "Belum ada data klaster topik. Jalankan siklus pipeline untuk menghasilkan klaster."}
            </p>
          ) : (
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              {data.topics.map((topic) => {
                const negPct = Math.round(Number(topic.negative_ratio) * 100);
                const barColor =
                  negPct >= 60
                    ? "bg-rose-600"
                    : negPct >= 40
                    ? "bg-amber-500"
                    : "bg-emerald-600";
                return (
                  <div
                    key={topic.topic_cluster}
                    className="border border-[#E2E8F0] bg-[#F8FAFC] p-4 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums mb-2">
                        <span className="font-semibold uppercase tracking-wider">
                          KLASTER TOPIK
                        </span>
                        <span className="font-semibold text-[#090D16]">
                          {topic.doc_count} dok
                        </span>
                      </div>
                      <h3 className="font-display text-sm font-bold text-[#090D16] leading-snug">
                        {topic.topic_cluster}
                      </h3>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {topic.keywords.map((kw) => (
                          <span
                            key={kw}
                            className="px-2 py-0.5 text-[11px] bg-white border border-[#E2E8F0] text-slate-700"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1 pt-3 border-t border-[#E2E8F0]">
                      <div className="flex justify-between text-[11px] tabular-nums">
                        <span className="text-slate-600">Tekanan Negatif</span>
                        <span className="font-semibold text-[#090D16]">
                          {negPct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full ${barColor}`}
                          style={{ width: `${Math.min(100, negPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Stream Komentar & Berita IndoBERT */}
        <section className="bg-white border border-[#E2E8F0] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                ALIRAN SENTIMEN PUBLIK MULTI-SUMBER (30 ITEM TERBARU)
              </p>
              <h2 className="mt-1 font-display text-lg font-bold text-[#090D16]">
                Live Stream Komentar &amp; Berita IndoBERT
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Source Filter Tabs */}
              <div className="inline-flex border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                {SOURCE_TABS.map((tab) => {
                  const isActive = activeSource === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveSource(tab.key)}
                      className={`relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        isActive
                          ? "text-white"
                          : "text-slate-600 hover:text-[#090D16]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="commentSourcePill"
                          transition={{ duration: 0.3, ease: EASE_EDITORIAL }}
                          className="absolute inset-0 bg-[#090D16]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Sentiment Filter Tabs with layoutId */}
              <div className="inline-flex border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                {FILTER_TABS.map((tab) => {
                  const isActive = activeFilter === tab.key;
                  return (
                    <button
                      key={String(tab.key)}
                      type="button"
                      onClick={() => setActiveFilter(tab.key)}
                      className={`relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        isActive
                          ? "text-white"
                          : "text-slate-600 hover:text-[#090D16]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="commentFilterPill"
                          transition={{ duration: 0.3, ease: EASE_EDITORIAL }}
                          className="absolute inset-0 bg-[#090D16]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="divide-y divide-[#E2E8F0]">
            {filteredComments.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                {loading
                  ? "Memuat komentar ekonomi & berita..."
                  : "Tidak ada item untuk kombinasi filter ini."}
              </div>
            ) : (
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredComments.map((comment) => {
                  const badge = getSentimentBadge(comment.sentiment_label);
                  const platformLabel = comment.platform || "YouTube";
                  const channelLabel = comment.channel_name || "Kanal Ekonomi";
                  return (
                    <motion.article
                      key={comment.comment_id}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.35, ease: EASE_EDITORIAL }}
                      className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="space-y-2 max-w-4xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold border ${badge.className}`}
                          >
                            {badge.text}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium border border-[#E2E8F0] bg-[#F8FAFC] text-[#090D16]">
                            {platformLabel} • {channelLabel}
                          </span>
                          {comment.topic_cluster && (
                            <span className="px-2 py-0.5 text-[11px] border border-[#E2E8F0] bg-white text-slate-600">
                              {comment.topic_cluster}
                            </span>
                          )}
                          <span className="text-xs text-slate-500 tabular-nums">
                            {formatWIB(comment.published_at)}
                          </span>
                          {platformLabel === "YouTube" && (
                            <span className="text-xs text-slate-400 tabular-nums inline-flex items-center gap-1">
                              <ThumbsUp className="w-3 h-3" />
                              {comment.like_count}
                            </span>
                          )}
                          {comment.source_url && (
                            <a
                              href={comment.source_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#090D16] underline underline-offset-2"
                            >
                              <span>Sumber</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <p className="text-sm leading-relaxed text-[#090D16]">
                          {sanitizeCommentText(comment.clean_text)}
                        </p>
                      </div>

                      <div className="shrink-0 sm:text-right text-xs tabular-nums text-slate-500 space-y-1">
                        <div>
                          Skor:{" "}
                          <span className="font-semibold text-[#090D16]">
                            {Number(comment.sentiment_score).toFixed(3)}
                          </span>
                        </div>
                        <div>
                          Latensi:{" "}
                          <span>
                            {Number(comment.inference_latency_ms).toFixed(1)} ms
                          </span>
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            )}
          </div>
        </section>
      </main>

      <MarketAnalystChat open={chatOpen} onClose={() => setChatOpen(false)} />
    </div>
  );
}
