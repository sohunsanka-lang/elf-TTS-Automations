import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { parseCalls, SlackError, doctor, dm, explain, getToken, main, parseArgs, postMessage, setFetch, uploadFile } from "../lib/slack.ts";

type Call = { url: string; init: RequestInit };
let calls: Call[];
let replies: Array<(c: Call) => Response>;

function json(o: unknown, status = 200) {
  return new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  calls = [];
  replies = [];
  process.env.SLACK_BOT_TOKEN = "xoxb-test";
  setFetch((async (url: any, init: any) => {
    const c = { url: String(url), init };
    calls.push(c);
    const r = replies.shift();
    if (!r) throw new Error(`unexpected fetch ${url}`);
    return r(c);
  }) as any);
});
afterEach(() => {
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.Slack_Token;
});

describe("getToken", () => {
  test("prefers SLACK_BOT_TOKEN, falls back to Slack_Token", () => {
    expect(getToken({ SLACK_BOT_TOKEN: "xoxb-a", Slack_Token: "xoxb-b" })).toBe("xoxb-a");
    expect(getToken({ Slack_Token: "xoxb-b" })).toBe("xoxb-b");
  });
  test("missing token names the env var", () => {
    expect(() => getToken({})).toThrow(/SLACK_BOT_TOKEN/);
  });
  test("non-bot token is refused", () => {
    expect(() => getToken({ SLACK_BOT_TOKEN: "xoxp-user" })).toThrow(SlackError);
  });
});

describe("postMessage / dm", () => {
  test("channel post sends bearer token and no unfurl", async () => {
    replies.push(() => json({ ok: true, channel: "C1", ts: "1.2" }));
    const r = await postMessage({ channel: "C1", text: "hi" });
    expect(r).toEqual({ channel: "C1", ts: "1.2" });
    expect(calls[0]!.url).toBe("https://slack.com/api/chat.postMessage");
    expect((calls[0]!.init.headers as any).Authorization).toBe("Bearer xoxb-test");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body).toMatchObject({ channel: "C1", text: "hi", unfurl_links: false });
  });
  test("dm posts to the user id", async () => {
    replies.push(() => json({ ok: true, channel: "D9", ts: "3.4" }));
    expect((await dm("U1", "x")).channel).toBe("D9");
    expect(JSON.parse(calls[0]!.init.body as string).channel).toBe("U1");
  });
  test("dm refuses a channel id", () => {
    expect(() => dm("C1", "x")).toThrow(/user id/);
  });
  test("empty text is refused before any call", async () => {
    await expect(postMessage({ channel: "C1", text: "  " })).rejects.toThrow(/empty/);
    expect(calls.length).toBe(0);
  });
  test("slack error surfaces as SlackError with code", async () => {
    replies.push(() => json({ ok: false, error: "not_in_channel" }));
    const e = await postMessage({ channel: "C1", text: "x" }).catch((e) => e);
    expect(e).toBeInstanceOf(SlackError);
    expect(e.code).toBe("not_in_channel");
  });
  test("proxy 403 becomes connect_rejected", async () => {
    replies.push(() => new Response("blocked", { status: 403 }));
    const e = await postMessage({ channel: "C1", text: "x" }).catch((e) => e);
    expect(e.code).toBe("connect_rejected");
  });
});

