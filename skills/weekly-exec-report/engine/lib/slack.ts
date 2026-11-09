#!/usr/bin/env bun
/**
 * slack — the one way a Clankers automation talks to Slack.
 *
 * Every message posts as the Clankers Slack app (bot token in SLACK_BOT_TOKEN, or Slack_Token for
 * the environments set up before the name was fixed). No Zapier, no Slack connector, no raw curl
 * in routine prompts: a routine runs one of these commands and reads the exit code.
 *
 *   bun skills/weekly-exec-report/engine/lib/slack.ts post --channel C0123 --text "..." | --text-file headline.txt [--file deck.pdf] [--thread TS]
 *   bun skills/weekly-exec-report/engine/lib/slack.ts dm --user U0123 --text "..." | --text-file note.txt
 *   bun skills/weekly-exec-report/engine/lib/slack.ts send --calls slack.json [--calls dm.json]
 *   bun skills/weekly-exec-report/engine/lib/slack.ts doctor [--channel C0123]
 *
 * `send` posts every message in a calls file an engine wrote: a JSON array (or one object) of
 * { channel, text, file? }, where channel is a C…/G… channel id or a U… user id (DM). Engines stay
 * offline and testable; the routine runs `send` and reads the exit code. A missing file is skipped
 * (an engine deletes dm.json when there is nothing to report), so `--calls dm.json` is always safe.
 *
 * Exit 0 = done (prints "ok <channel> <ts>"). Exit 1 = failed (prints the Slack error and the fix).
 * Never prints the token. Zero dependencies: fetch only.
 */

const API = "https://slack.com/api";

export class SlackError extends Error {
  constructor(
    public method: string,
    public code: string,
    public needed?: string,
  ) {
    super(`${method}: ${code}`);
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchImpl: Fetch = (url, init) => fetch(url, init);
/** Tests swap in a mock. */
export function setFetch(f: Fetch): void {
  fetchImpl = f;
}

export function getToken(env: Record<string, string | undefined> = process.env): string {
  const t = env.SLACK_BOT_TOKEN || env.Slack_Token;
  if (!t) throw new Error("SLACK_BOT_TOKEN is not set: add the Clankers bot token (xoxb-...) to this environment");
  if (!t.startsWith("xoxb-")) throw new SlackError("token", "not_allowed_token_type");
  return t;
}

async function call(method: string, body: Record<string, unknown>, token = getToken()): Promise<any> {
  let res: Response;
  try {
    res = await fetchImpl(`${API}/${method}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new SlackError(method, `network: ${(e as Error).message}`);
  }
  if (res.status === 403 || res.status === 407) throw new SlackError(method, "connect_rejected");
  const j: any = await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }));
  if (!j.ok) throw new SlackError(method, j.error ?? "unknown_error", j.needed);
  const scopes = res.headers?.get?.("x-oauth-scopes");
  if (scopes != null) Object.defineProperty(j, "_scopes", { value: scopes, enumerable: false });
  return j;
}

/** Scopes every Clankers routine needs: post, DM, attach files, check channel membership. */
export const REQUIRED_SCOPES = ["chat:write", "im:write", "files:write", "channels:read", "groups:read"] as const;

/** Form-encoded call (files.getUploadURLExternal only accepts form fields). */
async function callForm(method: string, form: Record<string, string>, token = getToken()): Promise<any> {
  let res: Response;
  try {
    res = await fetchImpl(`${API}/${method}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
    });
  } catch (e) {
    throw new SlackError(method, `network: ${(e as Error).message}`);
  }
  if (res.status === 403 || res.status === 407) throw new SlackError(method, "connect_rejected");
  const j: any = await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }));
  if (!j.ok) throw new SlackError(method, j.error ?? "unknown_error", j.needed);
  return j;
}

export interface PostResult {
  channel: string;
  ts: string;
}

