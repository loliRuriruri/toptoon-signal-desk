import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { exportMirrorUI } from "../scripts/mirror-ui.mjs";
const html = '<main><button data-view="settings">Settings</button><section id="stats-view">stats</section><section id="settings-view"><section id="nested">admin</section>secret chat</section><section id="validation-view"><section class="panel ai-analysis-panel"><button id="run-ai-analysis">go</button></section><div>validation retained</div></section></main><script src="data/ai-diagnosis.js" defer></script><script src="analytics-core.js" defer></script><script src="app.js" defer></script>';
const app = 'const PUBLIC_READ_ONLY = new URLSearchParams(window.location.search).has("public-preview") || !["127.0.0.1", "localhost"].includes(window.location.hostname);\nconst shared = 1;';
async function fixture(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mirror-ui-test-"));
  try {
    const local = path.join(dir,"local"), out = path.join(dir,"output");
    await mkdir(local);
    for (const [name,body] of Object.entries({"index.html":html,"app.js":app,"analytics-core.js":"export const m=1","styles.css":".panel {color:red}"})) await writeFile(path.join(local,name),body);
    await fn(local,out);
  } finally { await rm(dir,{recursive:true,force:true}); }
}
test("returns four buffers, entire nested admin and AI markup stripped, runtime forced public", async () => fixture(async (local,out) => {
  const result = await exportMirrorUI(local,out);
  assert.deepEqual([...result.keys()],["index.html","app.js","analytics-core.js","styles.css"]);
  const index = String(result.get("index.html"));
  assert.doesNotMatch(index,/settings|nested|secret chat|ai-analysis|run-ai-analysis|ai-diagnosis/);
  assert.match(index,/stats-view/); assert.match(index,/validation retained/);
  assert.match(index,/analytics-core.js/);
  assert.match(String(result.get("app.js")),/PUBLIC_READ_ONLY = true/);
  assert.equal(await readFile(path.join(local,"index.html"),"utf8"),html);
  await assert.rejects(readFile(path.join(out,"index.html")));
}));
test("refuses overlap, unapproved HTML dependencies and literal secrets", async () => fixture(async (local,out) => {
  await assert.rejects(exportMirrorUI(local,local),/overlap/i);
  await writeFile(path.join(local,"index.html"),html+'<script src="./private/config.js"></script>');
  await assert.rejects(exportMirrorUI(local,out),/dependency/i);
  await writeFile(path.join(local,"index.html"),html);
  await writeFile(path.join(local,"app.js"),app+'\nconst OPENROUTER_API_KEY = "'+'sk-or-v1-'+'A'.repeat(48)+'";');
  await assert.rejects(exportMirrorUI(local,out),/credential/i);
}));
test("preserves local weekly event labels rather than replacing them with observation coverage", async () => fixture(async (local,out) => {
  const weekly = 'function renderLiveActivitySection(market) {}\nfunction sample() {\n        let event = "정상 가동";\n        if (weekNum === 35) event = "⚡ MULTI 론칭";\n        else if (isMTD) event = "🟢 진행 중 (MTD)";\n\n        weeks.push({ event, days: rows.length });\n}';
  await writeFile(path.join(local,"app.js"),app+"\n"+weekly);
  const exported=String((await exportMirrorUI(local,out)).get("app.js"));
  assert.ok(exported.includes(weekly),"public export must not overwrite local weekly event labels");
}));