describe("uploadFile", () => {
  test("three steps: get URL, upload bytes, complete with channel + comment", async () => {
    replies.push(() => json({ ok: true, upload_url: "https://files.slack.com/upload/v1/abc", file_id: "F1" }));
    replies.push(() => new Response("OK", { status: 200 }));
    replies.push(() => json({ ok: true, files: [{ id: "F1", shares: { public: { C1: [{ ts: "5.6" }] } } }] }));
    const r = await uploadFile({ channel: "C1", bytes: new Uint8Array([1, 2, 3]), filename: "deck.pdf", initialComment: "Full deck attached." });
    expect(r).toEqual({ channel: "C1", ts: "5.6", fileId: "F1" });
    expect(calls.map((c) => c.url)).toEqual([
      "https://slack.com/api/files.getUploadURLExternal",
      "https://files.slack.com/upload/v1/abc",
      "https://slack.com/api/files.completeUploadExternal",
    ]);
    expect(calls[0]!.init.body).toBe("filename=deck.pdf&length=3");
    expect(JSON.parse(calls[2]!.init.body as string)).toMatchObject({
      files: [{ id: "F1", title: "deck.pdf" }],
      channel_id: "C1",
      initial_comment: "Full deck attached.",
    });
  });
  test("DM upload opens the conversation first", async () => {
    replies.push(() => json({ ok: true, channel: { id: "D2" } }));
    replies.push(() => json({ ok: true, upload_url: "https://files.slack.com/u", file_id: "F2" }));
    replies.push(() => new Response("OK"));
    replies.push(() => json({ ok: true, files: [{ id: "F2" }] }));
    const r = await uploadFile({ channel: "U1", bytes: new Uint8Array([1]), filename: "a.pdf" });
    expect(r.channel).toBe("D2");
    expect(r.ts).toBe("pending");
    expect(calls[0]!.url).toEndWith("conversations.open");
  });
  test("blocked upload host is connect_rejected", async () => {
    replies.push(() => json({ ok: true, upload_url: "https://files.slack.com/u", file_id: "F3" }));
    replies.push(() => new Response("no", { status: 403 }));
    const e = await uploadFile({ channel: "C1", bytes: new Uint8Array([1]), filename: "a.pdf" }).catch((e) => e);
    expect(e.code).toBe("connect_rejected");
  });
  test("empty file refused", async () => {
    await expect(uploadFile({ channel: "C1", bytes: new Uint8Array(), filename: "a.pdf" })).rejects.toThrow(/empty/);
  });
});

describe("explain", () => {
  const cases: Array<[string, RegExp]> = [
    ["not_in_channel", /\/invite @Clankers in C1/],
    ["channel_not_found", /invited/],
    ["messages_tab_disabled", /Messages Tab/],
    ["invalid_auth", /xoxb-/],
    ["not_allowed_token_type", /xoxb-/],
    ["connect_rejected", /files\.slack\.com/],
    ["ratelimited", /retry/],
    ["weird_error", /api\.slack\.com\/methods\/chat\.postMessage/],
  ];
  for (const [code, re] of cases)
    test(code, () => expect(explain(new SlackError("chat.postMessage", code), "C1")).toMatch(re));
  test("missing_scope names the scope", () => {
    expect(explain(new SlackError("x", "missing_scope", "files:write"))).toMatch(/needs files:write/);
  });
});

