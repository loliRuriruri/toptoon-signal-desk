import { cp, lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const approved = new Set(["index.html","app.js","analytics-core.js","styles.css",
 ...("characters character-activity daily-rollup character-cohort-rollup stats validation official-signals official-promotions official-home-banners".split(" ").map(n=>"data/"+n+".js"))]);
const required = ["index.html","app.js","styles.css","analytics-core.js","data/characters.js","data/character-activity.js","data/daily-rollup.js","data/stats.js"];
const url="https://toptoon-signal-desk.pages.dev/";
const hash=b=>createHash("sha256").update(b).digest("hex");
const encode=j=>Buffer.from(JSON.stringify(j,null,2)+"\n");
function unwrap(bytes) {
 const s=String(bytes).trim().replace(/^window\.[A-Z0-9_]+\s*=\s*/,"")
   .replace(/;\s*document\.documentElement\.dataset\.dataReady\s*=\s*['"]true['"]\s*;?\s*$/,"")
   .replace(/;\s*$/,"");
 try { return JSON.parse(s); } catch { throw new Error("Invalid mirror JSON wrapper (contents withheld)"); }
}
const mediaExt=p=>[".jpg",".jpeg",".png",".webp",".avif",".gif"].includes(extname(p).toLowerCase());
const market={KR:"kr",JP:"jp",TW:"tw",GLOBAL:"global"};
const key=r=>r.site+":"+r.character_id;
const cleanLeaf=p=>basename(String(p||"").replaceAll("\\","/"));
export function mirrorManifest(files){
 const entries={};let size=0;
 for(const [n,b] of [...files].sort(([a],[b])=>a.localeCompare(b))){
  if(!approved.has(n)||!Buffer.isBuffer(b))throw new Error("Unapproved mirror path/type: "+n);
  if(!b.length||b.length>8388608)throw new Error("Invalid mirror file size: "+n);
  size+=b.length;entries[n]=hash(b);
 }
 if(size>33554432)throw new Error("Mirror total size limit exceeded");
 const cap=files.has("data/characters.js")?unwrap(files.get("data/characters.js")).generated_at:null;
 if(typeof cap!=="string"||!Number.isFinite(Date.parse(cap)))throw new Error("Invalid mirror characters capture time");
 return {schema:1,mode:"local-canonical",collected_at:cap,files:entries};
}
async function safe(base,rel){
 const path=resolve(base,rel);
 if(!path.startsWith(base+sep)||(await realpath(path))!==path)throw new Error("Invalid mirror file path: "+rel);
 const s=await lstat(path);if(!s.isFile()||s.isSymbolicLink())throw new Error("Non-regular mirror file: "+rel);
 return path;
}
async function optional(rel){try{return await safe(root,rel);}catch(e){if(e.code==="ENOENT")return null;throw e;}}
async function readMirror(mirror){
 const m=JSON.parse(await readFile(await safe(mirror,"manifest.json"),"utf8"));
 if(m.schema!==1||m.mode!=="local-canonical"||!m.files||typeof m.files!=="object")throw new Error("Invalid canonical mirror manifest");
 const files=new Map();
 for(const [n,d] of Object.entries(m.files)){
  if(!approved.has(n)||!/^[a-f0-9]{64}$/.test(d))throw new Error("Unapproved mirror manifest path or hash");
  const b=await readFile(await safe(mirror,n));
  if(hash(b)!==d)throw new Error("Mirror hash mismatch: "+n);
  files.set(n,b);
 }
 for(const n of required)if(!files.has(n))throw new Error("Required mirror file missing: "+n);
 if(mirrorManifest(files).collected_at!==m.collected_at)throw new Error("Mirror capture time does not match manifest");
 return {m,files};
}
async function exportSnapshot(source){
 const local=resolve(source||".");if(!source||local===root)throw new Error("A distinct explicit local snapshot root is required");
 const {exportMirrorUI}=await import("./mirror-ui.mjs");
 const {exportMirrorData}=await import("./mirror-data.mjs");
 const files=new Map([...(await exportMirrorUI(local,root)),...(await exportMirrorData(local,root))]);
 const m=mirrorManifest(files);
 for(const n of required)if(!files.has(n))throw new Error("Required export file missing: "+n);
 const dest=join(root,"mirror-source");
 try{
  const before=JSON.parse(await readFile(await safe(dest,"manifest.json"),"utf8"));
  if(Date.parse(m.collected_at)<Date.parse(before.collected_at))throw new Error("Newer local-canonical snapshot already on main");
  if(m.collected_at===before.collected_at&&m.files["data/characters.js"]!==before.files["data/characters.js"])throw new Error("Same observation time but different catalog payload; capture a new snapshot");
 }catch(e){if(e.code!=="ENOENT")throw e;}
 await mkdir(join(dest,"data"),{recursive:true});
 if(await realpath(dest)!==dest||await realpath(join(dest,"data"))!==join(dest,"data"))throw new Error("Aliased mirror directory");
 for(const [n,b] of files){try{await safe(dest,n);}catch(e){if(e.code!=="ENOENT")throw e;}await writeFile(join(dest,n),b);}
 await writeFile(join(dest,"manifest.json"),encode(m));
 console.log("Exported "+files.size+" explicitly approved source files; "+m.collected_at);
}
async function build(){
 const {m,files}=await readMirror(join(root,"mirror-source"));
 const out=join(root,"dist-public");
 if(out!==root+sep+"dist-public")throw new Error("Unexpected output");
 try{const st=await lstat(out);if(!st.isDirectory()||st.isSymbolicLink()||await realpath(out)!==out)throw new Error("Refusing aliased build output");await rm(out,{recursive:true});}
 catch(e){if(e.code!=="ENOENT")throw e;}
 await mkdir(join(out,"data"),{recursive:true});
 const c=unwrap(files.get("data/characters.js"));
 const reference=JSON.parse(await readFile(join(root,"data","characters.json"),"utf8"));
 const known=new Map((reference.records||[]).map(r=>[key(r),r]));
 const map={}, seen=new Set();let missing=0;
 for(const r of c.records||[]){
   if(!r.local_image)continue;
   const region=market[r.site], visible=known.get(key(r)), leaf=cleanLeaf(visible?.local_image);
   if(!region||!mediaExt(leaf)){missing++;continue;}
   const path=await optional("assets/"+region+"/"+leaf);if(!path){missing++;continue;}
   const bytes=await readFile(path);
   const served="assets/shared/"+hash(bytes).slice(0,20)+extname(leaf).toLowerCase();
   map[region+"/"+cleanLeaf(r.local_image)]=served;
   if(!seen.has(served)){seen.add(served);await mkdir(join(out,"assets","shared"),{recursive:true});await writeFile(join(out,served),bytes);}
 }
 if(files.has("data/official-home-banners.js")){
   const ref=JSON.parse(await readFile(join(root,"data","official-home-banners.json"),"utf8"));
   const approvedBanners=new Set(Object.values(ref.markets||{}).flatMap(x=>x?.items||[]).map(b=>b.image_url));
   const banners=unwrap(files.get("data/official-home-banners.js"));
   for(const row of Object.values(banners.markets||{}).flatMap(x=>x?.items||[])){
     const n=row.image_url;
     if(typeof n!=="string"||!/^assets\/home-banners\/(?:kr|jp|global|tw)\/[^/]+$/.test(n)||!mediaExt(n)||!approvedBanners.has(n))continue;
     const asset=await optional(n);if(!asset)continue;
     await mkdir(join(out,...n.split("/").slice(0,-1)),{recursive:true});await cp(asset,join(out,...n.split("/")));
   }
 }
 files.set("data/image-map.js",Buffer.from("window.TOPTOON_IMAGE_MAP="+JSON.stringify(map)+";\n"));
 const version=hash(Buffer.concat([...files].sort(([a],[b])=>a.localeCompare(b)).map(([,b])=>b))).slice(0,12);
 let html=String(files.get("index.html"));
 if(/id=["'](?:settings-view|api-settings-form)["']|data-view=["']settings["']|\bai-analysis-panel\b/i.test(html))throw new Error("Local admin markup leaked into mirror");
 html=html.replace(/<script src="data\/characters\.js"(?: defer)?><\/script>/,'<script src="data/image-map.js" defer></script>\n    <script src="data/characters.js" defer></script>');
 for(const [,ref] of html.matchAll(/(?:src|href)="((?:data\/)?[\w-]+\.(?:js|css))"/g)){
   if(!files.has(ref))throw new Error("Mirror HTML references an omitted asset: "+ref);
 }
 for(const n of files.keys())if(n!=="index.html")html=html.replaceAll('="'+n+'"','="'+n+'?v='+version+'"');
 html=html.replace("</head>",'<meta name="toptoon-snapshot" content="local-canonical:'+m.collected_at+'">\n</head>');
 files.set("index.html",Buffer.from(html));
 const snapshot={version,mode:m.mode,collected_at:m.collected_at,characters:(c.records||[]).length,assets:seen.size,missing_images:missing,files:Object.fromEntries([...files].map(([n,b])=>[n,hash(b)]))};
 files.set("snapshot.json",encode(snapshot));
 for(const [n,b] of files)await writeFile(join(out,n),b);
 await cp(await safe(root,"public-worker.js"),join(out,"_worker.js"));
 await writeFile(join(out,"robots.txt"),"User-agent: *\nAllow: /\n");
 await writeFile(join(out,"_headers"),["/*","  Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'","  X-Content-Type-Options: nosniff","  Referrer-Policy: strict-origin-when-cross-origin","  X-Frame-Options: DENY","  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()","/data/*","  Cache-Control: public, max-age=300","/snapshot.json","  Cache-Control: no-store","/assets/*","  Cache-Control: public, max-age=604800","\n"].join("\n"));
 console.log(JSON.stringify(snapshot));
}
async function verify(){
 const expected=JSON.parse(await readFile(join(root,"dist-public","snapshot.json"),"utf8"));
 const get=async (file)=>{
   const r=await fetch(url+file+"?mirror="+expected.version+"&audit="+Date.now(),{headers:{"cache-control":"no-cache"},signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw new Error("Public mirror HTTP "+r.status+" for "+file);
   return Buffer.from(await r.arrayBuffer());
 };
 for(let i=0;i<14;i++){
  try{
   const live=JSON.parse(String(await get("snapshot.json")));
   if(live.version!==expected.version||live.collected_at!==expected.collected_at||live.mode!=="local-canonical")throw new Error("Public canonical marker does not match local artifact");
   await Promise.all(Object.entries(expected.files).map(async([n,v])=>{
     if(hash(await get(n==="index.html"?"":n))!==v)throw new Error("Public file differs: "+n);
   }));
   console.log("Verified canonical local snapshot "+expected.version+" "+expected.collected_at);return;
  }catch(e){if(i===13)throw e;await new Promise(r=>setTimeout(r,5000));}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==="--build")await build();
 else if(process.argv[2]==="--export")await exportSnapshot(process.argv[3]);
 else if(process.argv[2]==="--verify-live")await verify();
 else throw new Error("Use --export <local root> | --build | --verify-live");
}
