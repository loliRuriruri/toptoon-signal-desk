import test from 'node:test';
import assert from 'node:assert/strict';
import * as mirror from '../scripts/build-local-mirror.mjs';
test('canonical mirror rejects files outside reviewed static and public data paths',()=>{
 assert.equal(typeof mirror.mirrorManifest,'function');
 for(const name of ['.env.local','data/private.json','../app.js','assets/injected.js','x.bin','data/ai-diagnosis.js']){
   assert.throws(()=>mirror.mirrorManifest(new Map([[name,Buffer.from('secret')]])),/approved|path/i);
 }
});
test('mirror same-core manifest and source timestamps are deterministic and fail when absent',()=>{
 const payload=new Map([['data/characters.js',Buffer.from('window.TOPTOON_DATA = {"generated_at":"2026-12-16T14:55:57.298Z","records":[]};')]]);
 const a=mirror.mirrorManifest(payload);
 assert.equal(a.collected_at,'2026-12-16T14:55:57.298Z');
 assert.equal(a.mode,'local-canonical');
 assert.equal(a.files['data/characters.js'].length,64);
 assert.throws(()=>mirror.mirrorManifest(new Map()),/capture|characters/i);
});