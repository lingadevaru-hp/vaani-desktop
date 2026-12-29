# Vaani

**Vaani — voice to polished text, anywhere on Windows.**

Press a hotkey, speak in Kannada, Hindi, English or Hinglish, and Vaani turns what you said into a clean, ready-to-send message at your cursor — in WhatsApp, Gmail, Slack, Notepad, a browser, anywhere.

Built by forking and rebranding [OpenTypeless](https://github.com/tover0314-w/opentypeless) (MIT), and pointing its default brain at a free Cloudflare Workers AI proxy (**Vaani Brain**): Whisper large-v3-turbo for speech, Llama 3.3 70B for rewriting.

## What it does

- **Voice typing** — press `Ctrl+Alt+Q`, speak, press again. The transcript is polished by the LLM and pasted where your cursor is.
- **Voice edit** — select text (or use the last text Vaani wrote), press `Ctrl+Alt+E`, say "make it funnier" / "make it shorter" / "translate to English". The text is rewritten in place.
- **Any app** — the floating capsule does not steal focus; text is inserted with clipboard paste (or SendInput).
- **Ask mode** — one-shot voice question, answer shown in a small window.
- **No API key needed** — defaults point to `https://vaani-brain.thoshan.workers.dev/v1` with the shared key `vaani-free`. You can switch to your own provider (OpenAI, Groq, Gemini, Ollama, custom OpenAI-compatible) in Settings.
- Tray icon, auto-start, history, dictionary, scenes, translation — inherited from OpenTypeless.

## Install (Windows 10/11)

1. Download `Vaani_0.1.0_x64-setup.exe` from [Releases](https://github.com/lingadevaru-hp/vaani-desktop/releases/latest).
2. Run it. The installer is not code-signed, so SmartScreen warns: **More info → Run anyway**.
3. On first run the default brain (Vaani Brain) is already configured. Grant microphone access.
4. Press `Ctrl+Alt+Q`, say what you want to send, press `Ctrl+Alt+Q` again.

## Brain (Cloudflare Worker)

The worker lives in this repo under `worker/` (deployed to Cloudflare Workers with the AI binding):

| Route | What it does |
|---|---|
| `POST /v1/audio/transcriptions` | OpenAI-compatible multipart upload → Workers AI `@cf/openai/whisper-large-v3-turbo` |
| `POST /v1/chat/completions` | OpenAI-compatible chat (streaming SSE supported) → `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |
| `GET /v1/models` | lists the two models |

Auth: `Authorization: Bearer vaani-free` (change `VAANI_KEY` in `worker/wrangler.toml` to rotate).

Cloudflare Workers AI free plan: 10,000 neurons/day (resets 00:00 UTC). A typical dictation uses a handful of neurons.

## Build

Requires Node 20+, Rust 1.90+, Tauri CLI 2 (installed via npm).

```bash
npm ci
npm run build          # frontend (tsc + vite)
npx tauri build --bundles nsis   # Windows installer
```

GitHub Actions builds the Windows installer on `windows-latest` — see `.github/workflows/build-windows.yml` (run it from the Actions tab, or push a `v*` tag).

## Credit / license

- Upstream: [tover0314-w/opentypeless](https://github.com/tover0314-w/opentypeless), MIT License.
- This fork: MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