export async function postMessage(o: {
  channel: string;
  text: string;
  blocks?: unknown[];
  threadTs?: string;
  unfurl?: boolean;
}): Promise<PostResult> {
  if (!o.channel) throw new Error("postMessage: channel is required");
  if (!o.text?.trim()) throw new Error("postMessage: text is empty");
  const j = await call("chat.postMessage", {
    channel: o.channel,
    text: o.text,
    ...(o.blocks ? { blocks: o.blocks } : {}),
    ...(o.threadTs ? { thread_ts: o.threadTs } : {}),
    unfurl_links: o.unfurl ?? false,
    unfurl_media: o.unfurl ?? false,
  });
  if (typeof j.channel !== "string" || typeof j.ts !== "string")
    throw new SlackError("chat.postMessage", "incomplete_reply");
  return { channel: j.channel, ts: j.ts };
}

/** DM a user: chat.postMessage to a U… id opens the bot's DM with them. */
export function dm(user: string, text: string): Promise<PostResult> {
  if (!/^[UW]/.test(user)) throw new Error(`dm: "${user}" is not a user id (U…)`);
  return postMessage({ channel: user, text });
}

/** DM channels must be opened first for file uploads; channel ids pass through. */
async function resolveChannel(channel: string): Promise<string> {
  if (!/^[UW]/.test(channel)) return channel;
  const j = await call("conversations.open", { users: channel });
  if (typeof j.channel?.id !== "string") throw new SlackError("conversations.open", "incomplete_reply");
  return j.channel.id;
}

/**
 * One message with the file attached, posted as Clankers:
 * files.getUploadURLExternal → POST the bytes → files.completeUploadExternal.
 */
export async function uploadFile(o: {
  channel: string;
  bytes: Uint8Array;
  filename: string;
  title?: string;
  initialComment?: string;
  threadTs?: string;
}): Promise<PostResult & { fileId: string }> {
  if (!o.bytes.length) throw new Error(`uploadFile: ${o.filename} is empty`);
  const token = getToken();
  const channel = await resolveChannel(o.channel);
  const up = await callForm(
    "files.getUploadURLExternal",
    { filename: o.filename, length: String(o.bytes.length) },
    token,
  );
  if (typeof up.upload_url !== "string" || typeof up.file_id !== "string")
    throw new SlackError("files.getUploadURLExternal", "incomplete_reply");
  let put: Response;
  try {
    put = await fetchImpl(up.upload_url, { method: "POST", body: o.bytes as any });
  } catch (e) {
    throw new SlackError("upload", `network: ${(e as Error).message}`);
  }
  if (put.status === 403 || put.status === 407) throw new SlackError("upload", "connect_rejected");
  if (!put.ok) throw new SlackError("upload", `http_${put.status}`);
  const done = await call(
    "files.completeUploadExternal",
    {
      files: [{ id: up.file_id, title: o.title ?? o.filename }],
      channel_id: channel,
      ...(o.initialComment ? { initial_comment: o.initialComment } : {}),
      ...(o.threadTs ? { thread_ts: o.threadTs } : {}),
    },
    token,
  );
  // completeUploadExternal shares asynchronously; the share ts is on the file when available.
  const f = done.files?.[0] ?? {};
  const shares = f.shares ? Object.values(f.shares).flatMap((s: any) => Object.values(s)) : [];
  const ts = (shares.flat() as any[])[0]?.ts ?? "pending";
  return { channel, ts, fileId: up.file_id };
}

/** One message an engine wants sent. channel = C…/G… id, or U… id for a DM. */
export interface SlackCall {
  channel: string;
  text: string;
  /** Optional path to attach (relative to the working directory). */
  file?: string;
}

export function parseCalls(raw: unknown, source = "calls"): SlackCall[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((c: any, i) => {
    const channel = c?.channel;
    const text = c?.text;
    if (typeof channel !== "string" || !channel) throw new Error(`${source}[${i}]: channel is missing`);
    if (typeof text !== "string" || !text.trim()) throw new Error(`${source}[${i}]: text is empty`);
    if (c.file !== undefined && typeof c.file !== "string") throw new Error(`${source}[${i}]: file must be a path`);
    return { channel, text, ...(c.file ? { file: c.file } : {}) };
  });
}

