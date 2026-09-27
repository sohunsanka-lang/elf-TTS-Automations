/**
 * Page: the one-page creative brief. Skin B, one fixed 1080x1920 canvas.
 *
 * Zones in order: header; the hook beside the product; three selling points
 * ranked by what sold; the filming setup; study the winners with the light,
 * frame, cut strip; what to avoid. Ported from the Etail Rocket renderer
 * (2026-09-25). Content caps are asserted before render so every brief fits the
 * canvas; check-render proves the sheet never overflows.
 *
 * Creator-facing: no ad figures, no vendor names, a citation under every claim.
 */
import type { Page } from "../kit/page.ts";
import { briefCanvasCss, esc, houseDocument } from "../kit/index.ts";

export interface BriefWinner {
  rank: number;
  handle: string;
  gmv: number;
  thumbnail?: string;
  watchUrl?: string;
}

export interface BriefData {
  brand: string;
  product: { name: string; shortName: string; image?: string };
  hook: { text: string; evidence: string };
  /** The thin-data caveat, empty when the base is solid. */
  caveat?: string;
  sellingPoints: Array<{ claim: string; evidence: string; source: "measured" | "market" }>;
  setup: { location: string; lighting: string; angle: string; cta: string };
  shots: string[];
  setupNote: string;
  archetype: string;
  winners: BriefWinner[];
  tips: { light: string; frame: string; cut: string };
  winnersNote: string;
  avoid: string[];
}

/** The content caps. A brief that breaks one does not fit the canvas. */
export const CAPS = {
  productShortName: { words: 4, chars: 32 },
  hook: { words: 10, chars: 56 },
  hookEvidence: { words: 18, chars: 110 },
  caveat: { words: 22, chars: 130 },
  sellingPoints: { min: 3, max: 3 },
  claim: { words: 8, chars: 48 },
  claimEvidence: { words: 15, chars: 92 },
  location: { words: 8, chars: 56 },
  lighting: { words: 10, chars: 64 },
  angle: { words: 8, chars: 56 },
  cta: { words: 10, chars: 64 },
  shots: { min: 3, max: 4 },
  shot: { words: 8, chars: 56 },
  setupNote: { words: 18, chars: 110 },
  archetype: { words: 12, chars: 80 },
  winners: { min: 1, max: 3 },
  tip: { words: 12, chars: 80 },
  winnersNote: { words: 22, chars: 130 },
  avoid: { min: 1, max: 3 },
  avoidLine: { words: 10, chars: 70 },
} as const;

const AD_WORDS = /\b(spend|spent|roi|roas|cpa|cpo|ad budget|ad cost)\b/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function assertCaps(d: BriefData): void {
  const out: string[] = [];
  const text = (path: string, v: string, cap: { words: number; chars: number }) => {
    if (words(v) > cap.words) out.push(`${path} is ${words(v)} words, max ${cap.words}`);
    else if (v.length > cap.chars) out.push(`${path} is ${v.length} characters, max ${cap.chars}`);
    if (AD_WORDS.test(v)) out.push(`${path} carries ad economics; this document goes to a creator`);
  };
  const list = (path: string, n: number, cap: { min: number; max: number }) => {
    if (n < cap.min || n > cap.max) out.push(`${path} has ${n} item(s), needs ${cap.min === cap.max ? `exactly ${cap.min}` : `${cap.min} to ${cap.max}`}`);
  };
  text("product.shortName", d.product.shortName, CAPS.productShortName);
  text("hook.text", d.hook.text, CAPS.hook);
  text("hook.evidence", d.hook.evidence, CAPS.hookEvidence);
  if (d.caveat) text("caveat", d.caveat, CAPS.caveat);
  list("sellingPoints", d.sellingPoints.length, CAPS.sellingPoints);
  d.sellingPoints.forEach((sp, i) => {
    text(`sellingPoints[${i}].claim`, sp.claim, CAPS.claim);
    text(`sellingPoints[${i}].evidence`, sp.evidence, CAPS.claimEvidence);
  });
  text("setup.location", d.setup.location, CAPS.location);
  text("setup.lighting", d.setup.lighting, CAPS.lighting);
  text("setup.angle", d.setup.angle, CAPS.angle);
  text("setup.cta", d.setup.cta, CAPS.cta);
  list("shots", d.shots.length, CAPS.shots);
  d.shots.forEach((s, i) => text(`shots[${i}]`, s, CAPS.shot));
  text("setupNote", d.setupNote, CAPS.setupNote);
  text("archetype", d.archetype, CAPS.archetype);
  list("winners", d.winners.length, CAPS.winners);
  text("tips.light", d.tips.light, CAPS.tip);
  text("tips.frame", d.tips.frame, CAPS.tip);
  text("tips.cut", d.tips.cut, CAPS.tip);
  text("winnersNote", d.winnersNote, CAPS.winnersNote);
  list("avoid", d.avoid.length, CAPS.avoid);
  d.avoid.forEach((s, i) => text(`avoid[${i}]`, s, CAPS.avoidLine));
  if (out.length) throw new Error(`creative-brief content caps:\n${out.join("\n")}`);
}

const money = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const cite = (t: string | undefined) => (t ? `<span class="cite">${esc(t)}</span>` : "");

function winnerCard(w: BriefWinner): string {
  const frame = w.thumbnail ? `<span class="wthumb"><img src="${esc(w.thumbnail)}" alt=""></span>` : `<span class="wthumb"><span class="nothumb">#${w.rank}</span></span>`;
  const handle = `@${esc(w.handle)}`;
  return `<div class="wc">${w.watchUrl ? `<a href="${esc(w.watchUrl)}">${frame}</a>` : frame}
<p class="wcap">&#9654; ${w.watchUrl ? `<a href="${esc(w.watchUrl)}">${handle}</a>` : handle} &middot; <b>${money(w.gmv)}</b></p></div>`;
}

