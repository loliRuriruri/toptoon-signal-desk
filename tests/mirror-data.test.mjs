import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { exportMirrorData } from "../scripts/mirror-data.mjs";

const stamp = "2026-12-16T14:39:20.405Z", earlier = "2026-12-16T05:53:34.455Z";
const names = {
  characters:"DATA","character-activity":"CHARACTER_ACTIVITY","daily-rollup":"DAILY_ROLLUP","character-cohort-rollup":"CHARACTER_COHORT_ROLLUP",
  stats:"STATS",validation:"VALIDATION","official-signals":"OFFICIAL_SIGNALS","official-promotions":"OFFICIAL_PROMOTIONS",
  "official-home-banners":"OFFICIAL_HOME_BANNERS","ai-diagnosis":"AI_DIAGNOSIS",
};
const local = {
  characters:{generated_at:stamp,counts:{kr:1},records:[{character_id:42,site:"KR",locale:"ko-KR",character_name:"Public label",
    detail_url:"https://chat.toptoon.com/detail/character/42",local_image:"images_kr/042_public.jpg",safe_video_url:"https://showcase.chat.toptoon.com/character/42/video-thumbnail/public.mp4",one_line_intro:"private-story",detailed_intro:"private-story",custom_world_summary:"private-story",views:160,chats:21,member_id:123,secret_note:"NEVER-PUBLISH",badges:["private"]}]},
  "character-activity":{captured_at:stamp,baseline_at:earlier,interval_seconds:31546,freshness:{collected_at:stamp,stale:false,token:"NEVER-PUBLISH"},
    character_history:[{captured_at:stamp,baseline_at:earlier,interval_seconds:31546,markets:{kr:{42:[11,7],43:[null,-2],44:[0,0],ownership:[1,2]}}}]},
  "daily-rollup":{generated_at:stamp,direct_daily:[{date:"2026-12-16",total_chats_delta:4549,kr_chats_delta:2633,
    jp_chats_delta:null,interval_keys:[earlier,stamp,"NEVER-PUBLISH"],private_note:"NEVER-PUBLISH"}],
    calendar_windows:{single7d:{observedDays:4,sum:23216,values:[{date:"2026-12-11",value:null,observed:false}]}},wrong:99},
  "character-cohort-rollup":{generated_at:stamp,characters:[{site:"KR",character_id:42,character_name:"Public label",latest_chats:21,
    milestones:{d7:{chats:7,recorded_at:stamp},token:{chats:123}},member_id:123}]},
  stats:{captured_at:stamp,site_traction:{daily:[{date:"2026-12-16",kr_delta:2633,custom:42,secret:"NEVER-PUBLISH"}]},
    revenue_models:{v3_monetization_decomposed:{status:"PARTIAL",daily:[{date:"2026-12-16",single_chats:4549, private_guess:111}]}},random:1},
  validation:{generated_at:stamp,summary:{pass:4},checks:[{id:"check-safe",label:"Approved label",note:"NEVER-PUBLISH",status:"WARN",observed:2}],
   freshness:{catalogs_collected_at:stamp,worker_stale:true,private_note:"NEVER-PUBLISH"}},
  "official-signals":{generated_at:stamp,providers:{kis:{status:"ok",quote:{price:2080,note:"NEVER-PUBLISH"},broker_token_status:{remaining_seconds:6}}}},
  "official-promotions":{generated_at:stamp,markets:{kr:{status:"verified",items:[{character_id:42,detail_url:"https://private.test/detail?secret=x",headline:"Approved headline"}],homepage_error:"NEVER-PUBLISH"}}},
  "official-home-banners":{generated_at:stamp,markets:{kr:{status:"ok",items:[{banner_id:9,title:"Approved banner",image_url:"assets/home-banners/kr/banner.png",source_image_url:"https://private.test/src"}]}}},
  "ai-diagnosis":{analysis:"NEVER-PUBLISH"},
};
const approved={...local,
  stats:{captured_at:earlier,site_traction:{daily:[{date:"2026-11-19",kr_delta:44}]}},
  validation:{generated_at:earlier,summary:{pass:2},checks:[{id:"check-safe",label:"Approved label",note:"Historical safe note",status:"ok",observed:1}]},
  "official-signals":{generated_at:earlier,providers:{kis:{status:"ok",quote:{price:100},broker_token_status:{remaining_seconds:10}}}},
  "official-promotions":{generated_at:earlier,markets:{kr:{status:"verified",homepage_error:null,items:[{character_id:42,detail_url:"https://chat.toptoon.com/detail/character/42",headline:"Approved headline"}]}}},
  "official-home-banners":{generated_at:earlier,markets:{kr:{status:"ok",items:[{banner_id:9,title:"Approved banner",image_url:"assets/home-banners/kr/banner.png"}]}}},
};
async function roots(t) {
  const dir=await mkdtemp(join(tmpdir(),"mirror-data-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const l=join(dir,"local"),p=join(dir,"published");for(const dir of [l,p])await mkdir(join(dir,"data"),{recursive:true});
  for(const [root,input] of [[l,local],[p,approved]]) for(const [file,value] of Object.entries(input)) {
    await writeFile(join(root,"data",file+".js"),"window.TOPTOON_"+names[file]+"="+JSON.stringify(value)+";\n");
  }
  return [l,p];
}
const parsed=(a,file)=>JSON.parse(a.get("data/"+file+".js").toString().match(/=\s*(\{[\s\S]*\});/)[1]);

test("exports only projected wrappers, never secret local keys or AI diagnosis",async t=>{
  const args=await roots(t), data=await exportMirrorData(...args);
  assert.ok(data instanceof Map);
  assert.deepEqual([...data.keys()].sort(),Object.keys(names).filter(n=>n!=="ai-diagnosis").map(n=>"data/"+n+".js").sort());
  assert.equal([...data.values()].every(x=>Buffer.isBuffer(x)),true);
  const joined=Buffer.concat([...data.values()]).toString();
  assert.doesNotMatch(joined,/NEVER-PUBLISH|member_id|broker_token_status|private_guess|private\.test|homepage_error|ownership|private-story/);
  assert.equal(parsed(data,"characters").records[0].character_name,"Public label");
  assert.equal(parsed(data,"characters").records[0].local_image,"images_kr/042_public.jpg");
  assert.match(parsed(data,"characters").records[0].safe_video_url,/\/public\.mp4$/);
  assert.equal(parsed(data,"stats").site_traction.daily[0].kr_delta,2633);
  assert.equal(parsed(data,"official-signals").providers.kis.quote.price,2080);
});
test("retains exact rollup, shared IDs and null versus zero without synthesizing periods",async t=>{
  const data=await exportMirrorData(...await roots(t));
  const daily=parsed(data,"daily-rollup");
  assert.equal(daily.generated_at,stamp);assert.equal(daily.direct_daily[0].total_chats_delta,4549);
  assert.deepEqual(daily.direct_daily[0].interval_keys,[earlier,stamp]);
  assert.equal(daily.direct_daily[0].jp_chats_delta,null);
  assert.deepEqual(daily.calendar_windows.single7d.values,[{date:"2026-12-11",value:null,observed:false}]);
  const h=parsed(data,"character-activity").character_history[0];
  assert.deepEqual(h.markets.kr,{42:[11,7],43:[null,-2],44:[0,0]});
  assert.equal(parsed(data,"character-cohort-rollup").characters[0].milestones.d7.chats,7);
});
test("invalid or executable wrapper fails closed before exporting",async t=>{
  const [l,p]=await roots(t);
  await writeFile(join(l,"data","stats.js"),'window.TOPTOON_STATS={}; throw Error("extra");');
  await assert.rejects(exportMirrorData(l,p),/wrapper/i);
});

test("a new local media URL does not expand the approved public asset set",async t=>{
  const [l,p]=await roots(t);
  const changed=structuredClone(local.characters);
  changed.records[0].local_image="images_kr/new.jpg";
  changed.records[0].safe_video_url="https://showcase.chat.toptoon.com/character/42/video-thumbnail/new.mp4";
  await writeFile(join(l,"data","characters.js"),"window.TOPTOON_DATA="+JSON.stringify(changed)+";");
  const x=parsed(await exportMirrorData(l,p),"characters").records[0];
  assert.equal(x.local_image,undefined);assert.equal(x.safe_video_url,undefined);
});
test("publishes only aggregated official catalog badge counts, without per-row badge flags",async t=>{
  const [l,p]=await roots(t);
  const marked={...local.characters,records:[{...local.characters.records[0],is_official:true}]};
  await writeFile(join(l,"data","characters.js"),"window.TOPTOON_DATA="+JSON.stringify(marked)+";\n");
  const data=await exportMirrorData(l,p);
  const aggregate=parsed(data,"character-cohort-rollup").public_catalog_badges;
  assert.deepEqual(aggregate,{known:1,marked:1,unmarked:0,marked_chats:21});
  assert.equal(Object.hasOwn(parsed(data,"characters").records[0],"is_official"),false);
});
