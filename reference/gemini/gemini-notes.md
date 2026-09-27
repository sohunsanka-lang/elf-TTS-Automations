# Gemini API notes

> Freshness: verified 2026-09-04 · method: live-probe · scope: auth, model availability (incl. a video analysed end to end on `gemini-3.5-flash`) and the Files API path used by /creative-brief's visual pass, against this account's key

Only one skill uses Gemini: `/creative-brief`, for the per-video visual analysis
(leg 1, the "what does the winning video actually look like" pass). These are the things that
cost time when they go wrong, because none of them fail in an obvious way.

## Auth

- **Header `x-goog-api-key: <key>`, or `?key=<key>` on the query string.** Both work.
- **`Authorization: Bearer <key>` does NOT work** — it returns
  `401 "Expected OAuth 2 access token, login cookie or other valid authentication credential"`,
  which reads like a bad key rather than a wrong scheme. The engine uses the query-string form.
- Base URL `https://generativelanguage.googleapis.com`. Key check:
  `curl -H "x-goog-api-key: $GEMINI_API_KEY" "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1"`

## Model ids

**`gemini-3.5-flash` is the skill default** (set 2026-09-04). Verified callable on this account for
all three things the visual pass needs: plain `generateContent`, structured output via
`responseSchema`, and a real mp4 analysed through the Files API. 1M input tokens, 65k output.

**Why pinned rather than `gemini-flash-latest`:** the alias silently follows whatever Google
promotes, so two runs a month apart can be analysed by different models and are then not comparable
— which matters here, because the brief's whole claim is that its lighting and pacing notes are
measured. Pinning costs one thing: a pin eventually retires, and the failure looks like the one
below. `gemini-flash-latest` is the safe fallback the day that happens.

**Do NOT use a 2.5 id.** `gemini-2.5-flash` and `gemini-2.5-pro` both return

```
404  This model models/gemini-2.5-flash is no longer available to new users. Please update...
```

on a recently issued key — **while still appearing in `GET /v1beta/models`**. That is the trap worth
remembering: a model in the catalogue is not a model your key may call, and the only proof is a
`generateContent` call. Check a new id that way before pinning it anywhere.

## Files API

The visual pass uploads each winning video and analyses it:

| Step | Call |
|---|---|
| Start a resumable upload | `POST /upload/v1beta/files?key=…` — the response's `x-goog-upload-url` header is the destination |
| Finish it | `POST` to that url with `X-Goog-Upload-Command: upload, finalize` |
| Poll until ready | `GET /v1beta/files/{name}` until state is `ACTIVE` — a file is not usable the instant it uploads |
| Analyse | `POST /v1beta/models/{model}:generateContent?key=…` |
| Clean up | `DELETE /v1beta/files/{name}` |

## The download step fails more than you would expect

The videos come from TikTok via `yt-dlp`, and **some fail while `yt-dlp` exits 0** — it reports
success and writes no file. A real run on 2026-09-04 got 7 of 10 winners; the other three failed
this way. The engine checks that the file exists rather than trusting the exit code, so the run
continues and reports `7/10 visual-analyzed`.

**Roughly 70% coverage is normal**, not a broken install. What it does mean is that a brief's
lighting, framing and pacing notes rest on the videos that made it through — if coverage drops far
below that, say so in the brief rather than generalising from two videos.
