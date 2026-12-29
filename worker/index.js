// Vaani Brain — a tiny OpenAI-compatible proxy over Cloudflare Workers AI.
// POST /v1/audio/transcriptions  (multipart: file, model, language)
// POST /v1/chat/completions      (JSON: messages, temperature, max_tokens, stream)
// GET  /v1/models, GET /health

const WHISPER = "@cf/openai/whisper-large-v3-turbo";
const CHAT = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};


function toBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...CORS },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    const expected = env.VAANI_KEY || "";
    if (expected) {
      const got = (request.headers.get("authorization") || "")
        .replace(/^Bearer\s+/i, "")
        .trim();
      if (got !== expected) return json({ error: { message: "Invalid API key" } }, 401);
    }

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "vaani-brain", stt: WHISPER, chat: CHAT });
    }

    if (url.pathname === "/v1/models") {
      return json({
        object: "list",
        data: [
          { id: CHAT, object: "model", owned_by: "cloudflare" },
          { id: WHISPER, object: "model", owned_by: "cloudflare" },
        ],
      });
    }

    if (url.pathname === "/v1/audio/transcriptions" && request.method === "POST") {
      try {
        const form = await request.formData();
        const file = form.get("file");
        if (!file || typeof file === "string") {
          return json({ error: { message: "file is required" } }, 400);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!bytes.byteLength) return json({ error: { message: "empty audio" } }, 400);

        const input = { audio: toBase64(bytes) };
        const lang = String(form.get("language") || "").trim();
        if (lang && lang !== "multi" && lang !== "auto") input.language = lang;

        const r = await env.AI.run(WHISPER, input);
        return json({ text: String(r.text || "").trim() });
      } catch (e) {
        return json({ error: { message: String(e && e.message ? e.message : e) } }, 500);
      }
    }

    if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: { message: "invalid JSON body" } }, 400);
      }

      const messages = Array.isArray(body.messages) ? body.messages : [];
      const max_tokens = Math.min(Number(body.max_tokens) || 700, 2048);
      const temperature = Number.isFinite(Number(body.temperature))
        ? Number(body.temperature)
        : 0.3;
      const stream = body.stream === true;
      const id = "chatcmpl-" + crypto.randomUUID();
      const created = Math.floor(Date.now() / 1000);
      const model = body.model || CHAT;

      if (stream) {
        try {
          const upstream = await env.AI.run(CHAT, {
            messages,
            temperature,
            max_tokens,
            stream: true,
          });
          const reader = upstream.getReader();
          const decoder = new TextDecoder();
          const encoder = new TextEncoder();
          let buffer = "";

          const out = new ReadableStream({
            async pull(controller) {
              for (;;) {
                const { value, done } = await reader.read();
                if (done) {
                  controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                  controller.close();
                  return;
                }
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";
                let wrote = false;
                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith("data:")) continue;
                  const payload = trimmed.slice(5).trim();
                  if (!payload || payload === "[DONE]") continue;
                  let text = "";
                  try {
                    const j = JSON.parse(payload);
                    text = j.response ?? j.choices?.[0]?.delta?.content ?? "";
                  } catch {
                    continue;
                  }
                  if (!text) continue;
                  const chunk = {
                    id,
                    object: "chat.completion.chunk",
                    created,
                    model,
                    choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
                  };
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
                  wrote = true;
                }
                if (wrote) return;
              }
            },
          });

          return new Response(out, {
            headers: {
              "content-type": "text/event-stream",
              "cache-control": "no-cache",
              ...CORS,
            },
          });
        } catch (e) {
          return json({ error: { message: String(e && e.message ? e.message : e) } }, 500);
        }
      }

      try {
        const r = await env.AI.run(CHAT, { messages, temperature, max_tokens });
        const content = r.response ?? r.choices?.[0]?.message?.content ?? "";
        return json({
          id,
          object: "chat.completion",
          created,
          model,
          choices: [
            { index: 0, message: { role: "assistant", content }, finish_reason: "stop" },
          ],
          usage: r.usage || {},
        });
      } catch (e) {
        return json({ error: { message: String(e && e.message ? e.message : e) } }, 500);
      }
    }

    return json({ error: { message: "Not found" } }, 404);
  },
};
