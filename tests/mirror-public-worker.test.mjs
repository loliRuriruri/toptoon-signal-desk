import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../public-worker.js';
test('shared runtime exposes only approved asset paths and no local API',async()=>{
 const asked=[];
 const env={ASSETS:{fetch:async r=>{asked.push(new URL(r.url).pathname);return new Response('static');}}};
 const base='https://test.invalid';
 for(const p of ['/.env','/api/integrations/status','/api/deploy/run','/data/raw.json','/data/ai-diagnosis.js','/mirror-source/manifest.json','/research-private/']){
  assert.equal((await worker.fetch(new Request(base+p),env)).status,404);
 }
 assert.equal((await worker.fetch(new Request(base+'/snapshot.json',{method:'POST'}),env)).status,405);
 for(const p of ['/','/snapshot.json','/data/daily-rollup.js','/analytics-core.js','/assets/shared/0123456789abcdef0123.webp']){
  assert.equal((await worker.fetch(new Request(base+p),env)).status,200);
 }
 assert.equal(asked.length,5);
});