/**
 * Types + Gemini responseSchema for the per-video visual analyzer.
 *
 * The TS types and the JSON Schema are written by hand and must stay in sync.
 * `topVideoAnalysisSchema` is passed to Gemini as
 * `generationConfig.responseSchema` so the model returns strict JSON.
 *
 * Gemini's structured-output flavor is a subset of OpenAPI 3.0 / JSON Schema:
 *   https://ai.google.dev/gemini-api/docs/structured-output
 *
 * Genericized from the AI-CMO Winning-DNA source of truth.
 */

// --------------------------------------------------------------------------- //
// TS types
// --------------------------------------------------------------------------- //

export type EmotionalDriver =
  | "curiosity"
  | "aspiration"
  | "insecurity-solve"
  | "humor"
  | "relatability"
  | "shock";

export type LightingSetup =
  | "natural"
  | "ring"
  | "softbox"
  | "overhead"
  | "mixed"
  | "harsh";

export type LightingDirection = "front" | "45" | "side" | "back" | "top";
export type ColorTemp = "warm" | "neutral" | "cool";
export type Contrast = "low" | "medium" | "high";

export type ContentStructure =
  | "POV"
  | "talking-head"
  | "demo"
  | "voiceover-bRoll"
  | "duet"
  | "trend-format";

export type AudioType = "trending-audio" | "original-VO" | "mixed";
export type CtaPlacement = "early" | "mid" | "late" | "none";
export type EvidenceShown = "demo" | "before/after" | "tag-overlay" | "voiceover-only";
export type OverlayPosition = "top" | "middle" | "bottom";

export interface VisualHook {
  visual_technique: string;
  emotional_driver: EmotionalDriver;
  hook_score: number;
  hook_score_rationale: string;
}

export interface SellingPoint {
  claim: string;
  evidence_shown: EvidenceShown;
  timestamp_range: string;
}

export interface Lighting {
  setup: LightingSetup;
  key_direction: LightingDirection;
  color_temp: ColorTemp;
  exposure_notes: string;
  contrast: Contrast;
  replicability_notes: string;
}

export interface ContentFormat {
  structure: ContentStructure;
  pacing_cuts_per_sec: number;
  text_overlay_style: string;
  audio_type: AudioType;
  cta_placement: CtaPlacement;
  approx_duration_sec: number;
}

export interface SceneStep {
  start_sec: number;
  end_sec: number;
  description: string;
}

export interface RiskFlag {
  type: string;
  detail: string;
}

export interface TextOverlay {
  start_sec: number;
  end_sec: number;
  text: string;
  position: OverlayPosition;
}

export interface VideoAnalysis {
  visual_hook: VisualHook;
  selling_points: SellingPoint[];
  lighting: Lighting;
  content_format: ContentFormat;
  scene_timeline: SceneStep[];
  text_overlays: TextOverlay[];
  replicable_formula: string[];
  risk_flags: RiskFlag[];
}

// --------------------------------------------------------------------------- //
// Gemini JSON Schema
// --------------------------------------------------------------------------- //

const EMOTIONAL_DRIVERS: EmotionalDriver[] = [
  "curiosity", "aspiration", "insecurity-solve", "humor", "relatability", "shock",
];
const LIGHTING_SETUPS: LightingSetup[] = [
  "natural", "ring", "softbox", "overhead", "mixed", "harsh",
];
const LIGHTING_DIRECTIONS: LightingDirection[] = ["front", "45", "side", "back", "top"];
const COLOR_TEMPS: ColorTemp[] = ["warm", "neutral", "cool"];
const CONTRASTS: Contrast[] = ["low", "medium", "high"];
const STRUCTURES: ContentStructure[] = [
  "POV", "talking-head", "demo", "voiceover-bRoll", "duet", "trend-format",
];
const AUDIO_TYPES: AudioType[] = ["trending-audio", "original-VO", "mixed"];
const CTA_PLACEMENTS: CtaPlacement[] = ["early", "mid", "late", "none"];
const EVIDENCES: EvidenceShown[] = ["demo", "before/after", "tag-overlay", "voiceover-only"];
const OVERLAY_POSITIONS: OverlayPosition[] = ["top", "middle", "bottom"];