const page: Page<BriefData> = {
  name: "creative-brief",
  description: "One-page 1080x1920 creator brief: the hook beside the product, three selling points, the filming setup, study the winners, what to avoid. Every claim cited.",
  skin: "B",
  shape: {
    brand: "string",
    product: { name: "string", shortName: "string", image: "string?" },
    hook: { text: "string", evidence: "string" },
    caveat: "string?",
    sellingPoints: [{ claim: "string", evidence: "string", source: "string" }],
    setup: { location: "string", lighting: "string", angle: "string", cta: "string" },
    shots: ["string"],
    setupNote: "string",
    archetype: "string",
    winners: [{ rank: "number", handle: "string", gmv: "number", thumbnail: "string?", watchUrl: "string?" }],
    tips: { light: "string", frame: "string", cut: "string" },
    winnersNote: "string",
    avoid: ["string"],
  },
  example: {
    brand: "Example Brand",
    product: { name: "Example Product Daily Greens Powder", shortName: "Example Product" },
    hook: { text: "Does your stomach burn after you eat?", evidence: "The top video by attributed GMV opens on exactly this question." },
    caveat: "Only 4 videos sit behind this brief. Read this first as a direction to test, not a formula.",
    sellingPoints: [
      { claim: "Balances stomach acid", evidence: "Said in 2 of 3 analysed videos", source: "measured" },
      { claim: "Supports gut flora", evidence: "The one benefit both top videos share", source: "measured" },
      { claim: "One ingredient, made in the USA", evidence: "Read off the label in the second video", source: "market" },
    ],
    setup: { location: "Kitchen or bathroom counter", lighting: "Bright and even, near a window", angle: "Handheld, chest height", cta: "Point to the link below" },
    shots: ["Open on the problem", "Show the bottle", "Say the payoff"],
    setupNote: "Direction, not a measurement: nothing in the inputs observed framing, lighting or cut rate.",
    archetype: "Everyday wellness creators who talk to camera.",
    winners: [
      { rank: 1, handle: "creatorone", gmv: 480 },
      { rank: 2, handle: "creatortwo", gmv: 60 },
    ],
    tips: { light: "Face a window", frame: "Fill the frame", cut: "Cut on the beat" },
    winnersNote: "Top 2 of 4 videos by lifetime attributed GMV. The analysis is spoken only; no market context was gathered.",
    avoid: ["Do not promise a cure"],
  },
  render(d, doc) {
    assertCaps(d);
    const photo = d.product.image
      ? `<div class="photo"><img alt="${esc(d.product.name)}" src="${esc(d.product.image)}"></div>`
      : `<div class="photo"><div class="none">no product image available</div></div>`;
    const mark = doc.brand.logoDataUri
      ? `<span class="logo-chip"><img src="${doc.brand.logoDataUri}" alt="${esc(doc.brand.name)}"></span>`
      : `<span class="logo-chip"><span class="brand-word">${esc(doc.brand.name)}</span></span>`;

    const body = `
<div class="canvas"><div class="sheet">

<div class="bhead" data-zone="header">${mark}<div class="eyebrow">The brief &middot; ${esc(d.product.shortName)}</div></div>

<div class="hookzone" data-zone="hook">
<div>
<div class="eyebrow">The hook &middot; first 2 seconds</div>
<h1>${esc(d.hook.text)}</h1>
${cite(d.hook.evidence)}
${cite(d.caveat)}
</div>
${photo}
</div>

<div class="zone" data-zone="points">
<h2>The selling points &middot; ranked by what sold</h2>
${d.sellingPoints
      .map((sp, i) => `<div class="sp"><p class="claim"><span class="n">${i + 1}.</span>${esc(sp.claim)}<span class="chip ${sp.source === "market" ? "chip-maintain" : "chip-good"}">${sp.source === "market" ? "market" : "measured"}</span></p>
${cite(sp.evidence)}</div>`)
      .join("")}
</div>

<div class="zone" data-zone="setup">
<h2>The filming setup</h2>
<div class="setup">
<div class="lbl">Location</div><div>${esc(d.setup.location)}</div>
<div class="lbl">Lighting</div><div>${esc(d.setup.lighting)}</div>
<div class="lbl">Angle</div><div>${esc(d.setup.angle)}</div>
<div class="lbl">Shots</div><div><ol>${d.shots.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>
<div class="lbl">CTA shot</div><div>${esc(d.setup.cta)}</div>
</div>
${cite(d.setupNote)}
</div>

<div class="zone" data-zone="winners">
<h2>Study the winners &middot; how to replicate</h2>
${cite(d.archetype)}
<div class="wgrid">${d.winners.slice(0, 3).map(winnerCard).join("")}</div>
<div class="tips">
<div class="tip"><div class="tl">&#9312; Light</div><p>${esc(d.tips.light)}</p></div>
<div class="tip"><div class="tl">&#9313; Frame</div><p>${esc(d.tips.frame)}</p></div>
<div class="tip"><div class="tl">&#9314; Cut</div><p>${esc(d.tips.cut)}</p></div>
</div>
${cite(d.winnersNote)}
</div>

<div class="zone avoidzone" data-zone="avoid">
<h2>What to avoid</h2>
<div class="avoid"><ul>${d.avoid.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
</div>

</div></div>`;

    return houseDocument({ title: `${d.brand} creative brief: ${d.product.name}`, body, skin: doc.skin, brand: doc.brand, ownBrandbar: true, extraCss: briefCanvasCss() });
  },
};

export default page;
