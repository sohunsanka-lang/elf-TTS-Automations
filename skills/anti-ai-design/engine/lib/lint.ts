/**
 * The mechanical half of /anti-ai-design: read one HTML asset and flag the AI-design tells a
 * script can see. The 20 indicators and their numbering come from the source video
 * (skills/anti-ai-design/reference/source-video.md); the brand rulings come from the client's
 * config. The judgment half (does this element do a job?) stays in SKILL.md.
 *
 * "fail" = an unambiguous tell the brand never uses. "review" = a count over the config's budget,
 * or a pattern a person has to look at. "judgment" = no script can tell; look at the render.
 */

export type Status = "fail" | "review" | "clear" | "judgment";

export interface Budgets {
  pills: number;
  italics: number;
  dividers: number;
  translucent: number;
  boxes: number;
  rounded: number;
  eyebrows: number;
  mono: number;
  caps_words: number;
  paragraph_words: number;
  title_fragment_words: number;
}

export interface Config {
  brand: string;
  fonts: string[];
  mono_fonts: string[];
  palette: string[];
  italic_words: string[];
  italic_patterns: string[];
  approved_lines: string[];
  allow_gradients: boolean;
  budgets: Budgets;
}

export const DEFAULT_BUDGETS: Budgets = {
  pills: 4,
  italics: 0,
  dividers: 6,
  translucent: 3,
  boxes: 8,
  rounded: 6,
  eyebrows: 4,
  mono: 3,
  caps_words: 5,
  paragraph_words: 60,
  title_fragment_words: 5,
};

export function withDefaults(raw: Partial<Config> & { budgets?: Partial<Budgets> }): Config {
  for (const pat of raw.italic_patterns ?? []) {
    try {
      new RegExp(pat, "i");
    } catch (e) {
      throw new Error(`italic_patterns: "${pat}" is not a valid regular expression (${(e as Error).message})`);
    }
  }
  return {
    brand: raw.brand ?? "(no brand config)",
    fonts: raw.fonts ?? [],
    mono_fonts: raw.mono_fonts ?? [],
    palette: raw.palette ?? [],
    italic_words: raw.italic_words ?? [],
    italic_patterns: raw.italic_patterns ?? [],
    approved_lines: raw.approved_lines ?? [],
    allow_gradients: raw.allow_gradients ?? false,
    budgets: { ...DEFAULT_BUDGETS, ...(raw.budgets ?? {}) },
  };
}

export interface Finding {
  n: number;
  name: string;
  status: Status;
  detail: string;
  examples: string[];
}

/** What the house kit itself allows: its colours and its font stacks, read from tokens.json. */
export interface HouseCanon {
  hexes: string[];
  fonts: string[];
}

export const INDICATORS: Record<number, string> = {
  1: "Tags & pills",
  2: "Excessive italics",
  3: "Instrument Serif",
  4: "Negative kerning",
  5: "Over-the-top detailed UI",
  6: "Overusing dividers",
  7: "Color shades & opacities",
  8: "Containers with borders",
  9: "Overly detailed diagrams",
  10: "Verbose, redundant text",
  11: "Code breadcrumbs",
  12: "Section numbering",
  13: "Eyebrows",
  14: "Dithering",
  15: "ASCII images",
  16: "Squircles",
  17: "Excessive mono fonts",
  18: "ALL CAPS subtitles",
  19: "Gradient backgrounds",
  20: "Periods in titles",
};

/** House copy rules from CLAUDE.md, checked alongside the video's twenty. */
export const COPY_RULES: Record<number, string> = {
  21: "Em-dashes (house copy rule)",
  22: "\"X, not Y\" headlines (house copy rule)",
};

const GENERIC_FAMILIES = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif",
  "ui-monospace", "ui-rounded", "-apple-system", "blinkmacsystemfont", "inherit", "initial", "unset",
]);

const MONO_HINT = /mono|courier|consolas|menlo|calling code|sfmono/i;

// ---------------------------------------------------------------------------------------------
// parsing: enough of HTML to separate CSS from visible text, without a DOM dependency

