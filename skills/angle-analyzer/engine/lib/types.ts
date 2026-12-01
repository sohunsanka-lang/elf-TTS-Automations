/** Shared shapes for /angle-analyzer. */

/** One angle of a month's creative brief, in the brief's own words. */
export interface BriefAngle {
  key: string;
  name: string;
  product: string;
  angle: string;
  concept: string;
  hookIdeas: string[];
  whatToShow: string;
  cta: string;
  hashtags?: string[];
  visualHook?: string;
}

/** clients/<client>/configs/briefs/<YYYY-MM>.json. Optional: without it a month gets themes only. */
export interface Brief {
  month: string;
  title: string;
  source: string;
  overview: string;
  angles: BriefAngle[];
}

export type BriefMatch = "strong" | "partial" | "none";

export type Status = "pending" | "done" | "restricted" | "failed";
export type Source = "cruva" | "gemini" | "caption";
export type Mode = "video" | "text";

/** What the model returns for one video. Component fields are absent on the text-only paths. */
export interface ModelAnswer {
  transcript?: string | null;
  on_screen_text?: string | null;
  language?: string | null;
  hook?: string | null;
  selling_points?: string[] | null;
  content_angle?: string | null;
  theme?: string | null;
  content_type?: string | null;
  tone?: string | null;
  brief_angle?: string | null;
  brief_match?: BriefMatch | null;
  confidence?: number | null;
  evidence?: string | null;
}

export type Components = Pick<ModelAnswer, "transcript" | "on_screen_text" | "language" | "hook" | "selling_points" | "content_angle" | "content_type" | "tone">;

export interface VideoRow {
  video_id: string;
  handle: string;
  url: string;
  caption: string;
  posted_on: string;
  product_name: string | null;
  views: number | null;
  gmv: number | null;
  units: number | null;
  metrics_at: string;
  updated_at: string;
}

/** The stored components of an earlier analysis: enough to classify again without the video. */
export type StoredText = Pick<AnalysisRow, "video_id" | "source" | "transcript" | "on_screen_text" | "language" | "hook" | "selling_points" | "content_angle" | "content_type" | "tone">;

export interface AnalysisRow {
  video_id: string;
  model: string;
  prompt_version: string;
  transcript: string | null;
  on_screen_text: string | null;
  language: string | null;
  hook: string | null;
  selling_points: string[] | null;
  content_angle: string | null;
  theme: string | null;
  content_type: string | null;
  tone: string | null;
  /** Brief mode only (null when the video's month has no brief). */
  brief_month: string | null;
  brief_angle: string | null;
  brief_match: BriefMatch | null;
  confidence: number | null;
  evidence: string | null;
  source: Source;
  cost_usd: number;
  raw: unknown;
}

export interface AnalyzerConfig {
  _comment?: string;
  brand: string;
  /** One sentence naming the brand and its products; opens every prompt. */
  brand_line: string;
  /** Fixed vocabulary for the groupable theme column: key -> description shown to the model. */
  themes: Record<string, string>;
  /** Cruva internal shop id; the client repo's scripts/check-shops.ts gates it against clients/account-map.json. */
  cruva_shop_id: string;
  startDate: string;
  /** Names of the env vars holding this client's database URL and secret key. The engine reads no other Supabase name. */
  supabase: { url_env: string; key_env: string };
  models: {
    /** The model every video gets. Lowest tier on purpose. */
    primary: string;
    mediaResolution: "MEDIA_RESOLUTION_LOW" | "MEDIA_RESOLUTION_MEDIUM" | "MEDIA_RESOLUTION_HIGH";
    /** Brief mode only, optional: a larger model that re-judges flagged verdicts. Absent = one call per video. */
    confirm?: string;
    confirmThinking?: string;
  };
  /** When the confirm model re-judges (brief verdicts only). Required when models.confirm is set. */
  confirmWhen?: { anyAngle: boolean; confidenceBelow: number; onMatch: BriefMatch[]; onError: boolean };
  /** A verdict judged from the caption alone is capped at this confidence. */
  captionConfidenceCap: number;
  concurrency: number;
  maxNewPerRun: number;
  /**
   * Wall-clock budget for one run, in minutes. Optional: default 25 (`DEFAULT_MAX_RUN_MINUTES` in run.ts).
   * No new video starts after 80% of it. At most 25: a cloud routine kills the command 30 minutes after
   * it goes to the background.
   */
  maxRunMinutes?: number;
  maxAttempts: number;
  spend: { maxUsdPerWeek: number; pricesPerMTok: Record<string, { in: number; out: number }> };
  cruvaFirst: boolean;
  /** Ceiling on Cruva requests per second for the whole run. */
  cruvaMaxRequestsPerSecond: number;
  /** Largest mp4 to download, in MiB. Gemini's inline request limit is 20 MB after base64, so 14 is the ceiling. */
  maxVideoMiB: number;
}
