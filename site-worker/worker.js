const FAVICON_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop stop-color='#5b4bff'/><stop offset='1' stop-color='#00c2a8'/></linearGradient></defs><rect width='64' height='64' rx='14' fill='url(#g)'/><text x='22' y='45' font-family='Arial,Helvetica,sans-serif' font-size='38' font-weight='700' fill='white' text-anchor='middle'>V</text><rect x='42' y='25' width='4' height='14' rx='2' fill='white'/><rect x='49' y='19' width='4' height='26' rx='2' fill='white'/><rect x='56' y='28' width='4' height='8' rx='2' fill='white'/></svg>";
const SITE_CSS = "__SITE_CSS__";
const SITE_JS = "__SITE_JS__";
const SITE_SVG = "__SITE_SVG__";
const OG_PNG_B64 = "__OG_PNG__";
const PRIVACY_HTML = "__PRIVACY_HTML__";
const TERMS_HTML = "__TERMS_HTML__";
const HTML = "__SITE_HTML__";

const BRAIN_ORIGIN = "https://vaani-brain.thoshan.workers.dev";
const UPLOAD_KEY = "38f5427e2f714e56f9af8e2028a15d3f";

async function readManifest(env) {
  const obj = await env.DOWNLOADS.get("manifest.json");
  if (!obj) return {};
  try { return JSON.parse(await obj.text()); } catch { return {}; }
}

async function handleUpload(request, env, url) {
  const key = url.searchParams.get("key") || "";
  const expected = (env && env.UPLOAD_KEY) || UPLOAD_KEY;
  if (!expected || key !== expected) return new Response("forbidden", { status: 403 });
  const name = (url.searchParams.get("name") || "").replace(/[^A-Za-z0-9._-]/g, "");
  if (!name) return new Response("name required", { status: 400 });
  if (!request.body) return new Response("body required", { status: 400 });

  await env.DOWNLOADS.put("files/" + name, request.body, {
    httpMetadata: { contentType: "application/octet-stream" },
  });
  const head = await env.DOWNLOADS.head("files/" + name);
  const size = head ? head.size : 0;
  const kind = /\.exe$/i.test(name) ? "windows" : /\.AppImage$/i.test(name) ? "linux" : null;

  const manifest = await readManifest(env);
  if (kind) manifest[kind] = { name, size, uploadedAt: new Date().toISOString() };
  await env.DOWNLOADS.put("manifest.json", JSON.stringify(manifest), {
    httpMetadata: { contentType: "application/json" },
  });

  // Keep the bucket clean: once a new build of a kind is in, drop the older ones.
  const removed = [];
  if (kind) {
    try {
      const keep = new Set([name, name + ".sig"]);
      const list = await env.DOWNLOADS.list({ prefix: "files/", limit: 200 });
      for (const obj of list.objects || []) {
        const f = obj.key.slice("files/".length);
        const sameKind = kind === "windows" ? /\.exe(\.sig)?$/i.test(f) : /\.AppImage(\.sig)?$/i.test(f);
        if (sameKind && !keep.has(f)) {
          await env.DOWNLOADS.delete(obj.key);
          removed.push(f);
        }
      }
    } catch (e) { /* cleanup is best effort */ }
  }
  return json({ ok: true, kind, name, size, removed });
}

async function handleCleanup(env, url) {
  const key = url.searchParams.get("key") || "";
  const expected = (env && env.UPLOAD_KEY) || UPLOAD_KEY;
  if (!expected || key !== expected) return new Response("forbidden", { status: 403 });
  const m = await readManifest(env);
  const keep = new Set();
  for (const k of ["windows", "linux"]) {
    if (m[k] && m[k].name) { keep.add(m[k].name); keep.add(m[k].name + ".sig"); }
  }
  const list = await env.DOWNLOADS.list({ prefix: "files/", limit: 200 });
  const removed = [];
  for (const obj of list.objects || []) {
    const f = obj.key.slice("files/".length);
    if (!keep.has(f)) { await env.DOWNLOADS.delete(obj.key); removed.push(f); }
  }
  return json({ ok: true, kept: [...keep], removed });
}

async function downloadsJson(env) {
  const m = await readManifest(env);
  return json({
    windows: m.windows ? { name: m.windows.name, size: m.windows.size, url: "/download/windows" } : null,
    linux: m.linux ? { name: m.linux.name, size: m.linux.size, url: "/download/linux" } : null,
  });
}