/** Read an attachment; throws when it is missing or empty, before anything is sent. */
export async function readAttachment(path: string): Promise<Uint8Array> {
  const f = Bun.file(path);
  if (!(await f.exists())) throw new Error(`file ${path} does not exist`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (!bytes.length) throw new Error(`file ${path} is empty`);
  return bytes;
}

/** Post one call: with a file it is one message with the attachment, otherwise a plain post. */
export async function sendCall(c: SlackCall, bytes?: Uint8Array): Promise<PostResult> {
  if (c.file) {
    const b = bytes ?? (await readAttachment(c.file));
    return uploadFile({ channel: c.channel, bytes: b, filename: c.file.split("/").pop()!, initialComment: c.text });
  }
  return postMessage({ channel: c.channel, text: c.text });
}

/** Plain-language fix for a Slack failure. */
export function explain(e: unknown, channel?: string): string {
  if (!(e instanceof SlackError)) return (e as Error)?.message ?? String(e);
  const c = e.code;
  const where = channel ? ` ${channel}` : " the channel";
  if (c === "not_in_channel")
    return `${e.message}. Fix: type /invite @Clankers in${where} (Slack Connect: the client's admin may need to approve the app once).`;
  if (c === "channel_not_found")
    return `${e.message}. Fix: check the channel id${channel ? ` ${channel}` : ""}, and that @Clankers was invited (private and Slack Connect channels are invisible until it is).`;
  if (c === "messages_tab_disabled")
    return `${e.message}. Fix: api.slack.com/apps → Clankers → App Home → enable the Messages Tab and "Allow users to send messages".`;
  if (c === "missing_scope")
    return `${e.message}${e.needed ? ` (needs ${e.needed})` : ""}. Fix: add the scope under OAuth & Permissions, reinstall the app, and update the token in the environment.`;
  if (c === "invalid_auth" || c === "not_authed" || c === "token_revoked" || c === "account_inactive")
    return `${e.message}. Fix: the token is wrong or revoked; paste the current Bot User OAuth Token (xoxb-...) into SLACK_BOT_TOKEN.`;
  if (c === "not_allowed_token_type")
    return `${e.message}. Fix: use the Bot User OAuth Token (starts xoxb-), not a user, app-level or config token.`;
  if (c === "connect_rejected" || c.startsWith("network:"))
    return `${e.message}. Fix: allowlist slack.com and files.slack.com in this environment's network settings.`;
  if (c === "is_archived") return `${e.message}. Fix: the channel is archived; use the client's current channel id.`;
  if (c === "ratelimited") return `${e.message}. Fix: retry in a minute.`;
  if (c === "incomplete_reply")
    return `${e.message}. Slack answered ok but without the expected fields; check the channel before retrying, the message may have landed.`;
  return `${e.message}. See https://api.slack.com/methods/${e.method}#errors`;
}

/** Checks the token, and the channel when given. Returns lines; ok=false on any failure. */
export async function doctor(channel?: string): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  try {
    const a = await call("auth.test", {});
    lines.push(`ok token: team ${a.team} (${a.team_id}), bot user ${a.user} (${a.user_id}), bot ${a.bot_id}`);
    if (a._scopes != null) {
      const have = new Set(String(a._scopes).split(",").map((x: string) => x.trim()).filter(Boolean));
      const missing = REQUIRED_SCOPES.filter((x) => !have.has(x));
      if (missing.length) {
        ok = false;
        lines.push(
          `FAIL scopes: token has ${[...have].join(",") || "none"}; missing ${missing.join(",")}. Fix: api.slack.com/apps → Clankers → OAuth & Permissions → add them → Reinstall to Workspace (the xoxb token stays the same).`,
        );
      } else lines.push(`ok scopes: ${REQUIRED_SCOPES.join(",")}`);
    }
  } catch (e) {
    return { ok: false, lines: [`FAIL token: ${explain(e)}`] };
  }
  if (channel) {
    try {
      if (/^[UW]/.test(channel)) {
        const j = await call("conversations.open", { users: channel });
        lines.push(`ok dm: ${channel} → ${j.channel.id}`);
      } else {
        const j = await callForm("conversations.info", { channel }); // read methods reject JSON bodies (invalid_arguments)
        const ch = j.channel;
        const shared = ch.is_ext_shared ? ", Slack Connect" : "";
        if (ch.is_member) lines.push(`ok channel: #${ch.name} (${channel}${shared}), Clankers is a member`);
        else {
          ok = false;
          lines.push(`FAIL channel: #${ch.name} (${channel}${shared}): Clankers is not a member. Fix: /invite @Clankers in #${ch.name}`);
        }
      }
    } catch (e) {
      ok = false;
      lines.push(`FAIL channel: ${explain(e, channel)}`);
    }
  }
  return { ok, lines };
}

