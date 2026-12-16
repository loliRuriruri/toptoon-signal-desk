import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PUBLIC_ORIGIN = "https://toptoon-signal-desk.pages.dev";
const specs = Object.freeze({
  "data/characters.js": ["TOPTOON_DATA", "generated_at", true],
  "data/official-signals.js": ["TOPTOON_OFFICIAL_SIGNALS", "generated_at"],
  "data/validation.js": ["TOPTOON_VALIDATION", "generated_at"],
  "data/stats.js": ["TOPTOON_STATS", "captured_at"],
});
const dataPaths = Object.keys(specs);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function htmlVersion(bytes) {
  const html = Buffer.from(bytes).toString("utf8");
  if (!/^\s*<!doctype html>/i.test(html) || !html.includes("TOPTOON CHAT TRACKER")) {
    throw new Error("index.html: missing expected public HTML marker");
  }
  const references = [...html.matchAll(/<script\b[^>]*\bsrc="(data\/[^"?]+\.js)\?v=([a-f0-9]{12})"[^>]*>/g)];
  const versions = new Set(references.map(m => m[2]));
  if (versions.size !== 1 || dataPaths.some(path => references.filter(m => m[1] === path).length !== 1)) {
    throw new Error("index.html: missing or inconsistent asset fingerprint");
  }
  return versions.values().next().value;
}

function payloadTime(path, bytes) {
  const [symbol, field, trailer] = specs[path];
  const source = Buffer.from(bytes).toString("utf8");
  const suffix = trailer ? "(?:\\s*document\\.documentElement\\.dataset\\.dataReady=['\"]true['\"];)?\\s*$" : "\\s*$";
  const match = source.match(new RegExp("^\\s*window\\." + symbol + "\\s*=\\s*(\\{[\\s\\S]*\\});" + suffix));
  if (!match) throw new Error(path + ": unexpected JS payload shape");
  let value;
  try { value = JSON.parse(match[1]); } catch { throw new Error(path + ": invalid JSON payload"); }
  const stamp = value[field];
  if (typeof stamp !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(stamp) || !Number.isFinite(Date.parse(stamp))) {
    throw new Error(path + ": invalid " + field + " timestamp");
  }
  return stamp;
}

export async function createManifest(read) {
  const index = await read("index.html");
  const version = htmlVersion(index);
  const files = { "index.html": { sha256: sha(index) } };
  for (const path of dataPaths) {
    const bytes = await read(path);
    files[path] = { sha256: sha(bytes), timestamp: payloadTime(path, bytes) };
  }
  return { version, files };
}

async function requestBytes(fetchImpl, url, path, type, timeoutMs) {
  let response;
  try {
    response = await fetchImpl(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "Cache-Control": "no-cache" },
    });
  } catch { throw new Error(path + ": request failed or timed out"); }
  if (!response.ok) throw new Error(path + ": HTTP " + response.status);
  if (!type.test(response.headers.get("content-type") || "")) throw new Error(path + ": unexpected Content-Type");
  try { return Buffer.from(await response.arrayBuffer()); }
  catch { throw new Error(path + ": response body failed or timed out"); }
}

export async function verifyDeployment(manifest, {
  origin = PUBLIC_ORIGIN, fetchImpl = fetch, delays = [0, 3000, 6000, 12000, 24000, 36000],
  sleep = pause, timeoutMs = 10000,
} = {}) {
  if (origin !== PUBLIC_ORIGIN) throw new Error("Unexpected production origin");
  if (!delays.length || delays.length > 8 || delays.some(ms => !Number.isInteger(ms) || ms < 0 || ms > 60000)) {
    throw new Error("Invalid bounded retry schedule");
  }
  let reason = "";
  const pathUrl = (path, attempt) => {
    const url = new URL(path === "index.html" ? "/" : "/" + path, origin);
    url.searchParams.set("v", manifest.version);
    url.searchParams.set("audit", String(attempt));
    return url.href;
  };
  for (const [i, delay] of delays.entries()) {
    if (delay) await sleep(delay);
    const attempt = i + 1;
    try {
      const html = await requestBytes(fetchImpl, pathUrl("index.html", attempt), "index.html", /^text\/html\b/i, timeoutMs);
      if (htmlVersion(html) !== manifest.version) throw new Error("index.html: fingerprint mismatch");
      if (sha(html) !== manifest.files["index.html"].sha256) throw new Error("index.html: SHA-256 mismatch");
      await Promise.all(dataPaths.map(async path => {
        const bytes = await requestBytes(fetchImpl, pathUrl(path, attempt), path, /^(?:application|text)\/(?:x-)?javascript\b/i, timeoutMs);
        if (payloadTime(path, bytes) !== manifest.files[path].timestamp) throw new Error(path + ": timestamp mismatch");
        if (sha(bytes) !== manifest.files[path].sha256) throw new Error(path + ": SHA-256 mismatch");
      }));
      return { ...manifest, attempt };
    } catch (error) { reason = error.message; }
  }
  throw new Error("Production not verified after " + delays.length + " attempts: " + reason);
}


export async function guardAgainstRollback(manifest, { origin = PUBLIC_ORIGIN, fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  if (origin !== PUBLIC_ORIGIN) throw new Error("Unexpected production origin");
  const audit = randomUUID();
  await Promise.all(dataPaths.map(async path => {
    const url = new URL("/" + path, origin);
    url.searchParams.set("audit", audit);
    const bytes = await requestBytes(fetchImpl, url.href, path, /^(?:application|text)\/(?:x-)?javascript\b/i, timeoutMs);
    const live = payloadTime(path, bytes);
    const next = manifest.files[path];
    if (Date.parse(live) > Date.parse(next.timestamp)) throw new Error(path + ": current production snapshot is newer; refusing rollback");
    if (Date.parse(live) === Date.parse(next.timestamp) && sha(bytes) !== next.sha256) {
      throw new Error(path + ": same-timestamp production snapshot has different SHA-256; refusing overwrite");
    }
  }));
}

const here = fileURLToPath(new URL("../dist-public/", import.meta.url));
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const mode = process.argv.slice(2).join(" ");
    if (!["--local-only", "--preflight-production", "--production"].includes(mode)) throw new Error("Expected --local-only, --preflight-production, or --production");
    const manifest = await createManifest(path => readFile(join(here, path)));
    if (mode === "--preflight-production") await guardAgainstRollback(manifest);
    const result = mode === "--production" ? await verifyDeployment(manifest) : manifest;
    console.log(JSON.stringify({ mode, ...result }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
