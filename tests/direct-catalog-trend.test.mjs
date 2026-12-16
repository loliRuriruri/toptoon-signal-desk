import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
function make(){
 const names=['evidenceNumber','kstEvidenceDay','computeDirectCatalogTrend','renderDirectCatalogTrend'];
 const ctx=vm.createContext({MARKET_ORDER:['kr','jp','global','tw'],escapeHtml:String,escapeAttr:String,formatNumber:v=>v==null?'미확인':String(v),formatDateTime:String});
 for(const f of names){const m=source.match(new RegExp('^function '+f+'\\([^\\n]*\\n[\\s\\S]*?^}','m'));if(m)vm.runInContext(m[0],ctx);}
 return ctx;
}
function point(start,end,chats){
 const market=Object.fromEntries(['kr','jp','global','tw'].map((k,i)=>[k,{one:[100,chats[i]],two:[-1,null]}]));
 return {baseline_at:start,captured_at:end,interval_seconds:(Date.parse(end)-Date.parse(start))/1000,markets:market};
}
const first=point('2026-12-15T18:43:24Z','2026-12-16T14:17:17Z',[4900,2200,140,420]);
const more=point('2026-12-16T14:17:17Z','2026-12-16T14:55:57Z',[87,269,17,86]);
const old=point('2026-12-01T01:00:00Z','2026-12-01T03:00:00Z',[3000,2000,304,1000]);
const cross=point('2026-12-16T14:55:57Z','2026-12-16T15:10:00Z',[108,3,0,2]);
const gap=point('2026-12-01T03:00:00Z','2026-12-15T18:43:24Z',[60,70,80,90]);
test('public direct trend equals local same-source Dec 16 count (8,119) and does not fill excluded periods',()=>{
 const ctx=make();assert.equal(typeof ctx.computeDirectCatalogTrend,'function');
 const entries=[first,more,cross,gap,old,more];
 const d=ctx.computeDirectCatalogTrend(entries,'all','day');
 assert.deepEqual(Array.from(d.rows,r=>r.period),['2026-12-16','2026-12-01']);
 assert.equal(d.rows[0].chats,8119); assert.equal(d.rows[0].intervals,2); assert.equal(d.rows[0].observedDays,1);
 assert.equal(d.excluded.cross_midnight,1);assert.equal(d.excluded.long_gap,1);
 const w=ctx.computeDirectCatalogTrend(entries,'all','week');
 assert.equal(w.rows[0].period,'2026-12-14');assert.equal(w.rows[0].end,'2026-12-20');assert.equal(w.rows[0].observedDays,1);assert.equal(w.rows[0].expectedDays,7);assert.equal(w.rows[0].chats,8119);
 const m=ctx.computeDirectCatalogTrend(entries,'all','month');
 assert.equal(m.rows[0].period,'2026-12');assert.equal(m.rows[0].observedDays,2);assert.equal(m.rows[0].expectedDays,31);assert.equal(m.rows[0].chats,14423);
 assert.equal(ctx.computeDirectCatalogTrend(entries,'kr','day').rows[0].chats,4987);
});
test('present zero is preserved while missing market and unsafe overlaps are not summed',()=>{
 const ctx=make();
 const z=point('2026-12-16T11:00:00Z','2026-12-16T12:00:00Z',[0,0,0,0]);
 assert.equal(ctx.computeDirectCatalogTrend([z],'all','day').rows[0].chats,0);
 const missing=structuredClone(z);delete missing.markets.tw;
 assert.equal(ctx.computeDirectCatalogTrend([missing],'all','day').rows[0].chats,null);
 assert.equal(ctx.computeDirectCatalogTrend([missing],'kr','day').rows[0].chats,0);
 const overlap=point('2026-12-16T11:30:00Z','2026-12-16T13:00:00Z',[3,3,3,3]);
 const o=ctx.computeDirectCatalogTrend([z,overlap],'all','day');assert.equal(o.excluded.overlap,2);assert.equal(o.rows.length,0);
});
test('direct output explicitly labels partial coverage and observed Dec data',()=>{
 const ctx=make();const html=ctx.renderDirectCatalogTrend('all','week',{captured_at:more.captured_at,character_history:[first,more,cross,gap]});
 assert.match(html,/직접 수집/);assert.match(html,/2026-12-14/);assert.match(html,/1\s*\/\s*7일/);
 assert.match(html,/8119/);assert.match(html,/고유 이용자/);assert.doesNotMatch(html,/null%|NaN/);
});
