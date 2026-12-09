import test from 'node:test';
import assert from 'node:assert/strict';
import {saveMemoryRecord,loadMemoryRecord} from '../docs/audit/browser-memory-storage.js';
test('persisted memory evidence survives a new reader with original times and bounded samples',()=>{
 const values=new Map(),storage={setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)};
 const samples=Array.from({length:1900},(_,i)=>({wallSeconds:i*5,visibility:i===1800?'hidden':'visible'}));
 assert.equal(saveMemoryRecord(storage,{startedUtc:'original',samples}),true);
 const restored=loadMemoryRecord(storage);assert.equal(restored.startedUtc,'original');assert.equal(restored.samples.length,1800);
 assert.equal(restored.samples[0].wallSeconds,500);assert.equal(restored.samples[1700].visibility,'hidden');
});
test('blocked storage and corrupt data do not crash measurement',()=>{
 assert.equal(saveMemoryRecord({setItem(){throw Error('quota');}},{samples:[]}),false);
 assert.equal(loadMemoryRecord({getItem:()=>'{bad'}),null);
 assert.equal(loadMemoryRecord({getItem:()=>'{"samples":{}}'}),null);
});