export const topVideoAnalysisSchema = {
  type: "OBJECT",
  required: [
    "visual_hook", "selling_points", "lighting", "content_format",
    "scene_timeline", "text_overlays", "replicable_formula", "risk_flags",
  ],
  propertyOrdering: [
    "visual_hook", "selling_points", "lighting", "content_format",
    "scene_timeline", "text_overlays", "replicable_formula", "risk_flags",
  ],
  properties: {
    visual_hook: {
      type: "OBJECT",
      required: ["visual_technique", "emotional_driver", "hook_score", "hook_score_rationale"],
      propertyOrdering: ["visual_technique", "emotional_driver", "hook_score", "hook_score_rationale"],
      properties: {
        visual_technique: { type: "STRING" },
        emotional_driver: { type: "STRING", enum: EMOTIONAL_DRIVERS },
        hook_score: { type: "INTEGER" },
        hook_score_rationale: { type: "STRING" },
      },
    },
    selling_points: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["claim", "evidence_shown", "timestamp_range"],
        propertyOrdering: ["claim", "evidence_shown", "timestamp_range"],
        properties: {
          claim: { type: "STRING" },
          evidence_shown: { type: "STRING", enum: EVIDENCES },
          timestamp_range: { type: "STRING" },
        },
      },
    },
    lighting: {
      type: "OBJECT",
      required: ["setup", "key_direction", "color_temp", "exposure_notes", "contrast", "replicability_notes"],
      propertyOrdering: ["setup", "key_direction", "color_temp", "exposure_notes", "contrast", "replicability_notes"],
      properties: {
        setup: { type: "STRING", enum: LIGHTING_SETUPS },
        key_direction: { type: "STRING", enum: LIGHTING_DIRECTIONS },
        color_temp: { type: "STRING", enum: COLOR_TEMPS },
        exposure_notes: { type: "STRING" },
        contrast: { type: "STRING", enum: CONTRASTS },
        replicability_notes: { type: "STRING" },
      },
    },
    content_format: {
      type: "OBJECT",
      required: ["structure", "pacing_cuts_per_sec", "text_overlay_style", "audio_type", "cta_placement", "approx_duration_sec"],
      propertyOrdering: ["structure", "pacing_cuts_per_sec", "text_overlay_style", "audio_type", "cta_placement", "approx_duration_sec"],
      properties: {
        structure: { type: "STRING", enum: STRUCTURES },
        pacing_cuts_per_sec: { type: "NUMBER" },
        text_overlay_style: { type: "STRING" },
        audio_type: { type: "STRING", enum: AUDIO_TYPES },
        cta_placement: { type: "STRING", enum: CTA_PLACEMENTS },
        approx_duration_sec: { type: "NUMBER" },
      },
    },
    scene_timeline: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["start_sec", "end_sec", "description"],
        propertyOrdering: ["start_sec", "end_sec", "description"],
        properties: {
          start_sec: { type: "NUMBER" },
          end_sec: { type: "NUMBER" },
          description: { type: "STRING" },
        },
      },
    },
    text_overlays: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["start_sec", "end_sec", "text", "position"],
        propertyOrdering: ["start_sec", "end_sec", "text", "position"],
        properties: {
          start_sec: { type: "NUMBER" },
          end_sec: { type: "NUMBER" },
          text: { type: "STRING" },
          position: { type: "STRING", enum: OVERLAY_POSITIONS },
        },
      },
    },
    replicable_formula: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    risk_flags: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["type", "detail"],
        propertyOrdering: ["type", "detail"],
        properties: {
          type: { type: "STRING" },
          detail: { type: "STRING" },
        },
      },
    },
  },
} as const;