describe("doctor", () => {
  test("missing scopes fail with the reinstall fix", async () => {
    replies.push(() => new Response(JSON.stringify({ ok: true, team: "Clankers", team_id: "T1", user: "c", user_id: "U0", bot_id: "B0" }), { headers: { "x-oauth-scopes": "channels:history,chat:write,commands" } }));
    const r = await doctor();
    expect(r.ok).toBe(false);
    expect(r.lines[1]!).toMatch(/missing im:write,files:write,channels:read,groups:read.*Reinstall/);
  });
  test("all scopes present passes", async () => {
    replies.push(() => new Response(JSON.stringify({ ok: true, team: "Clankers", team_id: "T1", user: "c", user_id: "U0", bot_id: "B0" }), { headers: { "x-oauth-scopes": "chat:write,im:write,files:write,channels:read,groups:read,users:read" } }));
    const r = await doctor();
    expect(r.ok).toBe(true);
    expect(r.lines[1]!).toMatch(/^ok scopes/);
  });
  test("member channel passes", async () => {
    replies.push(() => json({ ok: true, team: "Clankers", team_id: "T1", user: "clankers", user_id: "U0", bot_id: "B0" }));
    replies.push(() => json({ ok: true, channel: { name: "x-automations", is_member: true, is_ext_shared: true } }));
    const r = await doctor("C1");
    expect(r.ok).toBe(true);
    expect(calls[1]!.init.body).toBe("channel=C1");
    expect((calls[1]!.init.headers as any)["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(r.lines[1]!).toMatch(/Slack Connect\), Clankers is a member/);
  });
  test("non-member channel fails with the invite fix", async () => {
    replies.push(() => json({ ok: true, team: "Clankers", team_id: "T1", user: "c", user_id: "U0", bot_id: "B0" }));
    replies.push(() => json({ ok: true, channel: { name: "x", is_member: false } }));
    const r = await doctor("C1");
    expect(r.ok).toBe(false);
    expect(r.lines[1]!).toMatch(/\/invite @Clankers in #x/);
  });
  test("bad token stops at the first check", async () => {
    replies.push(() => json({ ok: false, error: "invalid_auth" }));
    const r = await doctor("C1");
    expect(r.ok).toBe(false);
    expect(r.lines.length).toBe(1);
  });
});

describe("CLI", () => {
  test("parseArgs", () => {
    expect(parseArgs(["post", "--channel", "C1", "--text", "hi there"])).toEqual({ cmd: "post", flags: { channel: "C1", text: "hi there" }, calls: [] });
    expect(parseArgs(["send", "--calls", "a.json", "--calls", "b.json"]).calls).toEqual(["a.json", "b.json"]);
    expect(() => parseArgs(["post", "--channel"])).toThrow(/needs a value/);
    expect(() => parseArgs(["post", "stray"])).toThrow(/unexpected/);
  });
  test("post exits 0 and prints ok", async () => {
    replies.push(() => json({ ok: true, channel: "C1", ts: "1.1" }));
    expect(await main(["post", "--channel", "C1", "--text", "hi"])).toBe(0);
  });
  test("post with --file uploads", async () => {
    const p = `${import.meta.dir}/../.tmp-upload.txt`;
    await Bun.write(p, "hello");
    replies.push(() => json({ ok: true, upload_url: "https://files.slack.com/u", file_id: "F1" }));
    replies.push(() => new Response("OK"));
    replies.push(() => json({ ok: true, files: [{ id: "F1" }] }));
    try {
      expect(await main(["post", "--channel", "C1", "--text", "x", "--file", p])).toBe(0);
    } finally {
      await Bun.file(p).delete();
    }
    expect(calls[0]!.init.body).toBe("filename=.tmp-upload.txt&length=5");
  });
  test("slack failure exits 1", async () => {
    replies.push(() => json({ ok: false, error: "not_in_channel" }));
    expect(await main(["post", "--channel", "C1", "--text", "x"])).toBe(1);
  });
  test("dm with a channel id exits 1 without calling Slack", async () => {
    expect(await main(["dm", "--user", "C1", "--text", "x"])).toBe(1);
    expect(calls.length).toBe(0);
  });
  test("missing file exits 1", async () => {
    expect(await main(["post", "--channel", "C1", "--text", "x", "--file", "/nope.pdf"])).toBe(1);
  });
  test("unknown command exits 1", async () => {
    expect(await main(["shout"])).toBe(1);
  });
});

describe("send", () => {
  const dir = `${import.meta.dir}/../.tmp-send`;
  afterEach(async () => {
    const { rmSync } = await import("node:fs");
    rmSync(dir, { recursive: true, force: true });
  });
  test("parseCalls accepts an array or one object and rejects bad entries", () => {
    expect(parseCalls({ channel: "C1", text: "a" })).toEqual([{ channel: "C1", text: "a" }]);
    expect(parseCalls([{ channel: "U1", text: "b", file: "x.pdf" }])).toEqual([{ channel: "U1", text: "b", file: "x.pdf" }]);
    expect(() => parseCalls([{ channel: "", text: "a" }])).toThrow(/channel/);
    expect(() => parseCalls([{ channel: "C1", text: " " }])).toThrow(/empty/);
    expect(() => parseCalls([{ params: { channel: "C1", text: "a" } }])).toThrow(/channel/);
  });
  test("posts every call in order and skips a missing dm.json", async () => {
    await Bun.write(`${dir}/slack.json`, JSON.stringify([{ channel: "C1", text: "one" }, { channel: "U1", text: "two" }]));
    replies.push(() => json({ ok: true, channel: "C1", ts: "1" }));
    replies.push(() => json({ ok: true, channel: "D1", ts: "2" }));
    expect(await main(["send", "--calls", `${dir}/slack.json`, "--calls", `${dir}/dm.json`])).toBe(0);
    expect(calls.map((c) => JSON.parse(c.init.body as string).text)).toEqual(["one", "two"]);
  });
  test("a malformed file sends nothing", async () => {
    await Bun.write(`${dir}/a.json`, JSON.stringify([{ channel: "C1", text: "ok" }]));
    await Bun.write(`${dir}/b.json`, JSON.stringify([{ channel: "C1" }]));
    expect(await main(["send", "--calls", `${dir}/a.json`, "--calls", `${dir}/b.json`])).toBe(1);
    expect(calls.length).toBe(0);
  });
  test("a Slack failure exits 1", async () => {
    await Bun.write(`${dir}/a.json`, JSON.stringify({ channel: "C1", text: "x" }));
    replies.push(() => json({ ok: false, error: "not_in_channel" }));
    expect(await main(["send", "--calls", `${dir}/a.json`])).toBe(1);
  });
  test("a call with a file uploads it", async () => {
    await Bun.write(`${dir}/deck.pdf`, "%PDF");
    await Bun.write(`${dir}/a.json`, JSON.stringify({ channel: "C1", text: "Full deck attached.", file: `${dir}/deck.pdf` }));
    replies.push(() => json({ ok: true, upload_url: "https://files.slack.com/u", file_id: "F1" }));
    replies.push(() => new Response("OK"));
    replies.push(() => json({ ok: true, files: [{ id: "F1" }] }));
    expect(await main(["send", "--calls", `${dir}/a.json`])).toBe(0);
    expect(JSON.parse(calls[2]!.init.body as string).initial_comment).toBe("Full deck attached.");
  });
  test("a missing attachment in a later call sends nothing at all", async () => {
    await Bun.write(`${dir}/a.json`, JSON.stringify([{ channel: "C1", text: "first" }, { channel: "C1", text: "deck", file: `${dir}/gone.pdf` }]));
    expect(await main(["send", "--calls", `${dir}/a.json`])).toBe(1);
    expect(calls.length).toBe(0);
  });
  test("an empty attachment sends nothing at all", async () => {
    await Bun.write(`${dir}/empty.pdf`, "");
    await Bun.write(`${dir}/a.json`, JSON.stringify([{ channel: "C1", text: "first" }, { channel: "C1", text: "deck", file: `${dir}/empty.pdf` }]));
    expect(await main(["send", "--calls", `${dir}/a.json`])).toBe(1);
    expect(calls.length).toBe(0);
  });
  test("a failed channel post still sends the DM behind it, and exits 1", async () => {
    await Bun.write(`${dir}/slack.json`, JSON.stringify({ channel: "C1", text: "post" }));
    await Bun.write(`${dir}/dm.json`, JSON.stringify({ channel: "U1", text: "note" }));
    replies.push(() => json({ ok: false, error: "is_archived" }));
    replies.push(() => json({ ok: true, channel: "D1", ts: "2" }));
    expect(await main(["send", "--calls", `${dir}/slack.json`, "--calls", `${dir}/dm.json`])).toBe(1);
    expect(calls.map((c) => JSON.parse(c.init.body as string).text)).toEqual(["post", "note"]);
  });
});

describe("half-succeeded replies (ok:true, wrong shape)", () => {
  test("postMessage without ts is incomplete_reply, not a silent success", async () => {
    replies.push(() => json({ ok: true }));
    const e = await postMessage({ channel: "C1", text: "x" }).catch((x) => x);
    expect(e).toBeInstanceOf(SlackError);
    expect(e.code).toBe("incomplete_reply");
    expect(explain(e, "C1")).toMatch(/may have landed/);
  });
  test("getUploadURLExternal without upload_url stops before uploading", async () => {
    replies.push(() => json({ ok: true }));
    const e = await uploadFile({ channel: "C1", bytes: new Uint8Array([1]), filename: "a.pdf" }).catch((x) => x);
    expect(e.code).toBe("incomplete_reply");
    expect(calls.length).toBe(1);
  });
  test("conversations.open without a channel id stops before uploading", async () => {
    replies.push(() => json({ ok: true, channel: {} }));
    const e = await uploadFile({ channel: "U1", bytes: new Uint8Array([1]), filename: "a.pdf" }).catch((x) => x);
    expect(e.code).toBe("incomplete_reply");
    expect(calls.length).toBe(1);
  });
  test("post exits 1 on an incomplete reply", async () => {
    replies.push(() => json({ ok: true }));
    expect(await main(["post", "--channel", "C1", "--text", "x"])).toBe(1);
  });
});
