import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js', import.meta.url),'utf8');
function load({stale=true, trendSegment='week', rows}={}){
 const series=rows||[{date:'2026-11-17',views:null,chats:20},{date:'2026-11-18',views:null,chats:30},{date:'2026-11-19',views:null,chats:40}];
 const ctx=vm.createContext({
 MARKET_ORDER:['kr','jp','global','tw'], MARKET_META:{all:{label:'통합'}},state:{trendSegment},dataset:{generated_at:'2026-12-16T14:39:00Z'},
 catalogActivityData:null, statsData:{captured_at:'2026-12-16T14:39:00Z',freshness:{stale,observed_date:'2026-11-19'}},
 formatNumber:v=>v==null?'—':String(v),formatCompact:v=>v==null?'0':String(v),
 escapeHtml:String,escapeAttr:String,formatDateTime:String,
 computeDailyMetrics:()=>series,computeWeeklyMetrics:()=>[{week:'11-16',month:'2026-11-16',label:'11-16~11-22',end:'2026-11-22',views:null,chats:90,wowChats:null,intensity:'—',isMTD:true}],
 computeMonthlyMetrics:()=>[{month:'2026-11',label:'11-01~11-30',end:'2026-11-30',views:null,chats:90,momChats:null,days:3}],
 });
 for(const f of ['evidenceNumber','kstEvidenceDay','platformEvidenceStatus','formatDiffBadge','activityDeltaText','consecutiveActivityChange','observedBar','computeDirectCatalogTrend','renderDirectCatalogTrend','renderLiveActivitySection','renderTrendSegmentSection','computeGrowthStatus']){
  const m=source.match(new RegExp('^function '+f+'\\([^\\n]*\\n[\\s\\S]*?^}','m'));
  if(m)vm.runInContext(m[0],ctx);
 }
 return ctx;
}
test('historical Worker rows never masquerade as current zero or stable',()=>{
 const c=load();const html=c.renderLiveActivitySection('all','2026-12-16');
 assert.match(html,/데이터 지연/);assert.match(html,/Worker 마지막 관측.*2026-11-19/);assert.match(html,/당일 관측 없음/);
 assert.match(html,/카탈로그 수집/);assert.doesNotMatch(html,/\+0\b|0\.0회|정체/);
});
for(const segment of ['week','day','month'])test(segment+' trends show real historical bars without fake null/zero or assumed current status',()=>{
 const c=load({trendSegment:segment});
 const html=c.renderTrendSegmentSection('all');
 assert.match(html,/2026-11-19/);
 assert.doesNotMatch(html,/null%|NaN|Today 진행 중|\+—|height:8%|론칭/);
 assert.match(html,/weekly-fill/);
});
test('known consecutive zero is real, unknown and gaps are not zeros',()=>{
 const c=load();
 const get=()=>c.consecutiveActivityChange({date:'2026-12-16',views:0},{date:'2026-12-15',views:4},'views');
 assert.equal(get().rate,-100);
 assert.equal(c.consecutiveActivityChange({date:'2026-12-16',views:null},{date:'2026-12-15',views:4},'views').rate,null);
 assert.equal(c.consecutiveActivityChange({date:'2026-12-16',views:0},{date:'2026-12-14',views:4},'views').rate,null);
});