async function serveDownload(env, kind) {
  const m = await readManifest(env);
  const entry = m[kind];
  if (!entry) return new Response("No " + kind + " build published yet.", { status: 404 });
  const obj = await env.DOWNLOADS.get("files/" + entry.name);
  if (!obj) return new Response("File missing.", { status: 404 });
  const headers = new Headers();
  headers.set("content-type", "application/octet-stream");
  headers.set("content-disposition", 'attachment; filename="' + entry.name.replace(/"/g, "") + '"');
  headers.set("content-length", String(obj.size));
  headers.set("cache-control", "public, max-age=300");
  return new Response(obj.body, { status: 200, headers });
}


async function handleSync(env, url) {
  const key = url.searchParams.get("key") || "";
  const expected = (env && env.UPLOAD_KEY) || UPLOAD_KEY;
  if (!expected || key !== expected) return new Response("forbidden", { status: 403 });
  const gh = env.GH_TOKEN || "";
  if (!gh) return new Response("no gh token", { status: 500 });
  const kind = url.searchParams.get("kind") === "linux" ? "linux" : "windows";
  const h = { authorization: "Bearer " + gh, "user-agent": "vaani-sync", accept: "application/vnd.github+json" };
  const relRes = await fetch("https://api.github.com/repos/lingadevaru-hp/vaani-desktop/releases/latest", { headers: h });
  if (!relRes.ok) return new Response("release lookup " + relRes.status, { status: 502 });
  const rel = await relRes.json();
  const assets = rel.assets || [];
  const asset = kind === "linux"
    ? assets.find((a) => /\.AppImage$/i.test(a.name))
    : assets.find((a) => /setup\.exe$/i.test(a.name));
  if (!asset) return new Response("no " + kind + " asset in latest release", { status: 404 });

  const dl = await fetch(asset.url, {
    headers: { authorization: "Bearer " + gh, "user-agent": "vaani-sync", accept: "application/octet-stream" },
  });
  if (!dl.ok) return new Response("download failed " + dl.status, { status: 502 });
  await env.DOWNLOADS.put("files/" + asset.name, dl.body, {
    httpMetadata: { contentType: "application/octet-stream" },
  });
  const head = await env.DOWNLOADS.head("files/" + asset.name);
  const manifest = await readManifest(env);
  manifest[kind] = { name: asset.name, size: head ? head.size : asset.size, uploadedAt: new Date().toISOString() };
  await env.DOWNLOADS.put("manifest.json", JSON.stringify(manifest), {
    httpMetadata: { contentType: "application/json" },
  });
  return json({ ok: true, kind, name: asset.name, size: manifest[kind].size });
}


async function updatesManifest(env) {
  const m = await readManifest(env);
  const platforms = {};
  for (const kind of ["windows", "linux"]) {
    const e = m[kind];
    if (!e) continue;
    const sigObj = await env.DOWNLOADS.get("files/" + e.name + ".sig");
    if (!sigObj) continue;
    const sig = (await sigObj.text()).trim();
    const platform = kind === "windows" ? "windows-x86_64" : "linux-x86_64";
    platforms[platform] = { signature: sig, url: "https://vaani.lingadevaru.net/download/" + kind };
  }
  const any = m.windows || m.linux;
  if (!any) return json({ error: "no releases" }, 404);
  const ver = (String(any.name).match(/_([0-9]+\.[0-9]+\.[0-9]+)/) || [])[1] || "0.0.0";
  return json({
    version: ver,
    notes: "Vaani " + ver,
    pub_date: any.uploadedAt || new Date().toISOString(),
    platforms,
  });
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/upload" && request.method === "PUT") return handleUpload(request, env, url);
    if (url.pathname === "/cleanup") return handleCleanup(env, url);
    if (url.pathname === "/sync") return handleSync(env, url);
    if (url.pathname.startsWith("/v1/")) {
      const headers = new Headers(request.headers);
      headers.delete("host");
      return fetch(BRAIN_ORIGIN + url.pathname + url.search, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      });
    }
    if (url.pathname === "/style.css") return new Response(SITE_CSS, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300" } });
    if (url.pathname === "/launch.js") return new Response(SITE_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" } });
    if (url.pathname === "/vaani.svg") return new Response(SITE_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    if (url.pathname === "/og.png") {
      const bin = atob(OG_PNG_B64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    }
    if (url.pathname === "/en/download") return Response.redirect(url.origin + "/download/windows", 302);
    if (url.pathname === "/en/privacy") return new Response(PRIVACY_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/en/terms") return new Response(TERMS_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/en" || url.pathname === "/en/") return Response.redirect(url.origin + "/", 302);
    if (url.pathname === "/updates/latest.json") return updatesManifest(env);
    if (url.pathname === "/api/downloads") return downloadsJson(env);
    if (url.pathname === "/download/windows") return serveDownload(env, "windows");
    if (url.pathname === "/download/linux") return serveDownload(env, "linux");
    if (url.pathname === "/favicon.ico" || url.pathname === "/favicon.svg") return new Response(FAVICON_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    if (url.pathname === "/download") return Response.redirect(url.origin + "/download/windows", 302);
    return new Response(HTML, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  },
};
