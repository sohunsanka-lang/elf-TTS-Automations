#!/usr/bin/env bun
/**
 * kit: the command line.
 *
 *   bun kit pages                                  list pages
 *   bun kit shape <page>                           print a page's data contract
 *   bun kit example <page> [--out file.json]       write the example data (a starting point)
 *   bun kit render <page> <data.json> [--out file.html] [--brand tokens.json] [--logo mark.png] [--skin A|B|C] [--name "Client"]
 *   bun kit decks                                  list decks
 *   bun kit deck <deck> <data.json> [--out file.html] [--pdf file.pdf] [--brand tokens.json] [--logo mark.png] [--name "Client"]
 *   bun kit fill <template.html> <values.json> [--out file.html]
 *
 * render validates the data against the page shape and refuses on any
 * problem, listing every one. That refusal is the guardrail.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname } from "node:path";
import { PAGES, pageByName } from "./pages/index.ts";
import { DECKS, deckByName } from "./decks/index.ts";
import { renderDeck } from "./kit/deck.ts";
import { printPdf } from "./kit/pdf.ts";
import { describeShape, renderPage } from "./kit/page.ts";
import { fill, slotsOf } from "./kit/fill.ts";
import { loadBrandTokens, type SkinName } from "./kit/house-skin/index.ts";

const argv = Bun.argv.slice(2);
const cmd = argv[0];
const pos = argv.slice(1).filter((a, i, arr) => !a.startsWith("--") && !(arr[i - 1]?.startsWith("--")));
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };

function out(path: string | undefined, body: string): void {
  if (!path) {
    process.stdout.write(body);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  console.error(`wrote ${path} (${(body.length / 1024).toFixed(0)} KB)`);
}

try {
  switch (cmd) {
    case "pages": {
      for (const p of PAGES) console.log(`${p.name.padEnd(28)} skin ${p.skin}  ${p.description}`);
      break;
    }
    case "shape": {
      const p = pageByName(pos[0] ?? "");
      console.log(`# ${p.name} (skin ${p.skin})\n# ${p.description}\n`);
      console.log(describeShape(p.shape));
      break;
    }
    case "example": {
      const p = pageByName(pos[0] ?? "");
      out(opt("out"), JSON.stringify(p.example, null, 2) + "\n");
      break;
    }
    case "render": {
      const p = pageByName(pos[0] ?? "");
      const dataPath = pos[1];
      if (!dataPath || !existsSync(dataPath)) throw new Error("render needs <page> <data.json>");
      const data = JSON.parse(readFileSync(dataPath, "utf8")) as unknown;
      const brandPath = opt("brand");
      const logoPath = opt("logo");
      const logo = logoPath && existsSync(logoPath) ? { dataUri: `data:${MIME[extname(logoPath).toLowerCase()] ?? "image/png"};base64,${readFileSync(logoPath).toString("base64")}` } : undefined;
      const html = renderPage(p, data, { brand: brandPath ? loadBrandTokens(brandPath) : null, logo, skin: opt("skin") as SkinName | undefined, brandName: opt("name") });
      out(opt("out"), html);
      break;
    }
    case "decks": {
      for (const d of DECKS) console.log(`${d.name.padEnd(28)} skin ${d.skin}  ${d.description}`);
      break;
    }
    case "deck": {
      const d = deckByName(pos[0] ?? "");
      const dataPath = pos[1];
      if (!dataPath || !existsSync(dataPath)) throw new Error("deck needs <deck> <data.json>");
      const data = JSON.parse(readFileSync(dataPath, "utf8")) as unknown;
      const brandPath = opt("brand");
      const logoPath = opt("logo");
      const logo = logoPath && existsSync(logoPath) ? { dataUri: `data:${MIME[extname(logoPath).toLowerCase()] ?? "image/png"};base64,${readFileSync(logoPath).toString("base64")}` } : undefined;
      const { html, slides } = renderDeck(d, data, { brand: brandPath ? loadBrandTokens(brandPath) : null, logo, skin: opt("skin") as SkinName | undefined, brandName: opt("name"), theme: opt("theme") as "house" | "brandbook" | "editorial" | undefined });
      if (opt("out")) out(opt("out"), html);
      const pdf = opt("pdf");
      if (pdf) {
        mkdirSync(dirname(pdf), { recursive: true });
        const r = printPdf(html, pdf, { expectPages: slides });
        console.error(`wrote ${pdf} (${r.pages} pages, ${r.kb} KB)`);
      }
      if (!opt("out") && !pdf) process.stdout.write(html);
      break;
    }
    case "fill": {
      const [tpl, vals] = pos;
      if (!tpl || !vals) throw new Error("fill needs <template.html> <values.json>");
      const template = readFileSync(tpl, "utf8");
      if (opt("slots") !== undefined) {
        for (const s of slotsOf(template)) console.log(`${s.html ? "html" : "text"}  ${s.name}`);
        break;
      }
      out(opt("out"), fill(template, JSON.parse(readFileSync(vals, "utf8"))));
      break;
    }
    default:
      console.log("usage: bun kit <pages|shape|example|render|decks|deck|fill> ...  (see scripts/kit.ts)");
      process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`\x1b[31m${(e as Error).message}\x1b[0m`);
  process.exit(1);
}