// ---------- CLI ----------

export function parseArgs(argv: string[]): { cmd: string; flags: Record<string, string>; calls: string[] } {
  const [cmd = "", ...rest] = argv;
  const flags: Record<string, string> = {};
  const calls: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith("--")) throw new Error(`unexpected argument "${a}"`);
    const v = rest[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
    if (a === "--calls") calls.push(v);
    else flags[a.slice(2)] = v;
    i++;
  }
  return { cmd, flags, calls };
}

async function readText(flags: Record<string, string>): Promise<string> {
  if (flags["text-file"]) return (await Bun.file(flags["text-file"]).text()).trimEnd();
  if (flags.text !== undefined) return flags.text;
  throw new Error("give --text or --text-file");
}

const USAGE = `usage:
  bun skills/weekly-exec-report/engine/lib/slack.ts post --channel C… (--text "…" | --text-file path) [--file path] [--thread ts]
  bun skills/weekly-exec-report/engine/lib/slack.ts dm --user U… (--text "…" | --text-file path)
  bun skills/weekly-exec-report/engine/lib/slack.ts send --calls file.json [--calls more.json]
  bun skills/weekly-exec-report/engine/lib/slack.ts doctor [--channel C…|U…]`;

export async function main(argv: string[]): Promise<number> {
  let channel: string | undefined;
  try {
    const { cmd, flags, calls } = parseArgs(argv);
    if (cmd === "send") {
      if (!calls.length) throw new Error("give at least one --calls file");
      // Validate every calls file AND read every attachment before sending anything, so a bad
      // input never leaves a half-sent run (a retry would repeat what already went out).
      const batches: Array<[string, Array<[SlackCall, Uint8Array | undefined]>]> = [];
      for (const path of calls) {
        const f = Bun.file(path);
        if (!(await f.exists())) {
          console.log(`skip ${path} (not written this run)`);
          continue;
        }
        const list = parseCalls(JSON.parse(await f.text()), path);
        const withBytes: Array<[SlackCall, Uint8Array | undefined]> = [];
        for (const c of list) withBytes.push([c, c.file ? await readAttachment(c.file) : undefined]);
        batches.push([path, withBytes]);
      }
      // Messages are independent: one failure (say the channel was archived) must not stop the
      // failure DM behind it. Every call is tried; the exit code is 1 if any failed.
      let failed = 0;
      for (const [path, list] of batches)
        for (const [c, bytes] of list) {
          try {
            const r = await sendCall(c, bytes);
            console.log(`ok ${r.channel} ${r.ts} (${path})`);
          } catch (e) {
            failed++;
            console.error(`FAIL ${explain(e, c.channel)} (${path})`);
          }
        }
      return failed ? 1 : 0;
    }
    if (cmd === "doctor") {
      const r = await doctor(flags.channel);
      for (const l of r.lines) console.log(l);
      return r.ok ? 0 : 1;
    }
    if (cmd === "post" || cmd === "dm") {
      channel = cmd === "dm" ? flags.user : flags.channel;
      if (!channel) throw new Error(cmd === "dm" ? "--user is required" : "--channel is required");
      if (cmd === "dm" && !/^[UW]/.test(channel)) throw new Error(`--user "${channel}" is not a user id (U…)`);
      const text = await readText(flags);
      if (flags.file) {
        const bytes = await readAttachment(flags.file).catch((e: Error) => {
          throw new Error(`--${e.message}`);
        });
        const name = flags.file.split("/").pop()!;
        const r = await uploadFile({ channel, bytes, filename: name, initialComment: text, threadTs: flags.thread });
        console.log(`ok ${r.channel} ${r.ts} file ${r.fileId}`);
      } else {
        const r = await postMessage({ channel, text, threadTs: flags.thread });
        console.log(`ok ${r.channel} ${r.ts}`);
      }
      return 0;
    }
    console.error(USAGE);
    return 1;
  } catch (e) {
    console.error(`FAIL ${explain(e, channel)}`);
    return 1;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
