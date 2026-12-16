export function counter(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
  const x = Number(value);
  return Number.isSafeInteger(x) && x >= 0 ? x : null;
}

export function delta(previous, current) {
  const a = counter(previous), b = counter(current);
  return a == null || b == null ? null : b - a;
}

export function catalogPage(payload, { page, seen, limit, expected }) {
  const rows = payload?.data?.data;
  const pagination = payload?.data?.pagination;
  const total = counter(pagination?.total), pages = counter(pagination?.totalPages);
  if (payload?.success !== true || !Array.isArray(rows) || total == null || pages == null ||
      (total === 0 ? pages > 1 : pages !== Math.ceil(total / limit)) ||
      (pagination?.page != null && counter(pagination.page) !== page) ||
      (expected && (expected.total !== total || expected.pages !== pages)) ||
      page > Math.max(1, pages) || rows.length !== Math.min(limit, Math.max(0, total - (page - 1) * limit))) {
    throw Object.assign(new Error("Invalid or changing catalog pagination"), { code: "CATALOG_PAGE_INCONSISTENT" });
  }
  for (const row of rows) {
    const id = counter(row?.id);
    if (!id) throw new Error("Invalid catalog character ID");
    if (seen.has(id)) throw Object.assign(new Error("Duplicate catalog character ID"), { code: "CATALOG_DUPLICATE_ID" });
    seen.add(id);
  }
  return { rows, total, pages };
}

function kstDay(time) {
  return new Date(time + 9 * 3600000).toISOString().slice(0, 10);
}

export function intervalKind(baseline, captured) {
  const a = Date.parse(baseline), b = Date.parse(captured);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return "invalid";
  if (b - a > 36 * 3600000) return "long_gap";
  return kstDay(a) === kstDay(b) ? "observed" : "cross_midnight";
}

function observedDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
}

export function dateIntegrity(rows) {
  const seen = new Set(), duplicates = new Set();
  for (const row of rows) {
    const raw = observedDate(row?.date);
    if (!raw) continue;
    const date = raw.length === 10 ? raw : kstDay(Date.parse(raw));
    const key = [String(row.market ?? row.site ?? "").toLowerCase(),date].join(":");
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates].sort();
}

export function endpointMetadata(value, checked, previous, hasFallback = false) {
  if (hasFallback || value == null) return {
    status: hasFallback ? "STALE" : "UNAVAILABLE", observed_at: previous?.observed_at ?? null,
    collected_at: previous?.collected_at ?? null, checked_at: checked,
    source_fallback: hasFallback, duplicate_dates: previous?.duplicate_dates ?? []
  };
  const rows = Array.isArray(value) ? value : Array.isArray(value.daily) ? value.daily : Array.isArray(value.rows) ? value.rows : [];
  const explicit = [value.observed_at,value.as_of,value.observed_date,value.captured_at].map(observedDate).find(Boolean);
  const observed = explicit ?? rows.map(row => observedDate(row?.date)).filter(Boolean).sort().at(-1) ?? null;
  const duplicate_dates = dateIntegrity(rows);
  const stale = observed && Date.parse(kstDay(Date.parse(checked))) - Date.parse(observed.slice(0,10)) >= 2 * 86400000;
  return {status:stale ? "STALE" : observed && !duplicate_dates.length ? "LIVE" : "PARTIAL", observed_at: observed, collected_at: checked, checked_at: checked, source_fallback:false, duplicate_dates};
}
