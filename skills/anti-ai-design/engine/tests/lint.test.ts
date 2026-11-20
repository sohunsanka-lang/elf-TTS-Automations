import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { counts, lint, parse, toMarkdown, withDefaults, type Finding } from "../lib/lint.ts";

const ROOT = join(import.meta.dir, "..", "..", "..", "..");
const naturium = withDefaults(JSON.parse(readFileSync(join(ROOT, "clients/naturium/configs/anti-ai-design.json"), "utf8")));
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
const status = (fs: Finding[], n: number) => fs.find((f) => f.n === n)?.status;

describe("sloppy fixture (the video's examples)", () => {
  const fs = lint(fixture("sloppy.html"), naturium);

  test("every unambiguous tell fails", () => {
    for (const n of [3, 4, 11, 14, 15, 19, 20, 21, 22]) expect(status(fs, n)).toBe("fail");
  });

  test("counted and pattern tells come back for review", () => {
    for (const n of [2, 5, 7, 12, 18]) expect(status(fs, n)).toBe("review");
  });

  test("a period title is read with its inline italic joined", () => {
    expect(fs.find((f) => f.n === 20)?.examples).toContain("A better kind of everyday.");
  });

  test("a hex inside an embedded font is not a colour decision", () => {
    expect(fs.find((f) => f.n === 7)?.examples.join(" ")).not.toContain("#123456");
  });
});

describe("clean fixture (Naturium's own devices)", () => {
  const fs = lint(fixture("clean.html"), naturium);

  test("nothing fails and nothing needs review", () => {
    expect(counts(fs).fail).toBe(0);
    expect(counts(fs).review).toBe(0);
  });

  test("one / where / day and ingredient callouts are allowed italics", () => {
    expect(status(fs, 2)).toBe("clear");
  });

  test("an approved brand line keeps its periods", () => {
    expect(status(fs, 20)).toBe("clear");
  });
});

describe("rules in isolation", () => {
  const cfg = withDefaults({});
  const one = (html: string, n: number) => status(lint(html, cfg), n);

  test("a long full-sentence headline with a period is a review, not a fail", () => {
    expect(one("<h2>Skin love happens when science meets consistency every single day.</h2>", 20)).toBe("review");
  });

  test("a URL is not a code breadcrumb", () => {
    expect(one("<p>See https://naturium.com for details</p>", 11)).toBe("clear");
  });

  test("number ranges with an en-dash are fine, a spaced dash is not", () => {
    expect(one("<p>Use 2–3 drops</p>", 21)).toBe("clear");
    expect(one("<p>Use it daily – morning and night</p>", 21)).toBe("fail");
  });

  test("pills over budget are a review", () => {
    const html = `<style>.a{border-radius:9999px}</style>${'<span class="tag">x</span>'.repeat(6)}`;
    expect(one(html, 1)).toBe("review");
  });

  test("gradients pass only when the config allows them", () => {
    const html = "<style>.h{background:radial-gradient(#fff,#000)}</style>";
    expect(one(html, 19)).toBe("fail");
    expect(status(lint(html, withDefaults({ allow_gradients: true })), 19)).toBe("clear");
  });

  test("without a brand config, fonts other than Instrument Serif are not judged", () => {
    expect(one("<style>body{font-family:Inter,sans-serif}</style>", 3)).toBe("clear");
  });

  test("parse keeps script and svg text out of the copy", () => {
    const p = parse("<script>var a='// x'</script><svg><text>01 Step</text></svg><p>Hello</p>");
    expect(p.text).toBe("Hello");
  });

  test("markdown escapes pipes in examples", () => {
    const md = toMarkdown("x.html", cfg, lint("<h1>A | B.</h1>", cfg));
    expect(md).toContain("A \\| B.");
  });
});

