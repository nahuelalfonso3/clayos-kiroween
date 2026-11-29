---
inclusion: always
---

# ClayOS — security, privacy and submission rules

## Secrets
- Never put API keys in code, tests, fixtures, logs or commits. Read them from environment variables (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL`) set in Vercel and in a local `.env`.
- `.env` and `.env.*` are in `.gitignore`; only `.env.example` (no values) is committed.
- The browser never talks to the AI provider. Only `src/pages/api/*` does.
- A hard spend limit is set in the Anthropic Console, so a public link can never drain the API credit.

## Endpoints
- Validate input with Zod, cap request size, reject unknown fields.
- Simple per-IP rate limit so the public demo cannot burn the API credit.
- Errors return a typed code and a friendly message; never echo stack traces or keys.

## AI-written pieces and sync
- Generated pieces never run in the main page: only in a sandboxed iframe with no network, no same-origin access and no store access. They can be removed in one click.
- Sync stores only ciphertext. Keys never leave the user's devices; pairing happens by QR.

## Privacy (local-first)
- Everything about the user lives on the device (IndexedDB). No accounts, no tracking, no analytics.
- Send the AI the minimum: genomes, aggregated fitness numbers and the request text. Never raw events, names or messages.
- The user can see, edit and delete everything learned.

## Judging access
- The live app must stay free, without login and working until January 29, 2027. Rate limits must never block the cached demo path.

## Repository and submission
- Keep `/.kiro` at the root of the public repo. **Never add `.kiro` or its subfolders to `.gitignore`.**
- The repo is public with an OSI-approved license (MIT) visible at the root.
- Only assets we have rights to: Google Fonts (OFL), our own icons and illustrations. No third-party trademarks, logos or copyrighted music, in the app or the video.
