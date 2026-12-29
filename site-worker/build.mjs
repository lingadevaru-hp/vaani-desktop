// Builds site-worker/index.js from ../website (the launch page) and worker.js.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, "..", "website");
const read = (f) => readFileSync(join(site, f), "utf8");

const assets = {
  __SITE_HTML__: read("index.html"),
  __SITE_CSS__: read("style.css"),
  __SITE_JS__: read("launch.js"),
  __SITE_SVG__: read("vaani.svg"),
  __PRIVACY_HTML__: read("privacy.html"),
  __TERMS_HTML__: read("terms.html"),
  __OG_PNG__: readFileSync(join(site, "og.png")).toString("base64"),
};

let src = readFileSync(join(here, "worker.js"), "utf8");
for (const [token, value] of Object.entries(assets)) {
  src = src.split('"' + token + '"').join(JSON.stringify(value));
}
writeFileSync(join(here, "index.js"), src);
console.log("site-worker/index.js built (" + src.length + " bytes)");
