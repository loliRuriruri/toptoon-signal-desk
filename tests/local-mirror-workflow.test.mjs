import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (name) => readFile(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
const job = (body, name) => body.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0] ?? "";

test("all production workflows detect tracked source mode after checkout and share the non-cancelling publisher queue", async () => {
  for (const name of ["scheduled-refresh", "scheduled-kis-refresh"]) {
    const body = await read(name);
    const detector = job(body, "detect-publisher");
    assert.match(body, /group: toptoon-public-production[\s\S]*cancel-in-progress: false/);
    assert.match(detector, /Checkout repository[\s\S]*git cat-file -e "\$sha:mirror-source\/manifest\.json"/);
    assert.match(detector, /refs\/heads\/main/);
  }
});

test("legacy publishers are allowed only on a pinned marker-free main", async () => {
  for (const [workflow, jobName] of [["scheduled-refresh", "refresh-and-deploy"], ["scheduled-kis-refresh", "refresh-kis"]]) {
    const classic = job(await read(workflow), jobName);
    assert.match(classic, /source_mode == 'legacy'/);
    assert.match(classic, /ref: \$\{\{ needs\.detect-publisher\.outputs\.sha \}\}/);
    assert.match(classic, /git cat-file -e "\$BASE_SHA:mirror-source\/manifest\.json"/);
  }
});

test("manual tracked mirror has no upstream collection or Git write and verifies pinned production", async () => {
  const mirror = job(await read("scheduled-refresh"), "publish-local-mirror");
  assert.match(mirror, /source_mode == 'mirror' && github\.event_name == 'workflow_dispatch'/);
  assert.match(mirror, /contents: read/);
  assert.match(mirror, /dispatch_sha|DISPATCH_SHA/);
  assert.match(mirror, /git ls-remote --exit-code origin refs\/heads\/main/);
  assert.match(mirror, /node scripts\/build-local-mirror\.mjs --build/);
  assert.match(mirror, /7\. Deploy Public Distribution to Cloudflare Pages/);
  assert.match(mirror, /Verify public Pages payload and HTML[\s\S]*node scripts\/build-local-mirror\.mjs --verify-live/);
  assert.doesNotMatch(mirror, /git (?:push|commit|add)|refresh-public-snapshot|refresh-official-signals|crosscheck\.mjs/);
});
