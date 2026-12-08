import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {CadFlowEngine} from '../src/engine.js';
import {HISTORY_LIMITS,historyCount} from '../src/history-memory.js';
const layout=JSON.parse(readFileSync('test/fixtures/browser-long-stack.json','utf8'));
const engine=new CadFlowEngine(structuredClone(layout),{simDuration:7200,randomSeed:42});
let injectedBoxes=0;const eventCounts={},warningExamples=[],originalEmit=engine.emit.bind(engine);
engine.emit=(type,data)=>{eventCounts[type]=(eventCounts[type]||0)+1;if(/timeout|fault|error/.test(type)&&warningExamples.length<5)warningExamples.push({type,...data});if(type==='source-injected')injectedBoxes+=Math.max(1,Number(engine.nodes.get(data.equipmentId)?.parameters?.initialStackCount)||1);return originalEmit(type,data);};
const samples=[],started=performance.now();
for(let second=0;second<7200;second++){
 engine.step(1);const state=engine.state,kpi=engine.getKpis();
 assert.equal(injectedBoxes,kpi.completedBoxes+kpi.wip,'boxes must remain conserved through split/stack/exchange');
 assert.equal(new Set(state.cadTokens.map(t=>t.id)).size,state.cadTokens.length);
 for(const [key,limit] of Object.entries(HISTORY_LIMITS))assert.ok((state[key]?.length||0)<=limit,key);
 assert.ok(engine.controlSignals.transfers.size<=state.cadTokens.length+layout.equipment.length);
 if(second%300===299){global.gc?.();samples.push({simulationSeconds:state.t,heapMiB:process.memoryUsage().heapUsed/1048576,wip:kpi.wip,completedBoxes:kpi.completedBoxes,eventRecords:state.events.length,completedRecords:state.completedProducts.length,signalRecords:engine.controlSignals.transfers.size});}
}
const kpi=engine.getKpis(),steady=samples.filter(s=>s.simulationSeconds>=1800);
const growth=steady.at(-1).heapMiB-steady[0].heapMiB;
assert.ok(kpi.completedBoxes>0);assert.ok(growth<12);
assert.equal(eventCounts['simulation-stall-detected']||0,0,'normal timed stack operations must not be diagnosed as stalled');
const result={scope:'Engine-only, explicit GC; browser measurement is recorded separately.',simulationSeconds:engine.state.t,wallSeconds:(performance.now()-started)/1000,injectedBoxes,completedBoxes:kpi.completedBoxes,completed:kpi.completedCount,wip:kpi.wip,totalEvents:historyCount(engine.state,'events'),postWarmupHeapGrowthMiB:growth,eventCounts,warningExamples,samples};
writeFileSync('docs/audit/long-stack-engine-results.json',JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
