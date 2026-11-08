import { describe, expect, test } from "bun:test";
import { buildRollup, isoWeek, join, qText, rollupCsv, summaryMd, videosCsv } from "../lib/rollup.ts";
import type { AnalysisRow, VideoRow } from "../lib/types.ts";

const v = (id: string, posted: string, views: number, gmv: number): VideoRow => ({ video_id: id, handle: `h${id}`, url: `https://t/${id}`, caption: "", posted_on: posted, product_name: null, views, gmv, units: 1, metrics_at: "", updated_at: "" });
const a = (id: string, theme: string | null, source: AnalysisRow["source"] = "gemini"): AnalysisRow => ({ video_id: id, model: "m", prompt_version: "p", transcript: null, on_screen_text: null, language: "en", hook: `hook ${id}`, selling_points: null, content_angle: "ca", theme, content_type: null, tone: null, brief_month: null, brief_angle: null, brief_match: null, confidence: null, evidence: null, source, cost_usd: 0.001, raw: null });

describe("rollup", () => {
  test("ISO weeks", () => {
    expect(isoWeek("2026-10-01")).toBe("2026-W40");
    expect(isoWeek("2026-10-05")).toBe("2026-W41");
    expect(isoWeek("2026-10-11")).toBe("2026-W41");
    expect(isoWeek("2026-12-31")).toBe("2026-W53");
    expect(isoWeek("2027-01-03")).toBe("2026-W53");
    expect(isoWeek("2027-01-04")).toBe("2027-W01");
  });

  const joined = join(
    [v("1", "2026-10-02", 100, 10), v("2", "2026-10-06", 300, 30), v("3", "2026-10-07", 50, 5), v("4", "2026-10-07", 9, 1), v("5", "2026-10-08", 1, 1)],
    [a("1", "routine"), a("2", "routine"), a("3", "problem_solution", "cruva"), a("4", null, "caption")],
  );

  test("counts, views and GMV per theme and week; unthemed and unanalysed videos are excluded", () => {
    expect(buildRollup(joined)).toEqual([
      { theme: "problem_solution", week: "2026-W41", videos: 1, views: 50, views_videos: 1, gmv: 5, gmv_videos: 1, gmv_per_video: 5 },
      { theme: "routine", week: "2026-W40", videos: 1, views: 100, views_videos: 1, gmv: 10, gmv_videos: 1, gmv_per_video: 10 },
      { theme: "routine", week: "2026-W41", videos: 1, views: 300, views_videos: 1, gmv: 30, gmv_videos: 1, gmv_per_video: 30 },
    ]);
  });

  test("a metric Cruva did not return is not a zero: it adds nothing and does not dilute the average", () => {
    const rows = buildRollup(
      join(
        [v("1", "2026-10-06", 100, 40), { ...v("2", "2026-10-06", 0, 0), views: null, gmv: null, units: null }, { ...v("3", "2026-10-07", 0, 0), gmv: null }],
        [a("1", "problem_solution"), a("2", "problem_solution"), a("3", "off_topic")],
      ),
    );
    expect(rows).toEqual([
      { theme: "off_topic", week: "2026-W41", videos: 1, views: 0, views_videos: 1, gmv: null, gmv_videos: 0, gmv_per_video: null },
      { theme: "problem_solution", week: "2026-W41", videos: 2, views: 100, views_videos: 1, gmv: 40, gmv_videos: 1, gmv_per_video: 40 },
    ]);
    expect(rollupCsv(rows)).toContain("off_topic,2026-W41,1,0,,\n");
    const md = summaryMd({ date: "2026-10-06", joined: [], rollup: rows, weekCostUsd: 0, runCostUsd: 0, counts: { scanned: 0, selected: 0, done: 0, restricted: 0, failed: 0, pending: 0 } });
    expect(md).toContain("n/a (not returned)");
  });

  test("a group where Cruva returned no views and no GMV for any video shows n/a in every cell, never 0", () => {
    const blank = { views: null, gmv: null, units: null };
    const joinedBlank = join([{ ...v("1", "2026-10-06", 0, 0), ...blank }, { ...v("2", "2026-10-07", 0, 0), ...blank }], [a("1", "review_testimonial"), a("2", "review_testimonial")]);
    const rows = buildRollup(joinedBlank);
    expect(rows).toEqual([{ theme: "review_testimonial", week: "2026-W41", videos: 2, views: null, views_videos: 0, gmv: null, gmv_videos: 0, gmv_per_video: null }]);
    expect(rollupCsv(rows)).toContain("review_testimonial,2026-W41,2,,,\n");
    const md = summaryMd({ date: "2026-10-06", joined: joinedBlank, rollup: rows, weekCostUsd: 0, runCostUsd: 0, counts: { scanned: 2, selected: 2, done: 2, restricted: 0, failed: 0, pending: 0 } });
    expect(md).toContain("| review_testimonial | 2026-W41 | 2 | n/a (not returned) | n/a (not returned) | n/a (not returned) |");
    expect(md).toContain("views n/a, GMV n/a");
    expect(videosCsv(joinedBlank).trim().split("\n")[1]).toMatch(/,,,$/);
  });

  test("a real zero is shown as zero", () => {
    const rows = buildRollup(join([v("1", "2026-10-06", 0, 0)], [a("1", "problem_solution")]));
    expect(rows[0]).toMatchObject({ views: 0, gmv: 0, gmv_per_video: 0 });
    expect(rollupCsv(rows)).toContain("problem_solution,2026-W41,1,0,0.00,0.00\n");
  });

  test("creator-written text that starts like a spreadsheet formula is exported as text; numbers stay numbers", () => {
    expect(qText("=1+1")).toBe("'=1+1");
    expect(qText("+44 123")).toBe("'+44 123");
    expect(qText("-2 sizes down")).toBe("'-2 sizes down");
    expect(qText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(qText("\tcmd")).toBe("'\tcmd");
    expect(qText("plain hook")).toBe("plain hook");
    expect(qText('says "hi", then =1')).toBe('"says ""hi"", then =1"');
    const evil = join([{ ...v("9", "2026-10-06", -5, -2), handle: "=HYPERLINK(1)" }], [{ ...a("9", "problem_solution"), hook: "=1+1", content_angle: "@x", tone: "-a" }]);
    const line = videosCsv(evil).trim().split("\n")[1]!;
    expect(line).toBe("2026-10-06,'=HYPERLINK(1),https://t/9,problem_solution,'=1+1,'@x,,'-a,en,gemini,,,,-5,-2,1");
  });

  test("csv shapes: every analysed video, one row per theme-week", () => {
    expect(videosCsv(joined).split("\n")[0]).toBe("posted_on,creator,link,theme,hook,content_angle,content_type,tone,language,source,brief_angle,brief_match,confidence,views,gmv,units");
    expect(videosCsv(joined).trim().split("\n")).toHaveLength(5);
    expect(rollupCsv(buildRollup(joined)).trim().split("\n")).toHaveLength(4);
  });

  test("summary names the source split, the theme table and top videos with their hook", () => {
    const md = summaryMd({ date: "2026-10-06", joined, rollup: buildRollup(joined), weekCostUsd: 1.25, runCostUsd: 0.1, counts: { scanned: 5, selected: 4, done: 4, restricted: 0, failed: 0, pending: 0 } });
    expect(md).toContain("# Angle analyzer, 2026-10-06");
    expect(md).toContain("4 of 5 tracked videos analysed.");
    expect(md).toContain("Cruva 1, Gemini 2, caption only 1");
    expect(md).toContain("| routine | 2026-W41 | 1 | 300 | $30 | $30.00 |");
    expect(md).toContain('"hook 2" https://t/2');
    expect(md).not.toMatch(/brief|strong|partial/i);
  });
});