export interface Parsed {
  css: string;
  text: string;
  segments: string[];
  headings: string[];
  italics: string[];
  unmappedItalicRules: number;
  paragraphs: string[];
  classes: string[];
  hrCount: number;
  codeCount: number;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&rsquo;|&#8217;/g, "’")
    .replace(/&lsquo;|&#8216;/g, "‘")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function innerText(fragment: string): string {
  // inline tags join their text ("of <em>everyday</em>." reads "of everyday."); a <br> is a space
  return decodeEntities(fragment.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

export function parse(html: string): Parsed {
  const noComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const styleBlocks = [...noComments.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? "");
  const inline = [...noComments.matchAll(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => m[2] ?? m[3] ?? "");
  // embedded fonts and images are data, not design decisions: a base64 run can contain "#abc123"
  const css = [...styleBlocks, ...inline.map((s) => `x{${s}}`)]
    .join("\n")
    .replace(/url\(\s*(["']?)data:[\s\S]*?\1\s*\)/gi, "url()")
    // commented-out CSS is not live
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // an @font-face only declares a face; what counts is where the page uses it
    .replace(/@font-face\s*\{[^}]*\}/gi, "");

  const body = noComments
    .replace(/<(script|style|svg|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ");

  const segments = body
    .split(/<[^>]+>/g)
    .map((s) => decodeEntities(s).replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const grab = (re: RegExp) => [...body.matchAll(re)].map((m) => innerText(m[2] ?? "")).filter(Boolean);

  // italics set in CSS: map class selectors to the text they style; a rule with no class is counted
  const italicClasses: string[] = [];
  let unmappedItalicRules = 0;
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*font-style\s*:\s*(italic|oblique)/gi)) {
    const selector = (m[1] ?? "").trim();
    if (selector === "x") continue; // an inline style, handled below
    const names = [...selector.matchAll(/\.([\w-]+)/g)].map((c) => c[1] ?? "");
    if (names.length) italicClasses.push(...names);
    else unmappedItalicRules++;
  }
  const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const cssItalicText = [
    ...italicClasses.flatMap((c) =>
      grab(new RegExp(`<(\\w+)\\b[^>]*\\sclass\\s*=\\s*["'](?:[^"']*\\s)?${escape(c)}(?:\\s[^"']*)?["'][^>]*>([\\s\\S]*?)<\\/\\1>`, "gi"))),
    ...grab(/<(\w+)\b[^>]*\sstyle\s*=\s*["'][^"']*font-style\s*:\s*(?:italic|oblique)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi),
  ];

  return {
    css,
    text: segments.join("\n"),
    segments,
    // a card title is often a div or strong with a title class, as in the video's #20 example
    headings: [
      ...grab(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi),
      ...grab(/<(\w+)\b[^>]*\sclass\s*=\s*["'][^"']*(?:title|heading|headline)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi),
    ],
    italics: [...grab(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi), ...cssItalicText],
    unmappedItalicRules,
    paragraphs: grab(/<(p)\b[^>]*>([\s\S]*?)<\/\1>/gi),
    classes: [...body.matchAll(/\sclass\s*=\s*["']([^"']*)["']/gi)].flatMap((m) => (m[1] ?? "").split(/\s+/)),
    hrCount: (body.match(/<hr\b/gi) ?? []).length,
    codeCount: (body.match(/<(code|pre|kbd)\b/gi) ?? []).length,
  };
}

/** Every value of one CSS property, in source order. */
function declarations(css: string, prop: string): string[] {
  const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;}]+)`, "gi");
  return [...css.matchAll(re)].map((m) => (m[1] ?? "").trim());
}

/** The largest corner of a border-radius value ("0 0 999px 999px" reads 999). */
function radiusPx(value: string): number | null {
  const corners = value.split(/[\s/]+/).map(toPx).filter((n): n is number => n !== null);
  return corners.length ? Math.max(...corners) : null;
}

function toPx(value: string): number | null {
  const m = /^(-?[\d.]+)\s*(px|rem|em|%|vh|vw)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = m[2] ?? "px";
  if (unit === "rem" || unit === "em") return n * 16;
  if (unit === "%") return n >= 50 ? 9999 : null; // 50% is a circle or a full pill; smaller % is ambiguous
  if (unit === "vh" || unit === "vw") return 9999;
  return n;
}

/** An alpha or opacity value as a fraction: ".45", "45%". NaN when it is not a number. */
function fraction(v: string): number {
  const t = v.trim().replace(/\s*!important$/i, "");
  return t.endsWith("%") ? Number.parseFloat(t) / 100 : Number(t);
}

/** Font family lists from font-family and from the font shorthand, var() fallbacks unwrapped. */
function fontFamilyValues(css: string): string[] {
  const unwrap = (v: string) => v.replace(/var\(\s*--[\w-]+\s*,?\s*([^)]*)\)/g, "$1");
  const shorthand = declarations(css, "font")
    .map((v) => /\d[\d.]*(?:px|rem|em|pt|%|vw|vh)(?:\s*\/\s*[\d.]+\w*)?\s+(.+)$/i.exec(v)?.[1])
    .filter((v): v is string => Boolean(v));
  return [...declarations(css, "font-family"), ...shorthand].map(unwrap);
}

/** The value side of every declaration, so a #bed selector is not read as a colour. */
function declarationValues(css: string): string {
  return [...css.matchAll(/:([^;{}]*)/g)].map((m) => m[1] ?? "").join(";");
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function sample(xs: string[], n = 4): string[] {
  return uniq(xs).slice(0, n).map((s) => (s.length > 80 ? `${s.slice(0, 77)}...` : s));
}

function normFont(f: string): string {
  return f.replace(/["']/g, "").trim().toLowerCase();
}

function normHex(h: string): string {
  const s = h.toUpperCase();
  if (s.length === 4) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return s;
}

function wordCount(s: string): number {
  return (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
}

// ---------------------------------------------------------------------------------------------

export function lint(html: string, cfg: Config, house: HouseCanon = { hexes: [], fonts: [] }): Finding[] {
  const p = parse(html);
  const b = cfg.budgets;
  const out: Finding[] = [];
  const add = (n: number, status: Status, detail: string, examples: string[] = []) =>
    out.push({ n, name: INDICATORS[n] ?? COPY_RULES[n] ?? `#${n}`, status, detail, examples: sample(examples) });
  const approved = new Set(cfg.approved_lines.map((l) => l.trim().toLowerCase()));

  // 1. Tags & pills: fully rounded shapes and pill/tag/chip/badge classes
  const radii = declarations(p.css, "border-radius");
  const pillRadii = radii.filter((r) => (radiusPx(r) ?? 0) >= 100);
  const pillClasses = p.classes.filter((c) => /^(pill|tag|chip|badge)s?$|[-_](pill|tag|chip|badge)s?$|^(pill|tag|chip|badge)[-_]/i.test(c));
  // one .pill rule styles many elements: count the elements, or the rules when no class names them
  const pills = Math.max(pillRadii.length, pillClasses.length);
  add(1, pills > b.pills ? "review" : "clear",
    `${pillRadii.length} fully rounded rule(s), ${pillClasses.length} pill/tag/chip/badge element(s); budget ${b.pills}. Keep only pills that carry a state the reader acts on.`,
    pillClasses);

  // 2. Excessive italics: italic text outside the brand's own italic devices
  const allowWords = cfg.italic_words.map((w) => w.toLowerCase());
  const allowPatterns = cfg.italic_patterns.map((s) => new RegExp(s, "i"));
  const offBrandItalics = p.italics.filter((t) => {
    const lower = t.toLowerCase().replace(/[.,!?;:]+$/g, "");
    return !allowWords.includes(lower) && !allowPatterns.some((re) => re.test(t));
  });
  add(2, offBrandItalics.length > b.italics || p.unmappedItalicRules ? "review" : "clear",
    `${offBrandItalics.length} italic run(s) outside the brand's italic devices; budget ${b.italics}.` +
      (p.unmappedItalicRules ? ` ${p.unmappedItalicRules} italic CSS rule(s) on a selector with no class: check what they style.` : ""),
    offBrandItalics);

  // 3. Instrument Serif (and any face the brand never chose)
  const families = fontFamilyValues(p.css).flatMap((v) => v.split(","));
  const named = uniq(families.map(normFont).filter((f) => f && !f.startsWith("var(") && !GENERIC_FAMILIES.has(f)));
  const instrument = named.filter((f) => f.includes("instrument serif")).concat(/instrument\+serif/i.test(html) ? ["Instrument Serif (font link)"] : []);
  const chosen = new Set([...cfg.fonts, ...cfg.mono_fonts, ...house.fonts].map(normFont));
  const offBrandFonts = cfg.fonts.length ? named.filter((f) => !chosen.has(f) && !f.includes("instrument serif")) : [];
  if (instrument.length) add(3, "fail", "Instrument Serif is the default AI display serif. Use the brand's headline face.", instrument);
  else if (offBrandFonts.length) add(3, "review", "Fonts the brand config does not name. Add them only if the creative team's template uses them.", offBrandFonts);
  else add(3, "clear", cfg.fonts.length ? "Every named face is in the brand config or the house kit." : "No Instrument Serif. (No brand config, so other faces were not checked.)");

  // 4. Negative kerning
  const negTracking = declarations(p.css, "letter-spacing").filter((v) => /^-\s*[\d.]/.test(v) && Number.parseFloat(v.replace(/\s/g, "")) < 0);
  const tightClasses = p.classes.filter((c) => /^tracking-(tight|tighter)$/.test(c));
  add(4, negTracking.length + tightClasses.length ? "fail" : "clear",
    negTracking.length + tightClasses.length ? "Negative letter-spacing. The brand tracks at 0 or wider." : "No negative letter-spacing.",
    [...negTracking, ...tightClasses]);

  // 5. Over-the-top detailed UI: fake telemetry is the tell a script can see
  const telemetry = p.segments.filter((s) => /\b\d{2}:\d{2}:\d{2}\b|\bv\d+\.\d+\.\d+\b|\b(live view|status: ?ok|uptime|p95|latency)\b/i.test(s));
  add(5, telemetry.length ? "review" : "judgment",
    telemetry.length ? "Fake timestamps, version strings or status readouts. Remove anything that is not real data." : "Look at the render: micro-labels, status dots and decoration that carry no information.",
    telemetry);

  // 6. Overusing dividers
  const ruleBorders = [...declarations(p.css, "border-top"), ...declarations(p.css, "border-bottom")]
    .filter((v) => !/^(0|none)\b/i.test(v));
  const dividers = p.hrCount + ruleBorders.length;
  add(6, dividers > b.dividers ? "review" : "clear",
    `${p.hrCount} <hr>, ${ruleBorders.length} top/bottom rule(s); budget ${b.dividers}. Separate with space first.`);

  // 7. Color shades & opacities, and colours outside the palette
  const values = declarationValues(p.css);
  const translucent = uniq([
    ...[...p.css.matchAll(/(rgba?|hsla?)\(([^)]*)\)/gi)]
      .filter((m) => {
        const args = m[2] ?? "";
        const parts = args.split(",");
        const alpha = args.includes("/") ? args.split("/").pop() : parts.length === 4 ? parts[3] : undefined;
        if (alpha === undefined) return false;
        const a = fraction(alpha);
        return Number.isFinite(a) && a < 1;
      })
      .map((m) => m[0]),
    ...declarations(p.css, "opacity").filter((v) => fraction(v) < 1).map((v) => `opacity:${v}`),
    ...[...values.matchAll(/#[0-9a-f]{8}\b/gi)].map((m) => m[0]),
    ...[...p.css.matchAll(/color-mix\([^)]*\)/gi)].map((m) => m[0]),
  ]);
  const palette = new Set([...cfg.palette, ...house.hexes, "#FFFFFF", "#000000"].map(normHex));
  const hexes = uniq([...values.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map((m) => normHex(m[0])));
  const offPalette = cfg.palette.length ? hexes.filter((h) => !palette.has(h)) : [];
  const status7: Status = translucent.length > b.translucent || offPalette.length ? "review" : "clear";
  add(7, status7,
    `${translucent.length} translucent colour(s) (budget ${b.translucent}), ${offPalette.length} hex(es) outside the brand palette and house kit.`,
    [...offPalette, ...translucent]);

  // 8. Containers with borders
  const boxes = [...declarations(p.css, "border"), ...declarations(p.css, "outline")]
    .filter((v) => !/^(0|none)\b/i.test(v) && /\d/.test(v));
  add(8, boxes.length > b.boxes ? "review" : "judgment",
    boxes.length > b.boxes
      ? `${boxes.length} bordered box rule(s); budget ${b.boxes}. A box needs a reason.`
      : `${boxes.length} bordered box rule(s). Look at the render: is every boxed block boxed for a reason?`);

  // 9. Overly detailed diagrams
  add(9, "judgment", "Look at the render: a diagram must carry one idea a sentence cannot. Prefer one chart or a product photo.");

  // 10. Verbose, redundant text
  const longParas = p.paragraphs.filter((t) => wordCount(t) > b.paragraph_words);
  add(10, longParas.length ? "review" : "judgment",
    longParas.length
      ? `${longParas.length} paragraph(s) over ${b.paragraph_words} words. One idea per block; cut what restates the headline.`
      : "Read it: cut any sentence that restates the headline or the one before it.",
    longParas);

  // 11. Code breadcrumbs
  const crumbs = p.segments.filter((s) =>
    /(^|\s)\/\/\s*[a-z]/i.test(s.replace(/https?:\/\/\S+/g, "")) ||
    // a shell prompt is "$ npm i ...", not a price ("$ 20 off")
    /^\$ [a-z][\w-]* (-{1,2}\w|[./~@]\S*|[a-z])|\b[\w-]+\/[\w-]+\.(ts|tsx|js|json|py|md)\b|^<\/?\w+>$/.test(s));
  // a breadcrumb is a decoration and fails; a <code> element may be a real path in an internal report
  add(11, crumbs.length ? "fail" : p.codeCount ? "review" : "clear",
    crumbs.length || p.codeCount
      ? `${crumbs.length} code-style label(s), ${p.codeCount} code/pre/kbd element(s). A brand asset is not a terminal.`
      : "No code-style labels.",
    crumbs);

  // 12. Section numbering
  // "01 Overview", "02 · PLAN", "§ 3", "Section 4", and the video's roman numerals ("i." "ii." "iv.")
  // over columns; not a date (06-27) or a range (85–98%)
  const MONTHS = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)";
  const labelled = p.segments.filter((s) =>
    s.length < 60 &&
    (new RegExp(`^0\\d\\s*[/|.·—–-]\\s*\\p{L}|^0\\d\\s+(?!${MONTHS})\\p{Lu}|^§\\s?\\d|^(?:[Ss]ection|SECTION)\\s+\\d+\\b`, "u").test(s) ||
      /^(i{1,3}|iv|vi{0,3}|ix|x)\.$/i.test(s)));
  // a number in its own element beside the heading ("01" then "Overview"), counted when it repeats
  const bare = p.segments.filter((s) => /^(0\d|\(?(i{1,3}|iv|vi{0,3}|ix|x)[.)]?|\(?(I{1,3}|IV|VI{0,3}|IX|X)[.)]?)$/.test(s));
  const numbered = [...labelled, ...(bare.length >= 2 ? bare : [])];
  add(12, numbered.length ? "review" : "clear",
    numbered.length ? "Sections labelled 01, 02 or i., ii.... Number only a real sequence, like the steps of a routine." : "No 01/02 or i./ii. section labels.",
    numbered);

  // 13. Eyebrows, and 18. ALL CAPS subtitles
  const upperRules = declarations(p.css, "text-transform").filter((v) => /uppercase/i.test(v)).length;
  add(13, upperRules > b.eyebrows ? "review" : "clear",
    `${upperRules} uppercase rule(s); budget ${b.eyebrows}. At most one eyebrow per page, and only when it adds a fact the heading does not.`);
  const capsRuns = p.segments.filter((s) => {
    if (approved.has(s.trim().toLowerCase())) return false;
    const words = s.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
    return words.length >= b.caps_words && words.every((w) => w.length < 2 || w === w.toUpperCase());
  });
  add(18, capsRuns.length ? "review" : "clear",
    capsRuns.length ? `Text typed in capitals, ${b.caps_words}+ words. Subtitles and deks are sentence case.` : `No run of ${b.caps_words}+ words typed in capitals.`,
    capsRuns);

  // 14. Dithering and 15. ASCII images
  const pixelated = declarations(p.css, "image-rendering").filter((v) => /pixelated|crisp-edges/i.test(v));
  const ditherClasses = p.classes.filter((c) => /dither|halftone/i.test(c));
  add(14, pixelated.length + ditherClasses.length ? "fail" : "clear",
    pixelated.length + ditherClasses.length ? "Dither, halftone or pixelated rendering. Use real photography." : "No dither or halftone.",
    [...pixelated, ...ditherClasses]);
  const asciiArt = p.segments.filter((s) => /[░▒▓█▀▄]{3,}|([#*+=@%.:])\1{7,}/.test(s));
  const asciiClasses = p.classes.filter((c) => /ascii/i.test(c));
  add(15, asciiArt.length + asciiClasses.length ? "fail" : "clear",
    asciiArt.length + asciiClasses.length ? "Character art standing in for an image." : "No character art.",
    [...asciiArt, ...asciiClasses]);

  // 16. Squircles: soft-cornered tiles and icon squares
  const rounded = radii.filter((r) => { const px = radiusPx(r); return px !== null && px >= 12 && px < 100; });
  add(16, rounded.length > b.rounded ? "review" : "judgment",
    rounded.length > b.rounded
      ? `${rounded.length} soft-cornered rule(s) (12px+); budget ${b.rounded}. No icon tiles.`
      : "Look at the render: no rounded-square icon tiles.",
    rounded);

  // 17. Excessive mono fonts
  const monoRules = fontFamilyValues(p.css).filter((v) =>
    MONO_HINT.test(v) || cfg.mono_fonts.some((m) => v.toLowerCase().includes(m.toLowerCase())));
  add(17, monoRules.length > b.mono ? "review" : "clear",
    `${monoRules.length} mono font rule(s); budget ${b.mono}. Mono is for small CTAs and eyebrows only.`);

  // 19. Gradient backgrounds
  const gradients = [...p.css.matchAll(/(?:repeating-)?(?:linear|radial|conic)-gradient\(/gi)].map((m) => m[0]);
  add(19, gradients.length && !cfg.allow_gradients ? "fail" : "clear",
    `${gradients.length} CSS gradient(s). Flat brand fills; gradation belongs in photography.`, gradients);

  // 20. Periods in titles
  // abbreviations are not sentence ends: e.l.f., U.S., No. 1, vs.
  const unabbreviate = (h: string) =>
    h.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, "X").replace(/\b(?:no|vs|dr|mr|mrs|ms|st|inc|co|ltd|jr|sr|etc)\./gi, "X");
  const periodTitles = p.headings.filter((h) => /[^.]\.$/.test(unabbreviate(h)) && !approved.has(h.toLowerCase()));
  // the video's example is the staccato pair: "Plans first. Acts second." / "Any model. Even offline."
  const staccato = (h: string) => (unabbreviate(h).match(/[^.]\.(\s|$)/g) ?? []).length >= 2;
  const fragments = periodTitles.filter((h) => wordCount(unabbreviate(h)) <= b.title_fragment_words || staccato(h));
  add(20, fragments.length ? "fail" : periodTitles.length ? "review" : "clear",
    fragments.length
      ? `Short or two-fragment title(s) ending in a period ("Plans first. Acts second."). Headers and product names take no punctuation; only a single full-sentence headline does.`
      : periodTitles.length ? "Title(s) ending in a period. Keep only if the title is a full sentence." : "No title ends in a period outside the approved brand lines.",
    fragments.length ? fragments : periodTitles);

  // 21. Em-dashes, and 22. "X, not Y" headlines (house copy rules)
  // a spaced en-dash between numbers or dates is a range ("Aug 21 – Sep 19"); anywhere else it is a dash
  const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\b";
  const range = new RegExp(`(\\d)\\s–\\s(?=\\d|${MONTH})`, "g");
  const dashes = p.segments.filter((s) => /—|\s–\s/.test(s.replace(range, "$1-")));
  add(21, dashes.length ? "fail" : "clear",
    dashes.length ? "Em-dashes or spaced en-dashes in copy. Use a comma, colon or full stop." : "No em-dashes.", dashes);
  const xNotY = p.headings.filter((h) => /,\s*not\s+\w|\bnot\s+[\w\s]+,\s*but\b/i.test(h));
  add(22, xNotY.length ? "fail" : "clear",
    xNotY.length ? "\"X, not Y\" headline. State the point once." : "No \"X, not Y\" headline.", xNotY);

  return out.sort((a, z) => a.n - z.n);
}

export function counts(findings: Finding[]): Record<Status, number> {
  const c: Record<Status, number> = { fail: 0, review: 0, clear: 0, judgment: 0 };
  for (const f of findings) c[f.status]++;
  return c;
}

export function toMarkdown(file: string, cfg: Config, findings: Finding[]): string {
  const c = counts(findings);
  const lines = [
    `# Anti-AI design check: ${file}`,
    "",
    `Brand: ${cfg.brand}. ${c.fail} fail, ${c.review} to review, ${c.judgment} to judge on the render, ${c.clear} clear.`,
    "",
    "| # | Indicator | Result | What was found |",
    "|---|---|---|---|",
    ...findings.map((f) => {
      const ex = f.examples.length ? ` e.g. ${f.examples.map((e) => `\`${e.replace(/\|/g, "\\|").replace(/`/g, "'")}\``).join(", ")}` : "";
      return `| ${f.n} | ${f.name} | ${f.status} | ${f.detail.replace(/\|/g, "\\|")}${ex} |`;
    }),
    "",
    "Fix every fail. Decide every review against SKILL.md's ruling for that number. Look at the render for every judgment row.",
  ];
  return lines.join("\n");
}