// --------------------------------------------------------------------------- //
// Runtime validator
// --------------------------------------------------------------------------- //

function isString(v: unknown): v is string { return typeof v === "string"; }
function isNumber(v: unknown): v is number { return typeof v === "number" && Number.isFinite(v); }
function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function isEnum<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return isString(v) && (allowed as readonly string[]).includes(v);
}

export class AnalysisValidationError extends Error {
  constructor(message: string) {
    super(`AnalysisValidationError: ${message}`);
  }
}

export function parseAnalysis(raw: unknown): VideoAnalysis {
  if (!isObject(raw)) throw new AnalysisValidationError("response is not an object");

  const vh = raw["visual_hook"];
  if (!isObject(vh)) throw new AnalysisValidationError("visual_hook missing");
  if (!isString(vh["visual_technique"]))
    throw new AnalysisValidationError("visual_hook.visual_technique missing");
  if (!isEnum<EmotionalDriver>(vh["emotional_driver"], EMOTIONAL_DRIVERS))
    throw new AnalysisValidationError("visual_hook.emotional_driver invalid");
  if (!isNumber(vh["hook_score"]))
    throw new AnalysisValidationError("visual_hook.hook_score missing");
  if (!isString(vh["hook_score_rationale"]))
    throw new AnalysisValidationError("visual_hook.hook_score_rationale missing");

  const sp = raw["selling_points"];
  if (!Array.isArray(sp)) throw new AnalysisValidationError("selling_points missing");
  const selling_points: SellingPoint[] = sp.map((p, i) => {
    if (!isObject(p)) throw new AnalysisValidationError(`selling_points[${i}] not object`);
    if (!isString(p["claim"])) throw new AnalysisValidationError(`selling_points[${i}].claim missing`);
    if (!isEnum<EvidenceShown>(p["evidence_shown"], EVIDENCES))
      throw new AnalysisValidationError(`selling_points[${i}].evidence_shown invalid`);
    if (!isString(p["timestamp_range"]))
      throw new AnalysisValidationError(`selling_points[${i}].timestamp_range missing`);
    return { claim: p["claim"], evidence_shown: p["evidence_shown"], timestamp_range: p["timestamp_range"] };
  });

  const l = raw["lighting"];
  if (!isObject(l)) throw new AnalysisValidationError("lighting missing");
  if (!isEnum<LightingSetup>(l["setup"], LIGHTING_SETUPS))
    throw new AnalysisValidationError("lighting.setup invalid");
  if (!isEnum<LightingDirection>(l["key_direction"], LIGHTING_DIRECTIONS))
    throw new AnalysisValidationError("lighting.key_direction invalid");
  if (!isEnum<ColorTemp>(l["color_temp"], COLOR_TEMPS))
    throw new AnalysisValidationError("lighting.color_temp invalid");
  if (!isString(l["exposure_notes"]))
    throw new AnalysisValidationError("lighting.exposure_notes missing");
  if (!isEnum<Contrast>(l["contrast"], CONTRASTS))
    throw new AnalysisValidationError("lighting.contrast invalid");
  if (!isString(l["replicability_notes"]))
    throw new AnalysisValidationError("lighting.replicability_notes missing");

  const cf = raw["content_format"];
  if (!isObject(cf)) throw new AnalysisValidationError("content_format missing");
  if (!isEnum<ContentStructure>(cf["structure"], STRUCTURES))
    throw new AnalysisValidationError("content_format.structure invalid");
  if (!isNumber(cf["pacing_cuts_per_sec"]))
    throw new AnalysisValidationError("content_format.pacing_cuts_per_sec missing");
  if (!isString(cf["text_overlay_style"]))
    throw new AnalysisValidationError("content_format.text_overlay_style missing");
  if (!isEnum<AudioType>(cf["audio_type"], AUDIO_TYPES))
    throw new AnalysisValidationError("content_format.audio_type invalid");
  if (!isEnum<CtaPlacement>(cf["cta_placement"], CTA_PLACEMENTS))
    throw new AnalysisValidationError("content_format.cta_placement invalid");
  if (!isNumber(cf["approx_duration_sec"]))
    throw new AnalysisValidationError("content_format.approx_duration_sec missing");

  const st = raw["scene_timeline"];
  if (!Array.isArray(st)) throw new AnalysisValidationError("scene_timeline missing");
  const scene_timeline: SceneStep[] = st.map((s, i) => {
    if (!isObject(s)) throw new AnalysisValidationError(`scene_timeline[${i}] not object`);
    if (!isNumber(s["start_sec"])) throw new AnalysisValidationError(`scene_timeline[${i}].start_sec missing`);
    if (!isNumber(s["end_sec"])) throw new AnalysisValidationError(`scene_timeline[${i}].end_sec missing`);
    if (!isString(s["description"])) throw new AnalysisValidationError(`scene_timeline[${i}].description missing`);
    return { start_sec: s["start_sec"], end_sec: s["end_sec"], description: s["description"] };
  });

  const to = raw["text_overlays"];
  if (!Array.isArray(to)) throw new AnalysisValidationError("text_overlays missing (use [] if none)");
  const text_overlays: TextOverlay[] = to.map((o, i) => {
    if (!isObject(o)) throw new AnalysisValidationError(`text_overlays[${i}] not object`);
    if (!isNumber(o["start_sec"])) throw new AnalysisValidationError(`text_overlays[${i}].start_sec missing`);
    if (!isNumber(o["end_sec"])) throw new AnalysisValidationError(`text_overlays[${i}].end_sec missing`);
    if (!isString(o["text"])) throw new AnalysisValidationError(`text_overlays[${i}].text missing`);
    if (!isEnum<OverlayPosition>(o["position"], OVERLAY_POSITIONS))
      throw new AnalysisValidationError(`text_overlays[${i}].position invalid`);
    return { start_sec: o["start_sec"], end_sec: o["end_sec"], text: o["text"], position: o["position"] };
  });

  const rf = raw["replicable_formula"];
  if (!Array.isArray(rf)) throw new AnalysisValidationError("replicable_formula missing");
  const replicable_formula: string[] = rf.map((f, i) => {
    if (!isString(f)) throw new AnalysisValidationError(`replicable_formula[${i}] not string`);
    return f;
  });

  const ra = raw["risk_flags"];
  if (!Array.isArray(ra)) throw new AnalysisValidationError("risk_flags missing (use [] for none)");
  const risk_flags: RiskFlag[] = ra.map((r, i) => {
    if (!isObject(r)) throw new AnalysisValidationError(`risk_flags[${i}] not object`);
    if (!isString(r["type"])) throw new AnalysisValidationError(`risk_flags[${i}].type missing`);
    if (!isString(r["detail"])) throw new AnalysisValidationError(`risk_flags[${i}].detail missing`);
    return { type: r["type"], detail: r["detail"] };
  });

  return {
    visual_hook: {
      visual_technique: vh["visual_technique"],
      emotional_driver: vh["emotional_driver"],
      hook_score: vh["hook_score"],
      hook_score_rationale: vh["hook_score_rationale"],
    },
    selling_points,
    lighting: {
      setup: l["setup"],
      key_direction: l["key_direction"],
      color_temp: l["color_temp"],
      exposure_notes: l["exposure_notes"],
      contrast: l["contrast"],
      replicability_notes: l["replicability_notes"],
    },
    content_format: {
      structure: cf["structure"],
      pacing_cuts_per_sec: cf["pacing_cuts_per_sec"],
      text_overlay_style: cf["text_overlay_style"],
      audio_type: cf["audio_type"],
      cta_placement: cf["cta_placement"],
      approx_duration_sec: cf["approx_duration_sec"],
    },
    scene_timeline,
    text_overlays,
    replicable_formula,
    risk_flags,
  };
}
