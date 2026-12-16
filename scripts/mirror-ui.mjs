import { realpath, lstat, readFile } from "node:fs/promises";
import path from "node:path";

const files = ["index.html", "app.js", "analytics-core.js", "styles.css"];
const allowed = new Set([
  ...files,
  "data/stats.js", "data/validation.js", "data/official-signals.js",
  "data/official-promotions.js", "data/official-home-banners.js",
  "data/character-activity.js", "data/daily-rollup.js",
  "data/character-cohort-rollup.js", "data/characters.js", "data/image-map.js"
]);

function inside(root, other) {
  const rel = path.relative(root, other);
  return !rel || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

async function prospectiveRealPath(file) {
  try { return await realpath(file); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = path.dirname(file);
    if (parent === file) throw error;
    return path.join(await prospectiveRealPath(parent), path.basename(file));
  }
}

function attribute(token, name) {
  const re = new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const m = token.match(re);
  return m == null ? null : m[1] ?? m[2] ?? m[3];
}

function stripPrivate(raw) {
  const taglike = /<!--[\s\S]*?-->|<(\/?)(section|button|script)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const cuts = [];
  let start = null;
  let level = 0;
  let kind = null;
  for (const match of raw.matchAll(taglike)) {
    const [tag, close, name] = match;
    if (!name) continue;
    const root = name.toLowerCase();
    if (level) {
      if (root === kind) level += close ? -1 : 1;
      if (!level) cuts.push([start, match.index + tag.length]);
      continue;
    }
    if (close) continue;
    const classes = attribute(tag, "class")?.split(/\s+/) ?? [];
    const isPrivate =
      (root === "section" && (attribute(tag, "id") === "settings-view" || classes.includes("ai-analysis-panel"))) ||
      (root === "button" && (attribute(tag, "data-view") === "settings" || attribute(tag, "id") === "run-ai-analysis")) ||
      (root === "script" && /^\.?\/?data\/ai-diagnosis\.js(?:\?|$)/i.test(attribute(tag, "src") ?? ""));
    if (isPrivate) { start = match.index; level = 1; kind = root; }
  }
  if (level) throw new Error("Unclosed private HTML block");
  let html = raw;
  for (const [a,b] of cuts.reverse()) html = html.slice(0,a) + html.slice(b);
  if (/(?:settings-view|data-view\s*=\s*["']?settings|run-ai-analysis|ai-analysis-panel|data\/ai-diagnosis)/i.test(html)) throw new Error("Private HTML control remains after stripping");
  for (const match of html.matchAll(/<([a-z][a-z0-9:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>|<!--[\s\S]*?-->/gi)) {
    if (!match[1]) continue;
    const tag = match[0], type = match[1].toLowerCase();
    if (/\son[a-z]+\s*=|\ssrcset\s*=|\sformaction\s*=|\saction\s*=/i.test(tag)) throw new Error("Unapproved HTML dependency");
    const src = attribute(tag,"src");
    const href = attribute(tag,"href");
    if (type === "script" && !src) throw new Error("Unapproved inline HTML script dependency");
    if (src && !allowed.has(src.replace(/^\.\//,"").split("?")[0])) throw new Error("Unapproved HTML source dependency");
    if (href && !allowed.has(href.replace(/^\.\//,"").split("?")[0]) && !href.startsWith("#") &&
        !(type === "link" && href === "data:,") &&
        !(type === "a" && href === "https://toptoon-signal-desk.pages.dev/")) throw new Error("Unapproved HTML link dependency");
  }
  return html;
}

function retainEvidenceLabels(text) {
  if (!text.includes("function renderLiveActivitySection(market)")) return text;
  return text.replace("오늘 대화 활동 (TODAY)", "최근 대화 활동 (관측일 기준)")
    .replace("하루 24시간 중 현재 시점까지 수집된 실측 기준", "선택된 관측 구간의 부분 집계")
    .replace("Today · Partial", "부분 관측")
    .replace('const todayViewsDiff = todayRow.views - yesterdayRow.views;', 'const comparableDays = Date.parse(todayRow.date) - Date.parse(yesterdayRow.date) === 86400000;\n  const todayViewsDiff = comparableDays ? todayRow.views - yesterdayRow.views : null;')
    .replace('const todayViewsChange = yesterdayRow.views > 0', 'const todayViewsChange = comparableDays && yesterdayRow.views > 0')
    .replace('const todayChatsDiff = todayRow.chats - yesterdayRow.chats;', 'const todayChatsDiff = comparableDays ? todayRow.chats - yesterdayRow.chats : null;')
    .replace('const todayChatsChange = yesterdayRow.chats > 0', 'const todayChatsChange = comparableDays && yesterdayRow.chats > 0')
    .replace(/(const today(?:Views|Chats)Change = comparableDays[\s\S]*?\n\s*:\s*)"0\.0";/g, "$1null;")
    .replace('function formatDiffBadge(diff, rate, unit = "") {', 'function formatDiffBadge(diff, rate, unit = "") {\n  if (diff == null || rate == null) return "<span class=wow-tag>비교 미확인</span>";')
    .replace('else if (isMTD) event = "🟢 진행 중 (MTD)";\n\n        weeks.push', 'else if (isMTD) event = "🟢 진행 중 (MTD)";\n        if (rows.length < 7) event = "부분 관측 " + rows.length + "/7일";\n\n        weeks.push')
    .replace('<small>${escapeHtml(formatDateTime(statsData?.captured_at))} 실측</small>', '<small>Worker 마지막 관측 ${escapeHtml(getWorkerFreshnessMeta().observedDate || "미확인")}</small>')
    .replace('최근 주간 활동 ${wowChatsFormatted} (±5% 횡보)', '이전 관측 구간 비교 ${wowChatsFormatted} (부분 집계 포함)');
}


function checkSecret(text, name) {
  // Keep the actual value out of diagnostic text. Labels and reads of environment names are not secrets.
  const signatures = /-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-or-v1-[0-9a-z]{32,}|(?:gh[pousr]_[0-9a-z]{24,}|github_pat_[0-9a-z_]{30,})|AKIA[A-Z0-9]{16}|(?:KIS_APP_(?:KEY|SECRET)|OPENROUTER_API_KEY|GITHUB_TOKEN|CF_API_TOKEN|CLOUDFLARE_API_TOKEN)\s*["']?\s*[:=]\s*["'][^\s"'<>]{20,}["']/i;
  if (signatures.test(text)) throw new Error("Possible embedded credential in " + name);
}

export async function exportMirrorUI(localRoot, publicRoot) {
  const local = await realpath(path.resolve(localRoot));
  const output = await prospectiveRealPath(path.resolve(publicRoot));
  if (inside(local, output) || inside(output, local)) throw new Error("Mirror output and source roots overlap");
  const results = new Map();
  for (const name of files) {
    const target = path.join(local, name);
    if (!(await lstat(target)).isFile() || !inside(local, await realpath(target))) throw new Error("Nonregular or escaped mirror input: " + name);
    const bytes = await readFile(target);
    let text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    checkSecret(text, name);
    if (name === "index.html") text = stripPrivate(text).replace('<section id="section-trends"', '<p class="section-note" role="note">관측일과 부분 집계를 함께 확인하세요. 일부 초기 시장별 이력은 추정치이고, 외부 Worker·MULTI와 직접 수집은 별개입니다. 시세는 표시 거래일 기준이며 실시간 거래 상태는 아닙니다.</p>\n        <section id="section-trends"');
    if (name === "app.js") {
      const expected = /const\s+PUBLIC_READ_ONLY\s*=\s*new URLSearchParams\(window\.location\.search\)\.has\(["']public-preview["']\)\s*\|\|\s*!\[\s*["']127\.0\.0\.1["']\s*,\s*["']localhost["']\s*\]\.includes\(window\.location\.hostname\);/g;
      if ([...text.matchAll(expected)].length !== 1) throw new Error("Unrecognized public runtime guard");
      text = retainEvidenceLabels(text.replace(expected, "const PUBLIC_READ_ONLY = true;"));
    }
    results.set(name, name === "app.js" || name === "index.html" ? Buffer.from(text, "utf8") : bytes);
  }
  return results;
}
