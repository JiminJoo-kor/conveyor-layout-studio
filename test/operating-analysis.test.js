import test from 'node:test';
import assert from 'node:assert/strict';
import {accumulateOperatingTime,operatingAnalysis,renderOperatingAnalysis} from '../src/operating-analysis.js';
import {CadFlowEngine} from '../src/engine.js';
import {buildSimulationReport} from '../src/report.js';
const mock=()=>({nodes:new Map([['a',{id:'a',name:'same'}],['b',{id:'b',name:'same'}]]),state:{t:1,cadTokens:[],warehouses:{},equipmentReliability:{}}});
test('equipment seconds are exclusive and not multiplied by parallel cargo',()=>{
 const e=mock();e.state.cadTokens=[1,2,3].map(id=>({id,nodeId:'a',waitDiagnostic:{reason:'하류 대기',remainingSeconds:3}}));accumulateOperatingTime(e,.02);
 assert.equal(e.state.operatingTimes.a.seconds.waiting,.02);assert.equal(e.state.operatingTimes.b.seconds.idle,.02);
 e.state.cadTokens[0].motionState={velocity:1};accumulateOperatingTime(e,.02);
 e.state.equipmentReliability.a={available:false};accumulateOperatingTime(e,.02);
 const r=e.state.operatingTimes.a;assert.equal(r.seconds.active,.02);assert.equal(r.seconds.fault,.02);assert.equal(Object.values(r.seconds).reduce((a,b)=>a+b),r.elapsed);
 assert.equal(operatingAnalysis(e.state,[...e.nodes.values()]).length,2);
});
test('stored inventory and completed mobile return are not blocked time',()=>{
 const e=mock();e.state.cadTokens=[{nodeId:'a',asrsPhase:'stored',readyAt:Infinity}];e.state.mobileReturns={b:{completedAt:.5}};accumulateOperatingTime(e,1);
 assert.equal(e.state.operatingTimes.a.seconds.stored,1);assert.equal(e.state.operatingTimes.b.seconds.idle,1);
});
test('held stack counts as condition waiting even with no deck token',()=>{
 const e=mock();e.state.stackMachines={a:{phase:'holding',held:[{}],deck:[],outgoing:[]}};accumulateOperatingTime(e,1);assert.equal(e.state.operatingTimes.a.state,'waiting');
});
const fixture=()=>({displayMode:'cad',cargoSpec:{length:.2,width:.1,unit:'m'},equipment:[{id:'cv',type:'conveyor',parameters:{length:1,speed:1,safetyGap:.1}}],cadSchematic:{edges:[]}});
test('integration retains blocked evidence after event trimming and resets cleanly',()=>{
 const e=new CadFlowEngine(fixture(),{simDuration:20});e.state.cadTokens.push(e.prepareToken({id:1,nodeId:'cv',createdAt:0,readyAt:0}));e.step(10);
 const r=e.state.operatingTimes.cv;assert.ok(r.seconds.waiting>5);assert.ok(Math.abs(r.elapsed-e.state.t)<1e-8);
 e.state.events=[];const report=buildSimulationReport(e.layout,e);assert.equal(report.operatingAnalysis[0].seconds.waiting,r.seconds.waiting);assert.match(e.flowDiagnosticText(),/실측 설비 시간/);
 e.reset();assert.deepEqual(operatingAnalysis(e.state,e.layout.equipment),[]);
});
test('same simulated elapsed time gives identical aggregates across playback chunk sizes',()=>{
 const a=new CadFlowEngine(fixture(),{simDuration:20}),b=new CadFlowEngine(fixture(),{simDuration:20});for(let i=0;i<500;i++)a.step(.02);for(let i=0;i<10;i++)b.step(1);assert.deepEqual(a.state.operatingTimes,b.state.operatingTimes);
});
test('long playback chunk accumulation does not lose a fixed tick to rounding',()=>{
 const a=new CadFlowEngine(fixture(),{simDuration:2000}),b=new CadFlowEngine(fixture(),{simDuration:2000});
 for(let i=0;i<90000;i++)a.step(.02);for(let i=0;i<1800;i++)b.step(1);
 assert.equal(a.state.t,b.state.t);assert.equal(a.accumulator,0);assert.equal(b.accumulator,0);assert.deepEqual(a.state.operatingTimes,b.state.operatingTimes);
});
test('unchanged wait reason refreshes countdown without duplicating events',()=>{
 const e=new CadFlowEngine(fixture());e.state.cadTokens=[{id:1,nodeId:'cv'}];let remaining=3;e.waitDiagnosticFor=()=>({reason:'대기',remainingSeconds:remaining});e.updateWaitDiagnostics();remaining=2;e.state.t=1;e.updateWaitDiagnostics();assert.equal(e.state.cadTokens[0].waitDiagnostic.remainingSeconds,2);assert.equal(e.state.cadTokens[0].waitDiagnostic.since,0);assert.equal(e.state.events.filter(x=>x.type==='cargo-wait-started').length,1);
});
test('rendered diagnostic values escape user names and label measured units',()=>{
 const e=mock();accumulateOperatingTime(e,1);const rows=operatingAnalysis(e.state,[{id:'a',name:'<img onerror=bad>'}]);const html=renderOperatingAnalysis(rows);assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);assert.match(html,/설비·초/);
});
