import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
function load(options={}){
 const {signals,...extras}=options;
 const ctx={officialSignalsData:signals||{},state:{simulatedPrice:null},...extras};vm.createContext(ctx);
 const functions=['evidenceNumber','kstEvidenceDay','distinctMetricDays','deriveMarketQuote','buildCurrentMarketView','calculateDynamicKrxAlerts','platformEvidenceStatus','directTrafficWindow'];
 for(const f of functions){const re=new RegExp('^function '+f+'\\([^]*?(?=^function |$(?![^]))','m');const match=source.match(re);if(!match) continue;
 const body=match[0].slice(0,match[0].lastIndexOf('\n}')+2);vm.runInContext(body,ctx);}
 return ctx;
}
test('an old price is not used to fabricate a daily move or current KRX status',()=>{
 const c=load(); const q=c.buildCurrentMarketView({market_snapshot:{close:2785,as_of:'2026-08-24',reference_close:981,shares_outstanding:49294149}});
 assert.equal(q.changePct,null);assert.equal(q.previousClose,null);assert.equal(q.isCurrent,false);assert.equal(c.calculateDynamicKrxAlerts().currentStatus.isHalted,null);
});
test('cached data and a simulation are not presented as same-day exchange evidence',()=>{
 const c=load({signals:{providers:{kis:{status:'cached',quote:{price:2580,previous_close:2600},observed_at:'2026-12-16T12:00:00Z',market_as_of:'2026-12-16'}}},state:{simulatedPrice:3000}});
 const q=c.buildCurrentMarketView({market_snapshot:{}});
 assert.equal(q.price,3000);assert.equal(q.isCurrent,false);assert.equal(q.changePct,null);assert.equal(q.marketAsOf,'2026-12-16');assert.match(q.sourceLabel,/시뮬레이션/);
});
test('Worker and official observations have their own dates and unresolved data is withheld',()=>{
 const c=load();const w=c.platformEvidenceStatus({freshness:{observed_date:'2026-11-19',stale_days:27,combined_status:'PARTIAL'}},{generated_at:'2026-12-16T14:00:00Z'});
 assert.equal(w.workerDay,'2026-11-19');assert.equal(w.directAt,'2026-12-16T14:00:00Z');assert.equal(w.workerStatus,'STALE');
 assert.equal(c.evidenceNumber(null),null);assert.equal(c.evidenceNumber(0),0);
});
test('KST midnight/long gaps and duplicate days are not filled or mixed into daily counts',()=>{
 const c=load();assert.equal(c.kstEvidenceDay('2026-12-16T15:00:00Z'),'2026-12-17');
 const dupe=c.distinctMetricDays([{date:'2026-12-14'},{date:'2026-12-14'},{date:'2026-12-15'}]);assert.deepEqual(Array.from(dupe,x=>x.date),['2026-12-15']);
 const points=[{captured_at:'2026-12-16T14:00:00Z',markets:{kr:{views:2,chats:4}}},{captured_at:'2026-12-16T15:00:00Z',markets:{kr:{views:3,chats:5}}}];
 const v=c.directTrafficWindow(points,['kr']);assert.equal(v.chatsDelta,1);assert.equal(v.status,'cross_midnight');
 points[1].captured_at='2026-12-19T14:00:00Z';assert.equal(c.directTrafficWindow(points,['kr']).chatsDelta,null);
});