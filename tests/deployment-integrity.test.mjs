import test from "node:test";
import assert from "node:assert/strict";
import { createManifest, verifyDeployment } from "../scripts/check-public-deployment.mjs";

const fingerprint = "0123456789ab";
const stamp = "2026-12-16T05:53:34.455Z";
const origin = "https://toptoon-signal-desk.pages.dev";
const js = (key, field, time = stamp, more = "") =>
  "window." + key + " = " + JSON.stringify({ [field]: time }) + ";" + more + "\n";
const files = () => ({
  "index.html": '<!doctype html><title>TOPTOON CHAT TRACKER</title>\n' +
    ["characters", "official-signals", "validation", "stats"].map(n => '<script src="data/' + n +
      '.js?v=' + fingerprint + '" defer></script>').join("\n"),
  "data/characters.js": js("TOPTOON_DATA", "generated_at", stamp, "document.documentElement.dataset.dataReady='true';"),
  "data/official-signals.js": js("TOPTOON_OFFICIAL_SIGNALS", "generated_at"),
  "data/validation.js": js("TOPTOON_VALIDATION", "generated_at"),
  "data/stats.js": js("TOPTOON_STATS", "captured_at"),
});
const read = obj => async name => Buffer.from(obj[name]);
const mockFetch = (obj, options = {}) => async rawUrl => {
  const captured = new URL(rawUrl);
  const pathname = captured.pathname === "/" ? "index.html" : captured.pathname.slice(1);
  const isHtml = pathname === "index.html" || options.htmlFallback === pathname;
  return new Response(options.htmlFallback === pathname ? obj["index.html"] : obj[pathname], {
    status: options.status || 200,
    headers: { "Content-Type": isHtml ? "text/html" : "application/javascript" },
  });
};
test("public manifest binds the HTML version, URL, and JS timestamp and SHA", async () => {
  const f = files(), manifest = await createManifest(read(f));
  const result = await verifyDeployment(manifest, { origin, fetchImpl: mockFetch(f), delays: [0] });
  assert.equal(result.version, fingerprint);
  assert.equal(result.files["data/characters.js"].timestamp, stamp);
  assert.match(result.files["index.html"].sha256, /^[a-f0-9]{64}$/);
});
test("rejects stale timestamp, same-time payload mismatch, and SPA fallback", async () => {
  const f = files(), manifest = await createManifest(read(f));
  const old = js("TOPTOON_DATA", "generated_at", "2026-12-15T05:53:34.455Z");
  await assert.rejects(verifyDeployment(manifest, { origin, fetchImpl: mockFetch({ ...f, "data/characters.js": old }), delays: [0] }), /timestamp/i);
  await assert.rejects(verifyDeployment(manifest, { origin, fetchImpl: mockFetch({ ...f, "data/characters.js": f["data/characters.js"] + " " }), delays: [0] }), /SHA/i);
  await assert.rejects(verifyDeployment(manifest, { origin, fetchImpl: mockFetch(f, { htmlFallback: "data/stats.js" }), delays: [0] }), /content.type/i);
});
test("rejects divergent HTML asset fingerprints and invalid local timestamps", async () => {
  const f = files();
  await assert.rejects(createManifest(read({ ...f, "index.html": f["index.html"].replace(fingerprint, "111111111111") })), /fingerprint/i);
  await assert.rejects(createManifest(read({ ...f, "data/stats.js": js("TOPTOON_STATS", "captured_at", "unknown") })), /timestamp/i);
});
test("production stale HTML fingerprint cannot pass even with matching JS", async () => {
  const f = files(), manifest = await createManifest(read(f));
  const stale = { ...f, "index.html": f["index.html"].replaceAll(fingerprint, "111111111111") };
  await assert.rejects(verifyDeployment(manifest, { origin, fetchImpl: mockFetch(stale), delays: [0] }), /fingerprint/i);
});
test("retry is bounded and can recover from delayed deployment", async () => {
  const f = files(), manifest = await createManifest(read(f));
  let bad = true;
  const result = await verifyDeployment(manifest, {
    origin, fetchImpl: raw => mockFetch(f, bad ? { status: 503 } : {})(raw), delays: [0,1],
    sleep: async () => { bad = false; },
  });
  assert.equal(result.attempt, 2);
  let requests = 0;
  await assert.rejects(verifyDeployment(manifest, { origin, delays: [0,1], sleep: async () => {},
    fetchImpl: raw => { requests++; return mockFetch(f, { status: 503 })(raw); } }), /after 2 attempts/i);
  assert.equal(requests, 2);
});


test("predeploy rejects a newer live snapshot and same-time divergent bytes", async () => {
  const { guardAgainstRollback } = await import("../scripts/check-public-deployment.mjs");
  const f = files(), manifest = await createManifest(read(f));
  const later = js("TOPTOON_DATA", "generated_at", "2026-12-17T05:53:34.455Z");
  await assert.rejects(guardAgainstRollback(manifest, { origin, fetchImpl: mockFetch({ ...f, "data/characters.js": later }) }), /newer.*production|production.*newer/i);
  await assert.rejects(guardAgainstRollback(manifest, { origin, fetchImpl: mockFetch({ ...f, "data/characters.js": f["data/characters.js"] + " " }) }), /same.timestamp/i);
  await guardAgainstRollback(manifest, { origin, fetchImpl: mockFetch(f) });
});
