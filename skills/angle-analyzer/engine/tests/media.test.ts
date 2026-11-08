import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateFromInlineVideo, generateFromText, UnreadableAnswerError } from "../lib/media/gemini.ts";
import { QuotaExhaustedError, withRetry } from "../lib/media/retry.ts";
import { canonicalTikTokUrl, classifyDownloadFailure, downloadVideo, DownloadError, spawnWithTimeout } from "../lib/media/video-download.ts";

function fake(body: unknown, status = 200) {
  const calls: { url: string; body: any }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}
const ok = {
  candidates: [{ content: { parts: [{ text: '{"theme":"product_demo"}' }] } }],
  usageMetadata: { promptTokenCount: 3970, candidatesTokenCount: 120, thoughtsTokenCount: 0 },
};
const base = { apiKey: "K", model: "m", systemInstruction: "s", userPrompt: "u", responseSchema: { type: "OBJECT" } };

describe("gemini", () => {
  test("inline video: base64 inline_data, low resolution, temperature 0, usage returned", async () => {
    const { calls, fetcher } = fake(ok);
    const r = await generateFromInlineVideo({ ...base, videoBytes: new Uint8Array([1, 2, 3]), mediaResolution: "MEDIA_RESOLUTION_LOW", fetcher });
    expect(r.json).toEqual({ theme: "product_demo" });
    expect(r.usage).toEqual({ promptTokens: 3970, outputTokens: 120, thoughtTokens: 0 });
    const b = calls[0]!.body;
    expect(b.contents[0].parts[0].inline_data).toEqual({ mime_type: "video/mp4", data: "AQID" });
    expect(b.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
    expect(b.generationConfig.temperature).toBe(0);
    expect(b.generationConfig.thinkingConfig).toBeUndefined();
  });

  test("video defaults to low resolution when none is given", async () => {
    const { calls, fetcher } = fake(ok);
    await generateFromInlineVideo({ ...base, videoBytes: new Uint8Array([1]), fetcher });
    expect(calls[0]!.body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
  });

  test("text: no media part and no mediaResolution", async () => {
    const { calls, fetcher } = fake(ok);
    await generateFromText({ ...base, fetcher });
    expect(calls[0]!.body.contents[0].parts).toEqual([{ text: "u" }]);
    expect(calls[0]!.body.generationConfig.mediaResolution).toBeUndefined();
  });

  test("the key goes in the query string and an HTTP error never contains it", async () => {
    const { calls, fetcher } = fake("quota", 429);
    try {
      await generateFromText({ ...base, apiKey: "SECRETKEY", fetcher });
      throw new Error("no throw");
    } catch (e) {
      expect((e as Error).message).toContain("429");
      expect((e as Error).message).not.toContain("SECRETKEY");
    }
    expect(calls[0]!.url).toContain("?key=SECRETKEY");
  });

  test("non-JSON text part throws a readable error that carries the usage the API reported", async () => {
    const { fetcher } = fake({ candidates: [{ content: { parts: [{ text: "not json" }] } }], usageMetadata: { promptTokenCount: 3970, candidatesTokenCount: 7, thoughtsTokenCount: 2 } });
    const err = await generateFromText({ ...base, fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(UnreadableAnswerError);
    expect(err.message).toMatch(/non-JSON/);
    expect(err.usage).toEqual({ promptTokens: 3970, outputTokens: 7, thoughtTokens: 2 });
  });

  test("a 200 with no text part also carries its usage; an HTTP error carries none", async () => {
    const none = fake({ candidates: [], usageMetadata: { promptTokenCount: 100 } });
    const err = await generateFromText({ ...base, fetcher: none.fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(UnreadableAnswerError);
    expect(err.usage).toEqual({ promptTokens: 100, outputTokens: 0, thoughtTokens: 0 });
    const http = await generateFromText({ ...base, fetcher: fake("boom", 500).fetcher }).catch((e) => e);
    expect(http).not.toBeInstanceOf(UnreadableAnswerError);
  });
});

describe("withRetry", () => {
  test("retries a 503 and returns the success", async () => {
    let n = 0;
    const r = await withRetry(async () => { if (n++ < 2) throw new Error("HTTP 503 UNAVAILABLE"); return "ok"; }, 4, 1, async () => {});
    expect(r).toBe("ok");
    expect(n).toBe(3);
  });
  test("a free-tier quota message stops at once", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new Error("429 You exceeded your current quota"); }, 4, 1, async () => {})).rejects.toThrow(QuotaExhaustedError);
    expect(n).toBe(1);
  });
  test("a 400 is not retried", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new Error("HTTP 400 bad"); }, 4, 1, async () => {})).rejects.toThrow(/400/);
    expect(n).toBe(1);
  });
});

