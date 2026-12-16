import test from "node:test";
import assert from "node:assert/strict";
import { catalogPage, counter, delta, intervalKind, endpointMetadata, dateIntegrity } from "../scripts/snapshot-integrity.mjs";
test("market page rejects repeated, absent and inconsistent records", () => {
  const seen = new Set();
  assert.deepEqual(catalogPage({success:true,data:{data:[{id:1}],pagination:{total:2,totalPages:2}}},{page:1,seen,limit:1}),{rows:[{id:1}],total:2,pages:2});
  assert.throws(() => catalogPage({success:true,data:{data:[{id:1}],pagination:{total:2,totalPages:2}}},{page:2,seen,limit:1,expected:{total:2,pages:2}}),/duplicate/i);
  assert.throws(() => catalogPage({success:true,data:{data:[]}},{page:1,seen:new Set(),limit:1}),/pagination/i);
});
test("missing counter is not zero or a rebound; explicit zero gives signed delta", () => {
  for(const x of [null,undefined,"",false,-1,2.3]) assert.equal(counter(x),null);
  assert.equal(delta(null,8),null);
  assert.equal(delta(6,null),null);
  assert.equal(delta(8,0),-8);
  assert.equal(delta("6","10"),4);
});
test("KST date boundary is unallocated and long gap takes precedence", () => {
  assert.equal(intervalKind("2026-12-16T14:55:00Z","2026-12-16T15:05:00Z"),"cross_midnight");
  assert.equal(intervalKind("2026-12-16T15:00:00Z","2026-12-16T15:15:00Z"),"observed");
  assert.equal(intervalKind("2026-12-16T05:00:00Z","2026-12-18T05:00:00Z"),"long_gap");
  assert.equal(intervalKind("2026-12-16T05:00:00Z","2026-12-16T04:00:00Z"),"invalid");
});
test("preserves prior endpoint observation and capture on transport fallback", () => {
  assert.deepEqual(endpointMetadata(null,"2026-12-17T01:00:00Z",{observed_at:"2026-12-15",collected_at:"2026-12-16T01:00:00Z"},true),{
    status:"STALE",observed_at:"2026-12-15",collected_at:"2026-12-16T01:00:00Z",checked_at:"2026-12-17T01:00:00Z",source_fallback:true,duplicate_dates:[]});
});
test("same KST market/day is flagged without destroying source rows", () => {
  const a=[{date:"2026-12-16",market:"kr"},{date:"2026-12-16",market:"jp"},{date:"2026-12-16",market:"kr"}];
  assert.deepEqual(dateIntegrity(a),["kr:2026-12-16"]);
  assert.equal(a.length,3);
});