describe("calibrated against the house goldens", () => {
  const cfg = withDefaults({});
  const one = (html: string, n: number) => status(lint(html, cfg), n);

  test("a date range with a spaced en-dash is not a dash", () => {
    expect(one("<p>Aug 21 – Sep 19, 2026</p>", 21)).toBe("clear");
  });

  test("dates and percentage ranges are not section numbers", () => {
    expect(one("<p>06-27</p><p>85–98% chasing</p><p>10-order floor</p>", 12)).toBe("clear");
    expect(one("<h2>01 Overview</h2>", 12)).toBe("review");
  });

  test("a code element alone is a review; a breadcrumb label fails", () => {
    expect(one("<p>Read <code>/shop/stats</code></p>", 11)).toBe("review");
    expect(one("<span>// how it works</span>", 11)).toBe("fail");
  });
});

describe("review fixes (PR #13)", () => {
  const nat = (html: string, n: number) => status(lint(html, naturium), n);
  const bare = (html: string, n: number) => status(lint(html, withDefaults({})), n);

  test("commented-out CSS is not linted", () => {
    expect(bare("<style>/* old: letter-spacing:-0.02em; font-family:'Instrument Serif' */ h1{color:#000}</style>", 4)).toBe("clear");
    expect(bare("<style>/* background:linear-gradient(#fff,#000) */</style>", 19)).toBe("clear");
  });

  test("the font shorthand is read for faces and mono", () => {
    expect(nat("<style>h1{font:400 48px 'Instrument Serif',serif}</style>", 3)).toBe("fail");
    expect(nat("<style>h1{font:400 48px/1.2 Canela,serif}</style>", 3)).toBe("clear");
  });

  test("a var() fallback is a face, not a stray paren", () => {
    expect(nat("<style>h1{font-family:var(--h, Georgia)}</style>", 3)).toBe("clear");
  });

  test("a spaced en-dash after a year before a word is a dash", () => {
    expect(bare("<p>Launch in 2026 – Every day matters</p>", 21)).toBe("fail");
    expect(bare("<p>Nov 9 – Nov 15</p>", 21)).toBe("clear");
  });

  test("prices and approximations are not shell prompts", () => {
    expect(bare("<p>$ 20 off today</p>", 11)).toBe("clear");
    expect(bare("<p>~ 3 drops per use</p>", 11)).toBe("clear");
    expect(bare("<p>$ npm i @halftone/sdk</p>", 11)).toBe("fail");
  });

  test("multi-value radii are read by their largest corner", () => {
    const pills = Array.from({ length: 5 }, (_, i) => `.p${i}{border-radius:0 0 999px 999px}`).join("");
    expect(bare(`<style>${pills}</style>`, 1)).toBe("review");
  });

  test("modern alpha syntax and percent opacity count as translucent", () => {
    const css = ".a{color:rgba(0 0 0 / 45%)}.b{color:hsl(0 0% 0% / .4)}.c{opacity:45%}.d{opacity:.5 !important}";
    expect(bare(`<style>${css}</style>`, 7)).toBe("review");
  });

  test("one pill rule styling the budget's worth of pills is not over budget", () => {
    expect(nat(`<style>.pill{border-radius:999px}</style>${'<span class="pill">x</span>'.repeat(4)}`, 1)).toBe("clear");
  });

  test("an id selector spelled like a hex is not a colour", () => {
    expect(nat("<style>#bed{color:#000}#cafe{color:#FD8F7D}</style>", 7)).toBe("clear");
  });

  test("italics set by class are checked against the brand's devices", () => {
    expect(nat("<style>.x{font-style:italic}</style><p class=\"x\">A better kind of everyday</p>", 2)).toBe("review");
    expect(nat("<style>.x{font-style:italic}</style><span class=\"x\">0.5% Salicylic Acid</span>", 2)).toBe("clear");
    expect(nat("<style>@media screen{h1 span{font-style:italic}}</style>", 2)).toBe("review");
  });

  test("an invalid italic pattern is a config error, not a crash inside lint", () => {
    expect(() => withDefaults({ italic_patterns: ["("] })).toThrow(/italic_patterns/);
  });
});