describe("video download", () => {
  test("age gate is restricted; an address block is its own kind; network errors transient; oversize too_large", () => {
    expect(classifyDownloadFailure("This post may not be comfortable for some audiences")).toBe("restricted");
    expect(classifyDownloadFailure("Your IP address is blocked from accessing this post")).toBe("blocked");
    expect(classifyDownloadFailure("Unable to download webpage: ECONNRESET")).toBe("transient");
    expect(classifyDownloadFailure("File is larger than max-filesize")).toBe("too_large");
    expect(classifyDownloadFailure("something odd")).toBe("unknown");
  });

  test("bare and mobile tiktok.com links become www, others are untouched", () => {
    expect(canonicalTikTokUrl("https://tiktok.com/@a/video/1")).toBe("https://www.tiktok.com/@a/video/1");
    expect(canonicalTikTokUrl("http://m.tiktok.com/@a/video/1")).toBe("https://www.tiktok.com/@a/video/1");
    expect(canonicalTikTokUrl("https://vm.tiktok.com/x")).toBe("https://vm.tiktok.com/x");
  });

  test("asks yt-dlp for the smallest format at the cap, on the www URL, and tags failures", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dl-"));
    let seen: string[] = [];
    const failing = async (cmd: string[]) => { seen = cmd; return { exitCode: 1, stderr: "This post may not be comfortable for some audiences" }; };
    try {
      await downloadVideo({ videoId: "9", tiktokUrl: "https://tiktok.com/@a/video/9", destDir: dir, maxBytes: 14 * 1024 * 1024, spawner: failing });
      throw new Error("no throw");
    } catch (e) {
      expect(e).toBeInstanceOf(DownloadError);
      expect((e as DownloadError).kind).toBe("restricted");
    }
    expect(seen.slice(0, 5)).toEqual(["yt-dlp", "-S", "+size,+br", "-f", "b"]);
    expect(seen[seen.indexOf("--max-filesize") + 1]).toBe("14M");
    expect(seen.at(-1)).toBe("https://www.tiktok.com/@a/video/9");
  });

  test("a download that never finishes is killed at the deadline and comes back as a retryable failure", async () => {
    const started = Date.now();
    const r = await spawnWithTimeout(["sleep", "30"], 150);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toMatch(/timed out/);
    expect(classifyDownloadFailure(r.stderr)).toBe("transient");
  });

  test("downloadVideo passes its timeout to the spawner and raises a transient DownloadError on a timeout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dl-"));
    let seenTimeout = 0;
    const hung = async (_cmd: string[], ms: number) => { seenTimeout = ms; return { exitCode: 137, stderr: "download timed out after 1s and was killed." }; };
    await expect(downloadVideo({ videoId: "3", tiktokUrl: "https://t/3", destDir: dir, maxBytes: 1024 * 1024, timeoutMs: 1234, spawner: hung })).rejects.toMatchObject({ kind: "transient" });
    expect(seenTimeout).toBe(1234);
  });

  test("exit 0 with no file is too_large; files failing the size check are deleted", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dl-"));
    await expect(downloadVideo({ videoId: "7", tiktokUrl: "https://t/7", destDir: dir, maxBytes: 1024 * 1024, spawner: async () => ({ exitCode: 0, stderr: "" }) })).rejects.toMatchObject({ kind: "too_large" });
    const big = async () => { writeFileSync(join(dir, "6.mp4"), Buffer.alloc(2 * 1024 * 1024)); return { exitCode: 0, stderr: "" }; };
    await expect(downloadVideo({ videoId: "6", tiktokUrl: "https://t/6", destDir: dir, maxBytes: 1024 * 1024, spawner: big })).rejects.toMatchObject({ kind: "too_large" });
    expect(existsSync(join(dir, "6.mp4"))).toBe(false);
    const tiny = async () => { writeFileSync(join(dir, "5.mp4"), Buffer.alloc(10)); return { exitCode: 0, stderr: "" }; };
    await expect(downloadVideo({ videoId: "5", tiktokUrl: "https://t/5", destDir: dir, maxBytes: 1024 * 1024, spawner: tiny })).rejects.toThrow(/too small/);
    expect(existsSync(join(dir, "5.mp4"))).toBe(false);
  });
});
