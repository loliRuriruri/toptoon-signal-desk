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

import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
test("real collector paginates 51 fake records without writing or calling a live API", async () => {
  const source = fs.readFileSync(new URL("../scripts/refresh-public-snapshot.mjs", import.meta.url), "utf8");
  const start = source.indexOf("async function collectMarket(");
  const stop = source.indexOf("const marketResults", start);
  assert.ok(start >= 0 && stop > start);
  const requests = [];
  const context = vm.createContext({
    catalogPage, counter, path, assetRoot:"unused", mkdirSync:() => {}, previousCatalog:null,
    fetchJson: async url => {
      const page = Number(new URL(url).searchParams.get("page"));
      requests.push(page);
      return {success:true,data:{pagination:{total:51,totalPages:2,page},
        data:Array.from({length:page===1?50:1},(_,i)=>({id:(page-1)*50+i+1,name:"Synthetic record",viewCount:3,chatCount:i===0?undefined:0}))}};
    }
  });
  vm.runInContext(source.slice(start,stop),context);
  const got = await context.collectMarket({key:"kr",site:"KR",host:"https://example.invalid",sourceId:"fixture",locale:"ko"});
  assert.deepEqual(requests,[1,2]);
  assert.equal(got.records.length,51);
  assert.equal(got.records[50].chats,null);
});

for (const persistent of [false, true]) {
  test(persistent ? "catalog retry is bounded and cannot publish persistent duplicates" : "catalog re-reads the whole market after a transient page overlap", async () => {
    const source = fs.readFileSync(new URL("../scripts/refresh-public-snapshot.mjs", import.meta.url), "utf8");
    const start = source.indexOf("async function collectMarket(");
    const stop = source.indexOf("const marketResults", start);
    const requests = [], waits = [], warnings = [];
    let attempts = 0, assetWrites = 0;
    const ctx = vm.createContext({
      catalogPage,counter,path,assetRoot:"unused",mkdirSync:()=>{assetWrites++;},previousCatalog:null,
      setTimeout:(resolve,ms)=>{waits.push(ms);resolve();},console:{warn:s=>warnings.push(s)},
      fetchJson:async url=>{
        const page=Number(new URL(url).searchParams.get("page"));
        requests.push(page);
        if(page===1)attempts++;
        const ids=page===1?Array.from({length:50},(_,i)=>i+1):[persistent||attempts===1?50:51];
        return {success:true,data:{pagination:{total:51,totalPages:2,page},data:ids.map(id=>({id,name:"Synthetic record"}))}};
      }
    });
    vm.runInContext(source.slice(start,stop),ctx);
    const result=ctx.collectMarket({key:"kr",site:"KR",host:"https://example.invalid",sourceId:"fixture",locale:"ko"});
    if(persistent){
      await assert.rejects(result,/KR.*page 2.*Duplicate catalog character ID/i);
      assert.deepEqual(requests,[1,2,1,2,1,2]);
      assert.equal(assetWrites,0);
    } else {
      const snapshot=await result;
      assert.deepEqual(requests,[1,2,1,2]);
      assert.equal(snapshot.records.length,51);
      assert.equal(new Set(snapshot.records.map(row=>row.character_id)).size,51);
      assert.equal(assetWrites,1);
    }
    assert.equal(waits.length,persistent?2:1);
    assert.equal(warnings.length,persistent?2:1);
  });
}
