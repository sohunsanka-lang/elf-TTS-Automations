import { describe, expect, test } from "bun:test";
import { luminance, resolveLogoInk, svgInk } from "./logo-ink.ts";

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${body}</svg>`;
const bytes = (s: string) => new TextEncoder().encode(s);

describe("svgInk", () => {
  test("a white wordmark is light ink", () => {
    expect(svgInk(svg(`<g fill="#fff"><path d="M0 0h10v10H0z"/></g>`))).toBe("light");
  });

  test("a black wordmark is dark ink", () => {
    expect(svgInk(svg(`<path fill="#000000" d="M0 0h10v10H0z"/>`))).toBe("dark");
  });

  test("colour keywords count", () => {
    expect(svgInk(svg(`<path fill="white" d="M0 0h1v1H0z"/>`))).toBe("light");
    expect(svgInk(svg(`<path fill="black" d="M0 0h1v1H0z"/>`))).toBe("dark");
  });

  test("fill in a style attribute counts", () => {
    expect(svgInk(svg(`<path style="fill:#FFFFFF" d="M0 0h1v1H0z"/>`))).toBe("light");
  });

  test("fill:none and pattern urls are not paint", () => {
    expect(svgInk(svg(`<path fill="none" d="M0 0h1v1H0z"/>`))).toBe("unknown");
    expect(svgInk(svg(`<path fill="url(#pattern)" d="M0 0h1v1H0z"/>`))).toBe("unknown");
  });

  test("a mid-tone mark resolves by mean luminance", () => {
    expect(svgInk(svg(`<path fill="#111" d="M0 0h1v1H0z"/><path fill="#222" d="M0 0h1v1H0z"/>`))).toBe("dark");
  });
});

describe("resolveLogoInk", () => {
  test("reads an SVG's paint", () => {
    expect(resolveLogoInk(bytes(svg(`<path fill="#fff" d="M0 0h1v1H0z"/>`)), "image/svg+xml", "auto")).toBe("light");
  });

  test("a raster logo falls back to dark, so the chip stays behind it", () => {
    expect(resolveLogoInk(new Uint8Array([0x89, 0x50]), "image/png", "auto")).toBe("dark");
  });

  test("no logo at all is dark", () => {
    expect(resolveLogoInk(null, null, "auto")).toBe("dark");
  });

  test("an SVG with no usable paint falls back to dark", () => {
    expect(resolveLogoInk(bytes(svg(`<path fill="url(#p)" d="M0 0h1v1H0z"/>`)), "image/svg+xml", "auto")).toBe("dark");
  });

  test("the config override beats the asset in both directions", () => {
    const white = bytes(svg(`<path fill="#fff" d="M0 0h1v1H0z"/>`));
    expect(resolveLogoInk(white, "image/svg+xml", "dark")).toBe("dark");
    expect(resolveLogoInk(new Uint8Array([1]), "image/png", "light")).toBe("light");
  });
});

describe("luminance", () => {
  test("black and white anchor the scale", () => {
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
  });

  test("shorthand hex expands", () => {
    expect(luminance("#fff")).toBeCloseTo(luminance("#ffffff"), 5);
  });
});
