import assert from "node:assert/strict";
import test from "node:test";
import {
  dartDisclosureDates, kisQuoteTradeDate, normalizeKisProviderEvidence
} from "../scripts/official-evidence.mjs";

test("an OpenDART receipt date does not become a report period or publication timestamp", () => {
  const report = { report_nm: "분기보고서 (2026.09)", rcept_dt: "20261116", rcept_no: "20261113001701" };
  assert.deepEqual(dartDisclosureDates(report), {
    filed_at: "2026-11-16", report_as_of: "2026-09-30", published_at: null
  });
  assert.deepEqual(dartDisclosureDates({ ...report, report_nm: "매매거래정지예고", rcept_dt: "20260230" }), {
    filed_at: null, report_as_of: null, published_at: null
  });
  assert.equal(dartDisclosureDates({ report_nm: "[기재정정]반기보고서 (2024.02)" }).report_as_of, "2024-02-29");
});

test("a quote trading date is explicit valid exchange day data, not collection date", () => {
  assert.equal(kisQuoteTradeDate({ stck_bsop_date: "20261215" }), "2026-12-15");
  assert.equal(kisQuoteTradeDate({ stck_bsop_date: "20260229", observed_at: "2026-12-16" }), null);
  assert.equal(kisQuoteTradeDate({ date: "20261216" }), null);
});

test("KIS separates quote, history, and observation and never treats estimates as exchange status", () => {
  const original = {
    status: "ok",
    observed_at: "2026-12-16T14:18:03Z",
    quote: { price: 2580, market_as_of: null },
    price_history: [{ date: "20261215" }, { date: "20260230" }, { date: "20261214" }],
    market_alert: { status: "calculated", trading_halt: { condition_met: true } }
  };
  const actual = normalizeKisProviderEvidence(original);
  assert.equal(actual.observed_at, original.observed_at);
  assert.equal(actual.market_as_of, null);
  assert.equal(actual.history_as_of, "2026-12-15");
  assert.deepEqual(actual.market_status, { state: "unknown", verified: false, as_of: null, source_url: null });
  assert.equal(actual.market_alert.trading_halt.condition_met, true);
  assert.equal(actual.market_alert.evidence_scope, "historical_calculation");
  assert.equal(original.market_alert.evidence_scope, undefined);
});

test("cached KIS preserves verified trade date without manufacturing observation time", () => {
  const actual = normalizeKisProviderEvidence({
    status: "cached", attempted_at: "2026-12-16T01:00:00Z",
    quote: { price: 2785, market_as_of: "2026-08-24" }, price_history: []
  });
  assert.equal(actual.status, "cached");
  assert.equal(actual.observed_at, null);
  assert.equal(actual.market_as_of, "2026-08-24");
  assert.equal(actual.history_as_of, null);
});
