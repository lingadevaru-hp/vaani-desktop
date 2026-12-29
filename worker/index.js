// Vaani Brain — OpenAI-compatible proxy over Sarvam AI.
// POST /v1/audio/transcriptions  (multipart: file, model, language, mode)
// POST /v1/chat/completions      (JSON: messages, temperature, max_tokens, stream)
// POST /v1/audio/speech          (JSON: input, language_code, speaker)
// GET  /v1/models, GET /health

const SARVAM_BASE = "https://api.sarvam.ai";
const CHAT_MODEL = "sarvam-105b-conversations";
const STT_MODEL = "saaras:v4";
const TTS_MODEL = "bulbul:v4-flash";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...CORS },
  });

function pickChatModel(requested) {
  const m = String(requested || "").trim();
  if (!m) return CHAT_MODEL;
  if (m.startsWith("sarvam-")) return m;
  if (m === CHAT_MODEL || m === "sarvam-105b") return m;
  return CHAT_MODEL;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    const expected = env.VAANI_KEY || "";
    if (expected) {
      const got = (request.headers.get("authorization") || "")
        .replace(/^Bearer\s+/i, "")
        .trim();
      const queryKey = (url.searchParams.get("key") || "").trim();
      if (got !== expected && queryKey !== expected) {
        return json({ error: { message: "Invalid API key" } }, 401);
      }
    }

    const sarvamKey = env.SARVAM_API_KEY || "";
    if (!sarvamKey) return json({ error: { message: "Brain is not configured" } }, 500);

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "vaani-brain", stt: STT_MODEL, chat: CHAT_MODEL, tts: TTS_MODEL });
    }

    if (url.pathname === "/v1/models") {
      return json({
        object: "list",
        data: [
          { id: CHAT_MODEL, object: "model", owned_by: "sarvam" },
          { id: STT_MODEL, object: "model", owned_by: "sarvam" },
          { id: TTS_MODEL, object: "model", owned_by: "sarvam" },
        ],
      });
    }

    if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: { message: "invalid json" } }, 400); }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const stream = body.stream === true;
      const payload = {
        model: pickChatModel(body.model),
        messages,
        temperature: Number.isFinite(Number(body.temperature)) ? Number(body.temperature) : 0.3,
        max_tokens: Math.min(Number(body.max_tokens) || 700, 4096),
      };
      if (stream) payload.stream = true;

      const r = await fetch(SARVAM_BASE + "/v2/chat/completions", {
        method: "POST",
        headers: { "api-subscription-key": sarvamKey, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const t = await r.text();
        return json({ error: { message: "Sarvam error " + r.status + ": " + t.slice(0, 300) } }, r.status);
      }
      if (stream) {
        return new Response(r.body, {
          status: 200,
          headers: { "content-type": "text/event-stream", "cache-control": "no-cache", ...CORS },
        });
      }
      const d = await r.json();
      return json({
        id: d.id || "chatcmpl-" + crypto.randomUUID(),
        object: "chat.completion",
        created: d.created || Math.floor(Date.now() / 1000),
        model: d.model || payload.model,
        choices: d.choices || [],
        usage: d.usage || {},
      });
    }

    if (url.pathname === "/v1/audio/transcriptions" && request.method === "POST") {
      let form;
      try { form = await request.formData(); } catch { return json({ error: { message: "multipart body required" } }, 400); }
      const file = form.get("file");
      if (!file) return json({ error: { message: "file is required" } }, 400);

      const language = String(form.get("language") || "").trim();
      const mode = String(form.get("mode") || "transcribe").trim() || "transcribe";

      const fd = new FormData();
      fd.append("file", file, file.name || "audio.webm");
      fd.append("model", STT_MODEL);
      fd.append("mode", mode);
      if (language && !["auto", "multi", "unknown"].includes(language.toLowerCase())) {
        fd.append("language_code", language);
      }

      const r = await fetch(SARVAM_BASE + "/speech-to-text", {
        method: "POST",
        headers: { "api-subscription-key": sarvamKey },
        body: fd,
      });
      if (!r.ok) {
        const t = await r.text();
        return json({ error: { message: "Sarvam error " + r.status + ": " + t.slice(0, 300) } }, r.status);
      }
      const d = await r.json();
      return json({ text: String(d.transcript || "").trim(), language: d.language_code || null });
    }

    if (url.pathname === "/v1/audio/speech" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: { message: "invalid json" } }, 400); }
      const text = String(body.input || body.text || "").trim();
      if (!text) return json({ error: { message: "input is required" } }, 400);

      const payload = {
        text: text.slice(0, 2500),
        language_code: body.language_code || "en-IN",
        speaker: body.speaker || "shubh_enhi_ads",
        model: TTS_MODEL,
        output_audio_codec: "wav",
      };
      const r = await fetch(SARVAM_BASE + "/text-to-speech", {
        method: "POST",
        headers: { "api-subscription-key": sarvamKey, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const t = await r.text();
        return json({ error: { message: "Sarvam error " + r.status + ": " + t.slice(0, 300) } }, r.status);
      }
      const d = await r.json();
      const b64 = (d.audios || [])[0] || "";
      if (!b64) return json({ error: { message: "no audio returned" } }, 502);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "content-type": "audio/wav", ...CORS } });
    }

    return json({ error: { message: "Not found" } }, 404);
  },
};
