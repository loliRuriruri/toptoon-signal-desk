// Evidence metadata must not turn cache or collection dates into exchange or filing dates.
function calendarDate(value) {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(String(value ?? ""));
  if (!match) return null;
  const [, year, month, day] = match;
  const candidate = `${year}-${month}-${day}`;
  const parsed = new Date(`${candidate}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate
    ? candidate
    : null;
}

export function dartDisclosureDates(row = {}) {
  const regularPeriod = /(?:^|\]\s*)(?:분기보고서|반기보고서|사업보고서)\s*\((\d{4})\.(0[1-9]|1[0-2])\)\s*$/.exec(String(row.report_nm ?? "").trim());
  const reportAsOf = regularPeriod
    ? new Date(Date.UTC(Number(regularPeriod[1]), Number(regularPeriod[2]), 0)).toISOString().slice(0, 10)
    : null;
  return {
    filed_at: calendarDate(row.rcept_dt),
    report_as_of: reportAsOf,
    published_at: null
  };
}

export function kisQuoteTradeDate(output = {}) {
  return calendarDate(output.stck_bsop_date);
}

export function normalizeKisProviderEvidence(result = {}) {
  const quoteDate = calendarDate(result.quote?.market_as_of);
  const historyDate = (result.price_history || [])
    .map((entry) => calendarDate(entry?.date))
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;
  const normalized = {
    ...result,
    observed_at: result.observed_at || null,
    market_as_of: quoteDate,
    history_as_of: historyDate,
    market_status: { state: "unknown", verified: false, as_of: null, source_url: null }
  };
  if (result.quote) {
    normalized.quote = { ...result.quote, market_as_of: quoteDate };
  }
  if (result.market_alert) {
    normalized.market_alert = {
      ...result.market_alert, evidence_scope: "historical_calculation"
    };
  }
  return normalized;
}
