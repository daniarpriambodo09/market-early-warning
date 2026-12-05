import { neon } from "@neondatabase/serverless";
import { NextRequest, NextResponse } from "next/server";
import type { TimeRange } from "@/types/dashboard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is not configured" },
        { status: 500 }
      );
    }

    const rawRange = request.nextUrl.searchParams.get("range");
    const range: TimeRange =
      rawRange === "24h" || rawRange === "all" ? rawRange : "7d";

    const sql = neon(databaseUrl);

    const logsQuery =
      range === "all"
        ? sql`
            SELECT
              bucket_time, comment_volume, avg_sentiment_15m, avg_sentiment_1h,
              weighted_sentiment_1h, negative_ratio_1h, sentiment_momentum,
              ihsg_close, ihsg_volatility_1h, usdidr_close, usdidr_volatility_1h,
              warning_level, prob_normal, prob_waspada, prob_siaga,
              top_feature_driver, anomaly_score,
              ihsg_pred_low, ihsg_pred_mid, ihsg_pred_high,
              usdidr_pred_low, usdidr_pred_high, lead_lag_metrics
            FROM early_warning_logs
            ORDER BY bucket_time ASC
          `
        : range === "7d"
        ? sql`
            SELECT * FROM (
              SELECT
                bucket_time, comment_volume, avg_sentiment_15m, avg_sentiment_1h,
                weighted_sentiment_1h, negative_ratio_1h, sentiment_momentum,
                ihsg_close, ihsg_volatility_1h, usdidr_close, usdidr_volatility_1h,
                warning_level, prob_normal, prob_waspada, prob_siaga,
                top_feature_driver, anomaly_score,
                ihsg_pred_low, ihsg_pred_mid, ihsg_pred_high,
                usdidr_pred_low, usdidr_pred_high, lead_lag_metrics
              FROM early_warning_logs
              ORDER BY bucket_time DESC
              LIMIT 672
            ) sub
            ORDER BY bucket_time ASC
          `
        : sql`
            SELECT * FROM (
              SELECT
                bucket_time, comment_volume, avg_sentiment_15m, avg_sentiment_1h,
                weighted_sentiment_1h, negative_ratio_1h, sentiment_momentum,
                ihsg_close, ihsg_volatility_1h, usdidr_close, usdidr_volatility_1h,
                warning_level, prob_normal, prob_waspada, prob_siaga,
                top_feature_driver, anomaly_score,
                ihsg_pred_low, ihsg_pred_mid, ihsg_pred_high,
                usdidr_pred_low, usdidr_pred_high, lead_lag_metrics
              FROM early_warning_logs
              ORDER BY bucket_time DESC
              LIMIT 96
            ) sub
            ORDER BY bucket_time ASC
          `;

    const [
      logsRaw,
      incidentsRaw,
      vol4hRaw,
      topicsRaw,
      sourcesRaw,
      statsRaw,
      commentsRaw,
    ] = await Promise.all([
      logsQuery,
      sql`
        SELECT
          bucket_time,
          warning_level,
          prob_waspada,
          prob_siaga,
          negative_ratio_1h,
          ihsg_close,
          top_feature_driver
        FROM early_warning_logs
        WHERE warning_level >= 1
        ORDER BY bucket_time DESC
        LIMIT 12
      `,
      sql`
        SELECT COALESCE(SUM(comment_volume), 0)::int AS comment_volume_4h
        FROM (
          SELECT comment_volume
          FROM early_warning_logs
          ORDER BY bucket_time DESC
          LIMIT 16
        ) t
      `,
      sql`
        SELECT
          topic_cluster,
          COUNT(*)::int AS doc_count,
          COUNT(*) FILTER (WHERE sentiment_label = -1)::int AS negative_count,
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
          COALESCE(platform, 'YouTube') AS platform,
          COALESCE(channel_name, 'Tidak Diketahui') AS channel_name,
          COUNT(*)::int AS doc_count
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
        GROUP BY COALESCE(platform, 'YouTube'), COALESCE(channel_name, 'Tidak Diketahui')
        ORDER BY doc_count DESC
      `,
      sql`
        SELECT
          COUNT(*)::int AS total_comments,
          COUNT(*) FILTER (WHERE sentiment_label = 1)::int AS positive_count,
          COUNT(*) FILTER (WHERE sentiment_label = 0)::int AS neutral_count,
          COUNT(*) FILTER (WHERE sentiment_label = -1)::int AS negative_count,
          COALESCE(AVG(inference_latency_ms), 0)::float AS avg_latency_ms
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
      `,
      sql`
        SELECT
          comment_id,
          source_id,
          published_at,
          clean_text,
          like_count,
          sentiment_label,
          prob_neg,
          prob_neu,
          prob_pos,
          sentiment_score,
          inference_latency_ms,
          COALESCE(platform, 'YouTube') AS platform,
          channel_name,
          source_url,
          topic_cluster
        FROM sentiment_stream
        WHERE sentiment_label IS NOT NULL
          AND clean_text IS NOT NULL
        ORDER BY published_at DESC
        LIMIT 30
      `,
    ]);

    const summary = statsRaw[0] ?? {
      total_comments: 0,
      positive_count: 0,
      neutral_count: 0,
      negative_count: 0,
      avg_latency_ms: 0,
    };

    const topics = topicsRaw.map((t) => ({
      topic_cluster: String(t.topic_cluster),
      keywords: String(t.topic_cluster)
        .split("·")
        .map((k) => k.trim())
        .filter(Boolean),
      doc_count: Number(t.doc_count),
      negative_count: Number(t.negative_count),
      negative_ratio: Number(t.negative_ratio),
    }));

    const firstValidIhsg =
      logsRaw.find(
        (r) =>
          r.ihsg_close != null &&
          Number.isFinite(Number(r.ihsg_close)) &&
          Number(r.ihsg_close) > 0
      )?.ihsg_close ?? 0;

    const firstValidUsdidr =
      logsRaw.find(
        (r) =>
          r.usdidr_close != null &&
          Number.isFinite(Number(r.usdidr_close)) &&
          Number(r.usdidr_close) > 0
      )?.usdidr_close ?? 0;

    let lastValidIhsg = Number(firstValidIhsg);
    let lastValidUsdidr = Number(firstValidUsdidr);

    const sanitizedLogs = logsRaw.map((row) => {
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
        ihsg_close: lastValidIhsg,
        usdidr_close: lastValidUsdidr,
      };
    });

    const latestBase =
      sanitizedLogs.length > 0 ? sanitizedLogs[sanitizedLogs.length - 1] : null;
    const latest = latestBase
      ? {
          ...latestBase,
          comment_volume_4h: vol4hRaw[0]?.comment_volume_4h ?? 0,
        }
      : null;

    return NextResponse.json({
      range,
      logs: sanitizedLogs,
      latest,
      incidents: incidentsRaw,
      topics,
      sources: sourcesRaw,
      summary,
      comments: commentsRaw,
      fetched_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Dashboard API error:", error);
    return NextResponse.json(
      { error: "Failed to fetch dashboard telemetry from Neon PostgreSQL" },
      { status: 500 }
    );
  }
}
