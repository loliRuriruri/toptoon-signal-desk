import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { intervalKind } from "./snapshot-integrity.mjs";

const globals = Object.freeze({
  characters:"DATA", "character-activity":"CHARACTER_ACTIVITY", "daily-rollup":"DAILY_ROLLUP",
  "character-cohort-rollup":"CHARACTER_COHORT_ROLLUP", stats:"STATS", validation:"VALIDATION",
  "official-signals":"OFFICIAL_SIGNALS", "official-promotions":"OFFICIAL_PROMOTIONS",
  "official-home-banners":"OFFICIAL_HOME_BANNERS",
});
export const MIRROR_INTENTIONAL_OMISSIONS = Object.freeze(["data/ai-diagnosis.js", "raw JSON files", "local-only/private fields"]);
const books = ["kr","jp","global","tw"];
const knownSites = new Set(books.map(x=>x.toUpperCase()));
const words = x => x.split(/\s+/).filter(Boolean);
const entries = o => o && typeof o === "object" && !Array.isArray(o) ? Object.entries(o) : [];
const record = o => o && typeof o === "object" && !Array.isArray(o);
const rows = (o,fn) => Array.isArray(o) ? o.filter(record).map(fn) : [];
const num = v => v===null || (typeof v==="number" && Number.isFinite(v)) ? v : undefined;
const bool = v => typeof v==="boolean" ? v : undefined;
const id = v => Number.isSafeInteger(v)&&v>0&&v<1e8 ? v : undefined;
const ids = v => /^[1-9]\d{0,7}$/.test(v);
const iso = v => v===null || (typeof v==="string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(v) && Number.isFinite(Date.parse(v))) ? v : undefined;
const status = v => typeof v==="string" && /^(live|partial|stale|blocked|unknown|insufficient|missing|unavailable|unallocated|observed|cross_day|cross_midnight|catchup_gap|long_gap|invalid|gap|none|ok|success|error|cached|skipped|warn|pass|fail|active|removed|matched|new|continuing|changed|ended|empty|verified|unverified|api-and-homepage|api-only|previous|unconfirmed|mixed|estimated|reported|official|not_available|not_applicable|real|paper)$/i.test(v) ? v : undefined;
const bannedKey = /^(?:__proto__|constructor|prototype|member.?id|raw.*|ownership_history|homepage_error|broker_token_status|.*(?:secret|api.?key|credential|authorization|cookie|password|access.?token|refresh.?token|stderr|debug|internal|email|phone|address|private|provenance)|signature)$/i;
const badText = /(?:[<>]|[\x00-\x08\x0b-\x1f]|(?:(?:^|[\s('"])[A-Z]:[\\/]|\\\\[^\\]+\\|file:\/\/|\/(?:Users|home|mnt|workspace)\/)|[A-Z0-9_.+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b(?:bearer\s+\S+|(?:api[_ -]?key|password|token|secret)\s*[:=]\s*\S+|sk-[a-z0-9_-]{10,}|gh[pousr]_[a-z0-9_]{10,}|AIza[a-z0-9_-]{15,}))/i;
const text = v => v===null || (typeof v==="string" && v.length<=9000 && !badText.test(v)) ? v : undefined;
const sourceID = v => typeof v==="string" && /^SRC-[A-Z0-9-]{1,60}$/.test(v) ? v : undefined;
const markets = v => typeof v==="string" && knownSites.has(v.toUpperCase()) ? v : undefined;
const lang = v => typeof v==="string" && /^(?:ko|en|ja|jp|zh)(?:-[a-z]{2})?$/i.test(v) ? v : undefined;
const asset = v => v===null || (typeof v==="string" && /^(?:assets\/(?:kr|jp|global|tw|shared|home-banners)|images_(?:kr|jp|global|tw))\/[^\\?#:\x00-\x1f]+?\.(?:avif|png|jpe?g|webp)$/i.test(v) &&
  !/%|(?:^|\/)\.\.?(?:\/|$)|\/\//.test(v)) ? v : undefined;
const host = new Set(["chat.toptoon.com","chat.toptoon.jp","chat.global.toptoon.com","chat.toptoon.net",
  "showcase.chat.toptoon.com","showcase.chat.toptoon.jp","showcase.chat.global.toptoon.com","showcase.chat.toptoon.net",
  "toptoon.com","toptoon.jp","toptoon.net","toptoon-tracker.john6428.workers.dev","dart.fss.or.kr",
  "opendart.fss.or.kr","kind.krx.co.kr","data.krx.co.kr","www.krx.co.kr","fred.stlouisfed.org","api.stlouisfed.org"]);
const param = new Set(["page","limit","rcpNo","acptno","method","dcmNo","eleId","offset","length","dtd"]);
function url(v, video=false) {
  if(v===null)return v;
  if(typeof v!=="string" || v.length>1800 || badText.test(v))return undefined;
  try{
    const u=new URL(v);
    if(u.protocol!=="https:" || !host.has(u.hostname) || u.port || u.username || u.password || u.hash ||
       [...u.searchParams].some(([k,w])=>!param.has(k)||!/^[a-z0-9._-]{1,32}$/i.test(w)))return undefined;
    if(video&&(!u.hostname.startsWith("showcase.")||u.search||!/^\/(?:(?:character\/\d+\/video-thumbnail)|(?:banner\/main-top)|(?:chatple-site\/banner)|(?:content\/\d+\/banner))\/[a-z0-9-]+\.mp4$/i.test(u.pathname)))return undefined;
    return v;
  }catch{return undefined;}
}
const withFields = (o,spec) => {
  const out={};
  for(const [k,fn] of Object.entries(spec))if(Object.hasOwn(o??{},k)){
    const v=fn(o[k]);if(v!==undefined)out[k]=v;
  }
  return out;
};
const one = (ns="", ds="", bs="", extra={}) => Object.assign(
  Object.fromEntries(words(ns).map(k=>[k,num])),Object.fromEntries(words(ds).map(k=>[k,iso])),
  Object.fromEntries(words(bs).map(k=>[k,bool])),extra);
const four = (o,fn)=>withFields(o,Object.fromEntries(books.map(k=>[k,fn])));
const moment = one("stale_days","collected_at checked_at observed_at observed_date as_of generated_at attempted_at","stale source_fallback",
  {status,duplicate_dates:v=>list(v,iso)});
const sumKeys = books.flatMap(k=>[k+"_chats_delta",k+"_views_delta",k+"_gap_chats_delta"]).join(" ");
const workerFields = books.flatMap(k=>[k+"_delta",k+"_delta_nonchar"]).join(" ");
const list = (a,fn) => Array.isArray(a) ? a.map(fn).filter(x=>x!==undefined) : undefined;
const sample = one("characters views chats");
const snapshot = one("","captured_at","",{markets:v=>four(v,x=>withFields(x,sample))});
const period = one("interval_seconds","captured_at baseline_at","",{period_status:status});
const charFields = one("views chats","created_at start_at published_at source_updated_at","",{
  locale:lang,site:markets,character_id:id,character_name:text,work_title:text,genre:text,hashtags:v=>list(v,text),local_image:asset,detail_url:urlFn,
  safe_video_url:v=>url(v,true),source_id:sourceID,
});
function urlFn(v){return url(v);}
const rawDelta = one("current_views previous_views delta current_chats previous_chats chat_delta last_views last_chats","baseline_at last_seen removed_at","",
  {character_id:id,character_name:text,work_title:text,comparison_status:status});
const boundedPair = v=>Array.isArray(v)&&v.length===2&&v.every(x=>num(x)!==undefined)?[...v]:undefined;
const tinyHistory = one("interval_seconds","captured_at baseline_at","",{period_status:status,markets:v=>four(v,x=>Object.fromEntries(
  entries(x).filter(([k,y])=>ids(k)&&boundedPair(y)!==undefined).map(([k,y])=>[k,[...y]])))});
const marketActivity = one("interval_seconds record_count comparable_count new_count removed_count views_delta chats_delta views_delta_clean chats_delta_clean negative_views_count negative_chats_count","baseline_at captured_at","",
  {site:markets,source:urlFn,period_status:status,rows:v=>rows(v,x=>withFields(x,rawDelta)),removed_rows:v=>rows(v,x=>withFields(x,rawDelta))});
const windowSpec = one("windowDays observedDays missingDays coveragePct staleDays sum dailyAvg calendarAvg","startDate endDate latestObservedDate","stale",
  {status,values:v=>rows(v,x=>withFields(x,one("value","date","observed")))});
const day = one(sumKeys+" total_chats_delta total_gap_chats_delta total_views_delta overseas_chats_delta overseas_share_pct overseas_to_kr_ratio_pct gap_hours_total negative_resets interval_count new_count removed_count catchup_gaps_excluded cross_day_intervals_excluded cross_day_unallocated_secs","date","",
  {interval_keys:v=>list(v,iso),gap_interval_keys:v=>list(v,iso),cross_day_interval_keys:v=>list(v,iso),end_of_day:v=>v===null?null:four(v,x=>withFields(x,sample))});
const span = one("windowDays observedDays normalIntervalSum gapPreservedDeltaSum cumulativeSpanSum gapHoursTotal gapOmissionPct","startDate endDate");
const milestone=one("age_days views chats","recorded_at","pit_captured");
const cohortRow=one("latest_views latest_chats","published_at first_seen_at last_seen_at removed_at","",{
  locale:lang,site:markets,character_id:id,character_name:text,work_title:text,genre:text,status,
  milestones:v=>withFields(v,Object.fromEntries(["d1","d7","d14","d30","d60"].map(k=>[k,x=>withFields(x,milestone)]))),
});
const statsV2site=one("rev_per_chat char_daily_avg_30d multi_daily_avg_30d total_daily_avg_30d total_daily_avg_7d char_monthly_krw multi_monthly_krw total_monthly_krw total_7d_runrate_krw");
const statsV3market=one("singleDailyAvg multiDailyAvg directSingleRefDailyAvg observedDaysDirect observedDaysWorker observedDaysMulti monthlyCounterDelta monthlyEstimatedTurns monthlyPaidTurns monthlyConsumedCoins turnGtvMonth assetGtvMonth grossGtvMonth platformFeeMonth recognizedRevenueMonth netRevenueMonth apiCostMonth ipRoyaltyMonth contributionProfitMonth impliedArpChat","", "",
  {market:markets,status,directSingleStatus:status,singleStatus:status,multiStatus:status});
const v3totals=one("singleDailyAvg multiDailyAvg grossGtvMonth platformFeeMonth recognizedRevenueMonth netRevenueMonth contributionProfitMonth netMarginPct overseasNetMonth overseasRecognizedMonth overseasSharePct annualizedRecognizedRevenue annualizedNetRevenue annualizedContribProfit");
const models = {
  v1_worker_char_only:v=>withFields(v,one("rev_per_chat_default overseas_total_mid grand_total_mid overseas_contribution_pct","","",{per_site:x=>four(x,y=>withFields(y,one("revenue_mid")))})),
  v2_site_asp_multi:v=>withFields(v,one("overseas_monthly_krw grand_total_monthly_krw overseas_share_pct overseas_to_kr_ratio_pct","","",{per_site:x=>four(x,y=>withFields(y,statsV2site))})),
  v3_monetization_decomposed:v=>withFields(v,one("","", "includeMulti periodAligned dateMismatchPrevented",{
    status, windowRange:x=>withFields(x,one("","startDate endDate")),
    params:x=>withFields(x,one("assetAddonPct platformFeePct apiCostPct ipRoyaltyPct","","",
      Object.fromEntries(words("turnsPerChatDelta paidTurnRatioPct coinsPerTurn realizedKrwPerCoin").map(k=>[k,y=>four(y,num)])))),
    perMarket:x=>four(x,y=>withFields(y,statsV3market)),totals:x=>withFields(x,v3totals),
    daily:x=>rows(x,y=>withFields(y,one("single_chats multi_chats direct_chats","date"))),
  })),
};
function exactKeys(o,keys,fn){return withFields(o,Object.fromEntries(words(keys).map(k=>[k,x=>fn(x,k)])));}
const validateFresh=one("worker_stale_days","generated_at catalogs_collected_at catalogs_observed_date worker_collected_at worker_observed_date opendart_observed_date kis_observed_date fred_observed_date","worker_stale");
const approvedTop={
  stats:"captured_at source source_tier caveat revenue_nowcast revenue_by_character coin_mix_ramp completion_ceiling growth_cannibalization monthly_index totals_timeseries daily_totals daily_chat_totals characters site_comparison site_traction source_fallback freshness site_revenue",
  validation:"schema_version generated_at mode overall_status summary definitions catalogs checks investor required_caveats",
  "official-signals":"generated_at providers",
  "official-promotions":"generated_at source_tier definition caveat markets history",
  "official-home-banners":"generated_at source_tier definition caveat markets",
};
const permittedScalar=(x,k,samples)=>{
  if(x===null)return null;
  if(typeof x==="number" || typeof x==="boolean")return samples.some(y=>y===null||typeof y===typeof x)?(typeof x==="number"?num(x):bool(x)):undefined;
  if(typeof x!=="string"||text(x)===undefined)return undefined;
  if(/(?:image|thumbnail|asset|video)_url$/.test(k))return samples.includes(x)?(asset(x)??url(x)):undefined;
  if(/(?:url)$/.test(k)||/^source$/.test(k)&&x.startsWith("http"))return asset(x)??url(x);
  if(/(?:_at|_date|_end|_month|Date)$|^(date|as_of)$/.test(k)&&iso(x)!==undefined)return x;
  if(/(?:status)$/.test(k)&&status(x)!==undefined)return x;
  if(/^(?:receipt_no|ticker|corp_code|reprt_code|bsns_year)$/.test(k)&&/^[0-9A-Z]{1,20}$/.test(x))return x;
  if(/^(?:month|quarter)$/.test(k)&&/^\d{4}[- ]?(?:\d{2}|Q[1-4])$/.test(x))return x;
  if(k==="source_id"&&sourceID(x)!==undefined)return x;
  return samples.includes(x)?x:undefined;
};
function limited(x,samples,k="",depth=0){
  if(depth>14 || !samples.length)return undefined;
  if(Array.isArray(x)){
    const schema=samples.filter(Array.isArray).flat();
    if(!samples.some(Array.isArray))return undefined;
    return x.map(v=>limited(v,schema,k,depth+1)).filter(v=>v!==undefined);
  }
  if(record(x)){
    const publicObjects=samples.filter(record);
    if(!publicObjects.length)return undefined;
    const out={};
    for(const [key,v] of entries(x)){
      if(bannedKey.test(key))continue;
      const observed=publicObjects.filter(z=>Object.hasOwn(z,key)).map(z=>z[key]);
      const item=limited(v,observed,key,depth+1);
      if(item!==undefined)out[key]=item;
    }
    return out;
  }
  return permittedScalar(x,k,samples);
}
async function readData(root,name,preferJson){
  for(const ext of (preferJson?["json","js"]:["js","json"])){
    const f=join(root,"data",name+"."+ext);
    try{
      const actual=await realpath(f), rel=relative(root,actual);
      if(!rel || rel.startsWith("..") || isAbsolute(rel) || !(await stat(actual)).isFile() || (await stat(actual)).size>32*1024*1024)throw new Error(name+": invalid data file");
      const raw=await readFile(actual,"utf8");
      const match=ext==="js"?raw.match(new RegExp("^\\s*window\\.TOPTOON_"+globals[name]+"\\s*=\\s*(\\{[\\s\\S]*\\});"+(name==="characters"?"(?:\\s*document\\.documentElement\\.dataset\\.dataReady=['\"]true['\"];)?":"")+"\\s*$")):null;
      if(ext==="js"&&!match)throw new Error(name+": invalid JS wrapper");
      let parsed;try{parsed=JSON.parse((match?.[1]??raw).replace(/^\uFEFF/,""));}catch{throw new Error(name+": invalid data JSON");}
      if(!record(parsed))throw new Error(name+": unexpected data shape");
      return parsed;
    }catch(e){if(e.code!=="ENOENT")throw e;}
  }
  throw new Error(name+": missing data");
}
function serial(name,value){
  const json=JSON.stringify(value).replace(/[<\u2028\u2029]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
  return Buffer.from("window.TOPTOON_"+globals[name]+"="+json+";"+(name==="characters"?"document.documentElement.dataset.dataReady='true';":"")+"\n","utf8");
}

export async function exportMirrorData(localRoot,publicRoot){
  const [l,p]=await Promise.all([realpath(localRoot),realpath(publicRoot)]);
  const local=Object.fromEntries(await Promise.all(Object.keys(globals).map(async n=>[n,await readData(l,n,false)])));
  const approvedCharacters=await readData(p,"characters",true);
  const mediaBaseline=new Map((approvedCharacters.records??[]).filter(x=>id(x.character_id)&&markets(x.site)).map(x=>[x.site.toUpperCase()+":"+x.character_id,x]));
  const approved=Object.fromEntries(await Promise.all(Object.keys(approvedTop).map(async n=>[n,await readData(p,n,true)])));
  const catalog=withFields(local.characters,one("","generated_at","",{
    market_snapshots:v=>four(v,x=>withFields(x,one("count","captured_at","",{source:urlFn}))),
    counts:v=>withFields(v,one("kr jp global tw locale_records unique_character_ids")),
    records:v=>rows(v,x=>{
      const chosen=withFields(x,charFields);
      const prior=chosen.site&&mediaBaseline.get(chosen.site.toUpperCase()+":"+chosen.character_id);
      for(const k of ["local_image","safe_video_url"])if(chosen[k]!=null&&prior?.[k]!==chosen[k])delete chosen[k];
      return chosen;
    }).filter(x=>x.character_id&&x.site),
  }));
  if(!catalog.generated_at||!Array.isArray(catalog.records))throw new Error("characters: invalid public snapshot");
  const activity=withFields(local["character-activity"],{...period,
    source_tier:v=>["A","B","C"].includes(v)?v:undefined,freshness:v=>withFields(v,moment),
    history:v=>rows(v,x=>withFields(x,snapshot)),character_history:v=>rows(v,x=>({...withFields(x,tinyHistory),period_status:intervalKind(x.baseline_at,x.captured_at)})),
    markets:v=>four(v,x=>withFields(x,marketActivity)),
  });
  activity.period_status=intervalKind(activity.baseline_at,activity.captured_at);
  activity.definition="Changes between observed public catalog counters; not paid usage.";
  activity.caveat="Intervals crossing midnight or unusually long gaps are not daily totals. Missing and negative values are not zero.";
  const daily=withFields(local["daily-rollup"],one("","generated_at","",{
    source_tier:v=>["A","B","C","B+C"].includes(v)?v:undefined,freshness_status:status,
    history_snapshots:v=>rows(v,x=>withFields(x,snapshot)),direct_daily:v=>rows(v,x=>withFields(x,day)),
    worker_daily:v=>rows(v,x=>withFields(x,one(workerFields+" overseas_delta overseas_pct","date"))),
    calendar_windows:v=>exactKeys(v,"single30d single7d workerSingle30d workerMulti30d workerSingle7d workerMulti7d",x=>withFields(x,windowSpec)),
    direct_30d_span:v=>exactKeys(v,"all kr jp global tw",x=>withFields(x,span)),
    integrity_summary:v=>withFields(v,one("negative_resets_guarded catchup_gaps_excluded cross_day_intervals_excluded","","cross_site_counters_independent")),
  }));
  daily.note="Direct catalog rollups and third-party observations are separate. Incomplete coverage is not zero.";
  const seen=new Set(catalog.records.map(x=>x.site.toUpperCase()+":"+x.character_id));
  for(const [m,v] of entries(activity.markets))for(const x of v.removed_rows??[])if(x.character_id)seen.add(m.toUpperCase()+":"+x.character_id);
  for(const period of activity.character_history??[])for(const [m,ids] of entries(period.markets))for(const key of Object.keys(ids))seen.add(m.toUpperCase()+":"+key);
  const cohort=withFields(local["character-cohort-rollup"],one("total_tracked active_count removed_count","generated_at","",{
    source_tier:v=>["A","B","C"].includes(v)?v:undefined,
    characters:v=>rows(v,x=>withFields(x,cohortRow)).filter(x=>x.character_id&&x.site&&seen.has(x.site.toUpperCase()+":"+x.character_id)),
  }));
  // Ship only the public catalog's aggregate badge counts; never publish flags or row ownership.
  const badgeKeys=new Set(catalog.records.map(x=>x.site.toUpperCase()+":"+x.character_id));
  const badgeFields=new Map();
  for(const row of local.characters.records??[]){
    if(!markets(row.site)||!id(row.character_id)||typeof row.is_official!=="boolean")continue;
    const key=row.site.toUpperCase()+":"+row.character_id;
    if(!badgeKeys.has(key)||badgeFields.has(key))continue;
    badgeFields.set(key,{marked:row.is_official,chats:num(row.chats)});
  }
  const marked=[...badgeFields.values()].filter(x=>x.marked);
  if(badgeFields.size)cohort.public_catalog_badges={
    known:badgeFields.size,marked:marked.length,unmarked:badgeFields.size-marked.length,
    marked_chats:marked.every(x=>x.chats!=null)?marked.reduce((a,x)=>a+x.chats,0):null,
  };
  const out={characters:catalog,"character-activity":activity,"daily-rollup":daily,"character-cohort-rollup":cohort};
  for(const [n, keys] of Object.entries(approvedTop)){
    out[n]=exactKeys(local[n],keys,(v,k)=>limited(v,Object.hasOwn(approved[n],k)?[approved[n][k]]:[],k));
  }
  if(local.stats.revenue_models)out.stats.revenue_models=withFields(local.stats.revenue_models,models);
  if(local.validation.freshness)out.validation.freshness=withFields(local.validation.freshness,validateFresh);
  if(local["official-signals"].freshness)out["official-signals"].freshness=withFields(local["official-signals"].freshness,validateFresh);
  if(record(local.stats.freshness)){
    const eps=local.stats.freshness.endpoints;
    out.stats.freshness=withFields(local.stats.freshness,{...moment,combined_status:status,
      endpoints:v=>exactKeys(v,"monthly_index completion_ceiling totals_timeseries coin_mix_ramp revenue_by_character characters daily_chat_totals daily_totals site_comparison growth_cannibalization revenue_nowcast site_traction",x=>withFields(x,moment)),
      worker_observed_date:iso,worker_latest_date:iso,worker_stale:bool,worker_stale_days:num,
    });
    if(!eps&&Object.keys(out.stats.freshness).length===0)delete out.stats.freshness;
  }
  return new Map(Object.keys(globals).map(n=>["data/"+n+".js",serial(n,out[n])]));
}
