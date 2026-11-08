/**
 * Cruva's per-video content analysis, normalised. Vendored from CSC-TTS-Automations
 * `lib/cruva/content.ts` (main 2ee6b48), trimmed to the REST row normaliser this engine uses
 * (the saved-MCP-file readers are not needed here).
 */

export interface Hook { hook: string; explanation: string; score: number }
export interface SellingPoint { selling_point: string; explanation: string; score: number }

export interface ContentAnalysis {
  video_id: string;
  transcript: string | null;
  content_overview: string | null;
  hooks: Hook[];
  top_selling_points: SellingPoint[];
  on_screen_text: string | null;
  tone: string | null;
  language: string | null;
  analysis_time: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Normalise one `/affiliate/videos/list` row. Unknown fields stay null, never zero. */
export function toContent(row: Record<string, unknown>): ContentAnalysis {
  return {
    video_id: String(row.video_id ?? ""),
    transcript: str(row.transcript),
    content_overview: str(row.content_overview),
    hooks: arr<Hook>(row.hooks).filter((h) => h && typeof h.hook === "string"),
    top_selling_points: arr<SellingPoint>(row.top_selling_points).filter((s) => s && typeof s.selling_point === "string"),
    on_screen_text: str(row.on_screen_text),
    tone: str(row.tone),
    language: str(row.language),
    analysis_time: str(row.analysis_time),
  };
}
