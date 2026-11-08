/**
 * The page registry. One entry per skill that renders a client-facing document.
 * Add a page here and it gets a CLI name, a gallery entry, a shape check and a
 * render gate for free.
 */
import type { Page } from "../kit/page.ts";
import gmvMaxWeeklyAudit from "./gmv-max-weekly-audit.ts";
import creativeBrief from "./creative-brief.ts";
import affiliateHealthScore from "./affiliate-health-score.ts";
import programDiagnostic from "./program-diagnostic.ts";
import competitorGapAnalysis from "./competitor-gap-analysis.ts";
import weeklyClientReport from "./weekly-client-report.ts";
import darkHorseOutreach from "./dark-horse-outreach.ts";
import forecast from "./forecast.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const PAGES: Page<any>[] = [gmvMaxWeeklyAudit, affiliateHealthScore, competitorGapAnalysis, programDiagnostic, weeklyClientReport, darkHorseOutreach, forecast, creativeBrief];

export function pageByName(name: string): Page<unknown> {
  const p = PAGES.find((x) => x.name === name);
  if (!p) throw new Error(`No page named "${name}". Pages: ${PAGES.map((x) => x.name).join(", ")}`);
  return p;
}