describe("rulings matched to the video's examples (2026-11-20)", () => {
  const bare = (html: string, n: number) => status(lint(html, withDefaults({})), n);

  test("roman numerals over columns are section numbering (#12, 'Four quiet rules')", () => {
    expect(bare("<h2>Four quiet rules</h2><span>i.</span><span>ii.</span><span>iii.</span>", 12)).toBe("review");
    expect(bare("<p>02 · PLAN</p>", 12)).toBe("review");
  });

  test("a two-fragment title fails however long (#20, 'Plans first. Acts second.')", () => {
    expect(bare("<h3>Be in the meeting. Quill takes the notes.</h3>", 20)).toBe("fail");
    expect(bare("<h3>Any model. Even offline.</h3>", 20)).toBe("fail");
  });

  test("an approved brand line with three periods still passes", () => {
    const cfg = withDefaults({ approved_lines: ["Every one. Every where. Every day."] });
    expect(status(lint("<h2>Every one. Every where. Every day.</h2>", cfg), 20)).toBe("clear");
  });
});

describe("review fixes on the example rulings (PR #13, second pass)", () => {
  const bare = (html: string, n: number) => status(lint(html, withDefaults({})), n);
  const examples = (html: string, n: number) => lint(html, withDefaults({})).find((f) => f.n === n)?.examples ?? [];

  test("the client's own name is not a sentence end", () => {
    expect(bare("<h2>e.l.f. Cosmetics launches the new Power Grip Primer.</h2>", 20)).toBe("review");
    expect(bare("<h2>Rated No. 1 by dermatologists across the country.</h2>", 20)).toBe("review");
  });

  test("numbers in their own element beside headings are section numbering", () => {
    expect(bare('<span class="num">01</span><h2>Overview</h2><span class="num">02</span><h2>Results</h2>', 12)).toBe("review");
    expect(bare("<span>II</span><h2>Results</h2><span>III</span><h2>Next</h2>", 12)).toBe("review");
    expect(bare("<td>05</td><td>Overview</td>", 12)).toBe("clear");
  });

  test("padded dates and counts are not section numbering", () => {
    expect(bare("<p>02 Nov – 08 Nov</p><th>05 videos</th>", 12)).toBe("clear");
  });

  test("a card title in a div is read", () => {
    expect(bare('<div class="card-title">Any model. Even offline.</div>', 20)).toBe("fail");
  });

  test("a failing title is shown first among the examples", () => {
    const html = `${"<h2>This is a long single sentence that ends in a period here.</h2>".repeat(5)}<h3>Any model. Even offline.</h3>`;
    expect(examples(html, 20)).toEqual(["Any model. Even offline."]);
  });
});

describe("italic classes match whole class tokens", () => {
  const nat = (html: string) => status(lint(html, naturium), 2);

  test("a rule on .em does not style title-em or em-note", () => {
    expect(nat('<style>.em{font-style:italic}</style><h2 class="title-em">Glow All Out Body Wash</h2><p class="em-note">Two pumps</p>')).toBe("clear");
  });

  test("the class itself, alone or beside others, is still read", () => {
    expect(nat('<style>.em{font-style:italic}</style><p class="em">A better kind of everyday</p>')).toBe("review");
    expect(nat('<style>.em{font-style:italic}</style><p class="lede em big">A better kind of everyday</p>')).toBe("review");
  });
});

describe("a title ending in an abbreviation is not a period title", () => {
  const bare = (html: string) => status(lint(html, withDefaults({})), 20);

  test("the brand name and U.S. at the end of a title pass", () => {
    expect(bare("<h2>Meet e.l.f.</h2>")).toBe("clear");
    expect(bare("<h2>Made in the U.S.</h2>")).toBe("clear");
  });
});
