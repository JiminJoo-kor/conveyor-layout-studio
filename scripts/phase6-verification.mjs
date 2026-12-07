import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {CadFlowEngine} from '../src/engine.js';
import {HISTORY_LIMITS,historyCount} from '../src/history-memory.js';
const load=path=>JSON.parse(readFileSync(path,'utf8'));
const simple={displayMode:'cad',cargoSpec:{length:.2,width:.1,unit:'m'},equipment:[{id:'in',type:'source',parameters:{injectionInterval:.3,processTime:.02}},{id:'cv',type:'conveyor',parameters:{length:2,speed:2,safetyGap:.1,continuousHandover:1}},{id:'out',type:'sink',parameters:{dischargeTime:.02}}],cadSchematic:{edges:[{from:'in',to:'cv'},{from:'cv',to:'out'}]}};
function run(name,layout,seconds,chunk=1){
 const e=new CadFlowEngine(structuredClone(layout),{simDuration:seconds,randomSeed:42});let injected=0,injectedBoxes=0,peakWip=0;const emit=e.emit.bind(e);
 e.emit=(type,data)=>{if(type==='source-injected'){injected++;injectedBoxes+=Math.max(1,Number(e.nodes.get(data.equipmentId)?.parameters?.initialStackCount)||1);}return emit(type,data);};
 const samples=[],start=performance.now();
 for(let t=0;t<seconds;t+=chunk){e.step(Math.min(chunk,seconds-t));const s=e.state,k=e.getKpis();peakWip=Math.max(peakWip,k.wip);
  assert.equal(new Set(s.cadTokens.map(t=>t.id)).size,s.cadTokens.length,`${name}: duplicate token`);
  assert.ok(s.cadTokens.every(t=>e.nodes.has(t.nodeId)),`${name}: missing owner`);
  if(layout.equipment.some(n=>n.equipmentRole==='boxStacker'||n.equipmentRole==='boxDestacker'))assert.equal(injectedBoxes,k.wip+k.completedBoxes,`${name}: box conservation`);
  else assert.equal(injected,s.cadTokens.length+k.completedCount,`${name}: cargo conservation`);
  for(const [key,limit] of Object.entries(HISTORY_LIMITS))assert.ok((s[key]?.length||0)<=limit,`${name}: ${key} history cap`);
  for(const row of Object.values(s.operatingTimes||{}))assert.ok(Math.abs(Object.values(row.seconds).reduce((a,b)=>a+b,0)-s.t)<1e-6,`${name}: state time sum`);
  for(const warehouse of Object.values(s.warehouses))for(const r of Object.values(warehouse.resources))assert.ok(r.lines.filter(line=>e.stackerLineActive(warehouse,line)).length<=1,`${name}: resource overlap`);
  if(t%300<chunk||t+chunk>=seconds){global.gc?.();samples.push({seconds:s.t,heapMiB:process.memoryUsage().heapUsed/1048576,events:s.events.length,completedRetained:s.completedProducts.length,transfers:e.controlSignals.transfers.size});}
 }
 const k=e.getKpis(),result={name,seconds:e.state.t,wallSeconds:(performance.now()-start)/1000,injected,injectedBoxes,completed:k.completedCount,completedBoxes:k.completedBoxes,wip:k.wip,peakWip,eventCount:historyCount(e.state,'events'),samples};
 console.log(JSON.stringify(result));return {result,e};
}
const results=[];
const long=run('continuous conveyor 2 hours',simple,7200);results.push(long.result);
const steady=long.result.samples.filter(x=>x.seconds>=1800),growth=steady.at(-1).heapMiB-steady[0].heapMiB;assert.ok(growth<12,`post-warmup retained heap growth ${growth} MiB`);
for(const path of ['test/fixtures/phase4-shared-stackers.json','test/fixtures/generic-two-warehouses.json','examples/empty-box-stack-line.json'])results.push(run(path,load(path),900).result);
// The original two-warehouse fixture intentionally connects different in/out
// product ports: retained inventory is expected, not evidence of throughput.
const matched=load('test/fixtures/generic-two-warehouses.json');
matched.cadSchematic.edges.find(e=>e.from==='w1').fromPort='product-2-out';
matched.cadSchematic.edges.find(e=>e.from==='w2').fromPort='product-1-out';
const paired=run('two warehouses with matching in/out product ports',matched,900);
assert.ok(paired.result.completed>0);assert.ok(Object.values(paired.e.state.warehouses).every(w=>w.retrievals>0));results.push(paired.result);
const a=run('playback chunks .02',simple,120,.02),b=run('playback chunks 1',simple,120,1);assert.deepEqual(a.e.state.operatingTimes,b.e.state.operatingTimes);assert.deepEqual(a.e.getKpis(),b.e.getKpis());results.push(a.result,b.result);
writeFileSync('docs/audit/phase6-runtime-results.json',JSON.stringify({date:'2026-12-07',runtime:process.version,scope:'Synthetic engine-only fixed-step scenarios; heap measured after explicit GC, not browser/GPU memory.',postWarmupHeapGrowthMiB:growth,results},null,2));
