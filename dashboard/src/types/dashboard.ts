export type TimeRange = "24h" | "7d" | "all";

export interface EarlyWarningLog {
  bucket_time: string;
  comment_volume: number;
  avg_sentiment_15m: number;
  avg_sentiment_1h: number;
  weighted_sentiment_1h: number;
  negative_ratio_1h: number;
  sentiment_momentum: number;
  ihsg_close: number;
  ihsg_volatility_1h: number;
  usdidr_close: number;
  usdidr_volatility_1h: number;
  warning_level: 0 | 1 | 2;
  prob_normal: number;
  prob_waspada: number;
  prob_siaga: number;
  top_feature_driver: string;
  anomaly_score?: number | null;
  ihsg_pred_low?: number | null;
  ihsg_pred_mid?: number | null;
  ihsg_pred_high?: number | null;
  usdidr_pred_low?: number | null;
  usdidr_pred_high?: number | null;
  lead_lag_metrics?: LeadLagMetrics | null;
}

export interface LeadLagPoint {
  lag: string;
  label: string;
  correlation: number;
}

export interface LeadLagMetrics {
  granger_f_stat: number;
  granger_p_value: number;
  is_significant: boolean;
  sample_size: number;
  lags: LeadLagPoint[];
}

export interface IncidentLog {
  bucket_time: string;
  warning_level: 1 | 2;
  prob_waspada: number;
  prob_siaga: number;
  negative_ratio_1h: number;
  ihsg_close: number;
  top_feature_driver: string;
}

export interface TopicCluster {
  topic_cluster: string;
  keywords: string[];
  doc_count: number;
  negative_count: number;
  negative_ratio: number;
}

export interface SourceDistribution {
  platform: string;
  channel_name: string;
  doc_count: number;
}

export interface SentimentSummary {
  total_comments: number;
  positive_count: number;
  neutral_count: number;
  negative_count: number;
  avg_latency_ms: number;
}

export interface SentimentComment {
  comment_id: string;
  source_id: string;
  published_at: string;
  clean_text: string;
  like_count: number;
  sentiment_label: -1 | 0 | 1;
  prob_neg: number;
  prob_neu: number;
  prob_pos: number;
  sentiment_score: number;
  inference_latency_ms: number;
  platform: string;
  channel_name: string | null;
  source_url: string | null;
  topic_cluster: string | null;
}

export interface DashboardPayload {
  range: TimeRange;
  logs: EarlyWarningLog[];
  latest: (EarlyWarningLog & { comment_volume_4h?: number }) | null;
  incidents: IncidentLog[];
  topics: TopicCluster[];
  sources: SourceDistribution[];
  summary: SentimentSummary;
  comments: SentimentComment[];
  fetched_at: string;
}
