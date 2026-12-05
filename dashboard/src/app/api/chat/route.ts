import { neon } from "@neondatabase/serverless";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface ChatMessageInput {
  role: "user" | "assistant";
  content: string;
}

function warningLabel(level: number | null | undefined): string {
  if (level === 2) return "SIAGA GEJOLAK";
  if (level === 1) return "WASPADA";
  return "NORMAL";
}

function sentimentLabelText(label: number | null | undefined): string {
  if (label === -1) return "NEGATIF";
  if (label === 1) return "POSITIF";
  return "NETRAL";
}

export async function POST(request: NextRequest) {
  try {
    const databaseUrl = process.env.DATABASE_URL;
    const groqApiKey = process.env.GROQ_API_KEY;

    if (!databaseUrl) {
      return new Response(
        JSON.stringify({ error: "DATABASE_URL belum dikonfigurasi." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    if (!groqApiKey) {
      return new Response(
        JSON.stringify({ error: "GROQ_API_KEY belum dikonfigurasi." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const body = (await request.json()) as { messages?: ChatMessageInput[] };
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    if (messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Pesan tidak boleh kosong." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const sql = neon(databaseUrl);

    const [recentLogsRows, topicsRows, commentsRows] = await Promise.all([
      sql`
        SELECT
          bucket_time,
          ihsg_close,
          usdidr_close,
          warning_level,
          prob_normal,
          prob_waspada,
          prob_siaga,
          anomaly_score,
          top_feature_driver,
          weighted_sentiment_1h,
          negative_ratio_1h,
          ihsg_pred_low,
          ihsg_pred_mid,
          ihsg_pred_high,
          usdidr_pred_low,
          usdidr_pred_high,
          lead_lag_metrics
        FROM early_warning_logs
        ORDER BY bucket_time DESC
        LIMIT 12
      `,
      sql`
        SELECT
          topic_cluster,
          COUNT(*)::int AS doc_count,
          COALESCE(
            COUNT(*) FILTER (WHERE sentiment_label = -1)::float / NULLIF(COUNT(*), 0),
            0
          )::float AS negative_ratio
        FROM sentiment_stream
        WHERE topic_cluster IS NOT NULL
          AND sentiment_label IS NOT NULL
        GROUP BY topic_cluster
        ORDER BY doc_count DESC
        LIMIT 5
      `,
      sql`
        SELECT
          published_at,
          COALESCE(platform, 'YouTube') AS platform,
          COALESCE(channel_name, 'Kanal Ekonomi') AS channel_name,
          clean_text,
          sentiment_label,
          sentiment_score
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
          AND clean_text IS NOT NULL
        ORDER BY published_at DESC
        LIMIT 8
      `,
    ]);

    interface EarlyWarningRow {
      bucket_time: string;
      ihsg_close: number | null;
      usdidr_close: number | null;
      warning_level: number | null;
      prob_normal: number | null;
      prob_waspada: number | null;
      prob_siaga: number | null;
      anomaly_score: number | null;
      top_feature_driver: string | null;
      weighted_sentiment_1h: number | null;
      negative_ratio_1h: number | null;
      ihsg_pred_low: number | null;
      ihsg_pred_mid: number | null;
      ihsg_pred_high: number | null;
      usdidr_pred_low: number | null;
      usdidr_pred_high: number | null;
      lead_lag_metrics: unknown;
    }

    const chronoLogs = [...(recentLogsRows as unknown as EarlyWarningRow[])].reverse();
    let lastValidIhsg: number | null = null;
    let lastValidUsdidr: number | null = null;

    const sanitizedRecent = chronoLogs.map((row) => {
      const ihsgVal = Number(row.ihsg_close);
      if (row.ihsg_close != null && Number.isFinite(ihsgVal) && ihsgVal > 0) {
        lastValidIhsg = ihsgVal;
      }
      const fxVal = Number(row.usdidr_close);
      if (row.usdidr_close != null && Number.isFinite(fxVal) && fxVal > 0) {
        lastValidUsdidr = fxVal;
      }
      return {
        ...row,
        ihsg_close: lastValidIhsg ?? ihsgVal,
        usdidr_close: lastValidUsdidr ?? fxVal,
      };
    });

    const latest =
      sanitizedRecent.length > 0
        ? sanitizedRecent[sanitizedRecent.length - 1]
        : null;
    const prevLog =
      sanitizedRecent.length > 1
        ? sanitizedRecent[sanitizedRecent.length - 2]
        : null;

    const isMarketFlatClosed =
      latest != null &&
      prevLog != null &&
      Math.abs(Number(latest.ihsg_close) - Number(prevLog.ihsg_close)) < 1e-6;

    const ihsgClosedNote = isMarketFlatClosed
      ? " (Harga penutupan terakhir — Bursa BEI sedang tutup)"
      : "";

    const latestContext = latest
      ? [
          `- Waktu Bucket Terakhir: ${new Date(latest.bucket_time).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`,
          `- IHSG (^JKSE): ${Number(latest.ihsg_close).toFixed(2)}${ihsgClosedNote}`,
          `- Kurs USD/IDR: Rp${Number(latest.usdidr_close).toFixed(0)}`,
          `- Status Peringatan Dini LightGBM: ${warningLabel(latest.warning_level)} (Probabilitas: Normal ${(Number(latest.prob_normal) * 100).toFixed(1)}%, Waspada ${(Number(latest.prob_waspada) * 100).toFixed(1)}%, Siaga ${(Number(latest.prob_siaga) * 100).toFixed(1)}%)`,
          `- Pemicu Fitur Utama (Top Feature Driver): ${latest.top_feature_driver ?? "Tidak tersedia"}`,
          `- Skor Anomali Isolation Forest: ${latest.anomaly_score != null ? `${Number(latest.anomaly_score).toFixed(2)}/100` : "Belum tersedia"}`,
          `- Indeks Sentimen Tertimbang 1 Jam: ${Number(latest.weighted_sentiment_1h).toFixed(4)} | Rasio Sentimen Negatif 1 Jam: ${(Number(latest.negative_ratio_1h) * 100).toFixed(1)}%`,
          latest.ihsg_pred_low != null
            ? `- Proyeksi Quantile IHSG t+1 Jam: Bawah (P10)=${Number(latest.ihsg_pred_low).toFixed(2)}, Median (P50)=${Number(latest.ihsg_pred_mid).toFixed(2)}, Atas (P90)=${Number(latest.ihsg_pred_high).toFixed(2)}`
            : "- Proyeksi Quantile IHSG t+1 Jam: Belum tersedia",
          latest.usdidr_pred_low != null
            ? `- Proyeksi Quantile USD/IDR t+1 Jam: Bawah (P10)=Rp${Number(latest.usdidr_pred_low).toFixed(0)}, Atas (P90)=Rp${Number(latest.usdidr_pred_high).toFixed(0)}`
            : "- Proyeksi Quantile USD/IDR t+1 Jam: Belum tersedia",
          latest.lead_lag_metrics
            ? `- Analisis Lead-Lag & Granger Causality: ${JSON.stringify(latest.lead_lag_metrics)}`
            : "- Analisis Lead-Lag & Granger Causality: Belum tersedia",
        ].join("\n")
      : "Data early_warning_logs saat ini kosong.";

    const topicsContext =
      topicsRows.length > 0
        ? topicsRows
            .map(
              (t, i) =>
                `${i + 1}. ${t.topic_cluster} — ${t.doc_count} dokumen, rasio sentimen negatif ${(Number(t.negative_ratio) * 100).toFixed(1)}%`
            )
            .join("\n")
        : "Belum ada klaster topik aktif.";

    const commentsContext =
      commentsRows.length > 0
        ? commentsRows
            .map(
              (c, i) =>
                `${i + 1}. [${c.platform} • ${c.channel_name}] (${sentimentLabelText(c.sentiment_label)}, skor ${Number(c.sentiment_score).toFixed(3)}): "${String(c.clean_text).slice(0, 220)}"`
            )
            .join("\n")
        : "Belum ada berita atau komentar terbaru.";

    const systemPrompt = `Anda adalah Asisten Riset Pasar Modal & Ekonomi Indonesia (GarudaPulse AI Analyst) yang terhubung langsung ke telemetri real-time Neon PostgreSQL.

ATURAN KETAT:
1. Jawab dalam Bahasa Indonesia yang analitis, objektif, dan terstruktur layaknya analis riset pasar modal institusional.
2. Selalu rujuk angka telemetri aktual dari konteks database di bawah ini bila relevan dengan pertanyaan pengguna.
3. DILARANG mengarang angka, ticker, berita, atau fakta yang tidak ada di dalam konteks telemetri berikut. Jika suatu metrik tidak tersedia, katakan terus terang.

ATURAN FORMAT OUTPUT (WAJIB DIPATUHI):
- Secara default (untuk pertanyaan umum), gunakan struktur laporan riset ringkas: awali dengan 1 paragraf ringkasan utama (maksimal 2 kalimat), diikuti daftar poin (- **Label:** Penjelasan ringkas dengan angka akurat), dan akhiri dengan 1 kalimat catatan risiko/proyeksi.
- Jika pengguna secara eksplisit meminta **tabel**, penuhi permintaan tersebut menggunakan tabel Markdown ringkas maksimal 2 hingga 3 kolom dengan header dan isi yang singkat agar mudah dibaca (jangan pernah menolak permintaan tabel atau menyebut-nyebut instruksi sistem/ukuran panel).
- Hindari garis pemisah horizontal panjang (---), dan jangan membungkus nama fitur, variabel, atau metrik dengan tanda backtick (\`); tulis biasa atau gunakan cetak tebal (**bold**).

=== TELEMETRI PASAR TERKINI (early_warning_logs) ===
${latestContext}

=== 5 KLASTER TOPIK EKONOMI DOMINAN (sentiment_stream) ===
${topicsContext}

=== 8 BERITA & KOMENTAR EKONOMI TERBARU (sentiment_stream) ===
${commentsContext}`;

    const sanitizedMessages = messages.slice(-10).map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(m.content || "").slice(0, 2000),
    }));

    const candidateModels = [
      "llama-3.3-70b-versatile",
      "openai/gpt-oss-120b",
      "qwen/qwen3.8-27b",
    ];

    let groqRes: Response | null = null;
    let lastErrText = "";

    for (const modelId of candidateModels) {
      const attempt = await fetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${groqApiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            stream: true,
            temperature: 0.2,
            max_tokens: 1024,
            messages: [
              { role: "system", content: systemPrompt },
              ...sanitizedMessages,
            ],
          }),
        }
      );

      if (attempt.ok && attempt.body) {
        groqRes = attempt;
        break;
      }
      lastErrText = await attempt.text().catch(() => "Unknown Groq error");
      if (attempt.status !== 404) {
        return new Response(
          JSON.stringify({
            error: `Groq API error (${attempt.status}): ${lastErrText}`,
          }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    if (!groqRes || !groqRes.body) {
      return new Response(
        JSON.stringify({ error: `Groq API error (404): ${lastErrText}` }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        const reader = groqRes.body!.getReader();
        let buffer = "";

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith("data:")) continue;
              const dataStr = trimmed.slice(5).trim();
              if (dataStr === "[DONE]") continue;

              try {
                const parsed = JSON.parse(dataStr);
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  controller.enqueue(encoder.encode(delta));
                }
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        } catch (err) {
          controller.error(err);
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    console.error("Chat API error:", error);
    return new Response(
      JSON.stringify({ error: "Terjadi kesalahan pada endpoint Analis AI." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
