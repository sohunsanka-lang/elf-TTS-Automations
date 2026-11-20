import { describe, expect, test } from "bun:test";
import { analysisFromRow, analysisTags } from "../weekly-exec-report.ts";
import { analysisCalls, cardVideos, mergeAnalysis } from "../video-analysis.ts";
import { toDeckData } from "../deck.ts";
import { facts, rc, trending } from "./fixture.ts";
import type { VideoRef } from "../lib/media/buckets.ts";

const vid = (id: string, handle: string, extra: Partial<VideoRef> = {}): VideoRef => ({ id, handle, url: `https://www.tiktok.com/@${handle}/video/${id}`, gmv: 100, views: 1000, posted: "2026-11-13", product: "Body wash", hook: null, overview: null, points: [], ...extra });

// a row as Cruva's search_videos CSV gives it: hooks and selling points are JSON strings, BOM on the header
const CSV = `﻿video_id,handle,post_time,analysis_time,content_overview,hooks,top_selling_points,tone,product_integration_type,face_visible
7707469467764264223,glambyben,11/13/2026,11/18/2026,"A shelf of body care products with a voiceover.","[{""hook"": ""Your body deserves skincare too."", ""score"": 8}, {""hook"": ""Weaker hook"", ""score"": 3}]","[{""selling_point"": ""Upgrading is easy."", ""score"": 8}, {""selling_point"": ""Soft, smooth skin."", ""score"": 9}, {""selling_point"": ""Third"", ""score"": 1}]",casual,review,false
7700000000000000001,glambyben,11/13/2026,,,,,,,
`;

describe("Cruva's video analysis on the cards", () => {
  test("a search_videos row becomes hook, overview, top 2 points by score, tags", () => {
    const r = { video_id: "1", analysis_time: "11/18/2026", content_overview: "Overview.", hooks: '[{"hook":"Low","score":2},{"hook":"High","score":9}]', top_selling_points: [{ selling_point: "A", score: 1 }, { selling_point: "B", score: 9 }, { selling_point: "C", score: 5 }], tone: "casual", product_integration_type: "background_use", face_visible: true };
    expect(analysisFromRow(r)).toEqual({ hook: "High", overview: "Overview.", points: ["B", "C"], tags: ["casual", "background use", "face on camera"] });
  });

  test("an unanalysed row gives nothing, never an invented read", () => {
    expect(analysisFromRow({ video_id: "1", analysis_time: "", hooks: "[]" })).toBeNull();
    expect(analysisTags(null, null, null)).toEqual([]);
  });

  test("merge keeps only card videos Cruva analysed, and names the rest", () => {
    const f = facts();
    f.creatorCards = [
      { handle: "glambyben", gmv: 1000, videos: 2, earning: 1, best: vid("7707469467764264223", "glambyben") },
      { handle: "glambyben2", gmv: 900, videos: 1, earning: 1, best: vid("7700000000000000001", "glambyben2") },
      { handle: "nocsv", gmv: 800, videos: 1, earning: 0, best: vid("7700000000000000002", "nocsv") },
    ];
    const { rows, missing } = mergeAnalysis(f, (id) => (id === "7700000000000000002" ? null : CSV));
    expect(rows.map((r) => r.video_id)).toEqual(["7707469467764264223"]);
    expect(missing).toEqual(["glambyben2 7700000000000000001: not analysed by Cruva yet", "nocsv 7700000000000000002: no CSV saved"]);
    expect(analysisFromRow(rows[0]!)).toEqual({ hook: "Your body deserves skincare too.", overview: "A shelf of body care products with a voiceover.", points: ["Soft, smooth skin.", "Upgrading is easy."], tags: ["casual", "review", "faceless"] });
  });

  test("one call per card video, a day either side of its post day, CSV with the analysis columns", () => {
    const f = facts();
    f.creatorCards = [{ handle: "glambyben", gmv: 1000, videos: 2, earning: 1, best: vid("7707469467764264223", "glambyben") }];
    expect(cardVideos(f).map((v) => v.id)).toContain("7707469467764264223");
    const call = analysisCalls(f, "shop1").find((c) => c.includes("7707469467764264223"))!;
    expect(call).toContain("handle=glambyben date_from=2026-11-12 date_to=2026-11-15 as_csv=true");
    expect(call).toContain("analysis-7707469467764264223.csv");
  });

  test("creator cards carry the MCP analysis, falling back to the engine's own, and say so when there is none", () => {
    const f = facts();
    f.creatorCards = [
      { handle: "a", gmv: 1000, videos: 2, earning: 1, best: vid("1", "a", { hook: "Engine hook", points: ["Engine point"], tags: ["calm"] }) },
      { handle: "b", gmv: 900, videos: 1, earning: 1, best: vid("2", "b") },
      { handle: "c", gmv: 800, videos: 1, earning: 1, best: vid("3", "c") },
    ];
    const d = toDeckData({ config: rc, facts: f, trending, insights: null, analysisOf: (id) => (id === "2" ? { hook: "MCP hook", overview: "MCP overview." } : null) });
    const items = d.creatorCards!.items;
    expect(items[0]!.analysis).toEqual({ hook: "Engine hook", points: ["Engine point"], tags: ["calm"] });
    expect(items[1]!.analysis).toEqual({ hook: "MCP hook", overview: "MCP overview." });
    expect(items[2]!.analysis).toEqual({});
    expect(items.every((x) => !x.caption)).toBe(true);
  });
});
