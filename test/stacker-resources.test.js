import {resizedStackerAssignments} from '../src/stacker-resources.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CadFlowEngine,asrsTargetCell} from '../src/engine.js';
import {stationId} from '../src/asrs-stations.js';
import {validateFlowGraph} from '../src/flow-graph.js';
import {asrsSceneModel} from '../src/asrs-monitor.js';
import {projectSnapshot} from '../src/project-save.js';
const fixture=(count=1)=>({displayMode:'cad',cargoSpec:{length:.2,width:.1,weight:1,unit:'m'},equipment:[{id:'rack',type:'asrs',parameters:{productTypes:3,zoneNames:['A','B','C'],stackerCount:count,infeedBufferCount:1,outfeedBufferCount:1,rows:1,columns:4,levels:1,columnPitch:.2,travelSpeed:3,travelAcceleration:3,travelDeceleration:3,forkStroke:.1,forkSpeed:2,putawayTime:.1,retrievalTime:.1,infeedTime:.1,outfeedTime:.1,modeChangeTime:0,stationConveyorSpeed:2}},...['A','B','C'].map(id=>({id,type:'sink',parameters:{dischargeTime:.02}}))],cadSchematic:{edges:['A','B','C'].map((to,index)=>({from:'rack',to,fromPort:`product-${index+1}-out`}))}});
function stored(e,key,id,slot=0){const zone=e.state.asrs.zones[key],rack=e.nodes.get('rack');zone.inventory++;zone.occupiedSlots[slot]=true;e.state.asrs.inventory++;const token=e.prepareToken({id,nodeId:'rack',flowKey:key,storageFlowKey:key,cargoType:key,asrsPhase:'stored',asrsTarget:asrsTargetCell(rack,slot),readyAt:Infinity,createdAt:0});e.state.cadTokens.push(token);return token;}
function buffered(e,index,id){const station=e.nodes.get(stationId('rack',index,'in')),key=['A','B','C'][index],token=e.prepareToken({id,nodeId:station.id,flowKey:key,cargoType:key,readyAt:0,createdAt:0});token.motion=e.createMotion(station,station.parameters.length,{velocity:0},token);token.motionState=token.motion.controller.snapshot();token.progress=token.motionState.position/token.motion.distance;e.state.cadTokens.push(token);return token;}
function run(e,seconds=80){for(let i=0;i<seconds/.02;i++){e.step(.02);for(const resource of Object.values(e.state.asrs.resources)){const active=resource.lines.filter(key=>e.stackerLineActive(e.state.asrs,key));assert.ok(active.length<=1,JSON.stringify({time:e.state.t,active,resource}));}}}
test('configured one/two/three stackers bound concurrency while all lines discharge',()=>{
 for(const count of [1,2,3]){const e=new CadFlowEngine(fixture(count),{simDuration:100});e.sources=[];['A','B','C'].forEach((key,index)=>stored(e,key,index+1));run(e);assert.equal(e.state.asrs.stackerCount,count);assert.equal(e.state.completedProducts.length,3,e.flowDiagnosticText());assert.equal(e.state.asrs.inventory,0);}
});
test('shared stacker processes inbound and outbound without double ownership',()=>{
 const e=new CadFlowEngine(fixture(),{simDuration:150});e.sources=[];['A','B','C'].forEach((key,index)=>{stored(e,key,index+1,2);buffered(e,index,index+11);});run(e,140);
 assert.equal(e.state.asrs.putaways,3);assert.equal(e.state.completedProducts.length,6,e.flowDiagnosticText());assert.equal(e.state.cadTokens.length,0);
});
test('ready lines rotate fairly before the first line takes another stored load',()=>{
 const e=new CadFlowEngine(fixture(),{simDuration:100});e.sources=[];['A','B','C'].forEach((key,index)=>{stored(e,key,index*2+1,0);stored(e,key,index*2+2,2);});run(e);
 const starts=e.state.events.filter(x=>x.type==='asrs-retrieval-start').map(x=>x.zone);assert.equal(new Set(starts.slice(0,3)).size,3,JSON.stringify(starts));assert.equal(e.state.completedProducts.length,6);
});
test('unrelated stackers continue when one line holds cargo at blocked outfeed',()=>{
 const e=new CadFlowEngine(fixture(3),{simDuration:100});e.sources=[];['A','B','C'].forEach((key,index)=>stored(e,key,index+1));e.reliabilityFor(e.nodes.get('A')).downRemaining=100;run(e,60);
 assert.equal(e.state.completedProducts.length,2);assert.ok(e.state.cadTokens.some(t=>t.id===1));
});
test('line change time affects shared resource turnover and reset clears leases',()=>{
 const times=[];for(const delay of [0,3]){const l=fixture();l.equipment[0].parameters.stackerLineChangeTime=delay;const e=new CadFlowEngine(l,{simDuration:100});e.sources=[];stored(e,'A',1);stored(e,'B',2);run(e);times.push(e.state.completedProducts.at(-1).completedAt);e.reset();assert.ok(Object.values(e.state.asrs.resources).every(r=>!r.owner&&r.lastLine===null));}assert.ok(times[1]-times[0]>=2.9);
});
test('explicit resource assignments and invalid assignments are validated',()=>{
 const l=fixture(2);l.equipment[0].parameters.stackerResourceAssignments={0:2,1:1,2:2};const e=new CadFlowEngine(l);assert.deepEqual(e.state.asrs.resources[2].lines,['A','C']);
 for(const assignments of [{0:3},{4:1},{0:1.5}]){l.equipment[0].parameters.stackerResourceAssignments=assignments;assert.equal(validateFlowGraph(l).valid,false);}
});
test('mode change timer pauses during warehouse fault',()=>{
 const l=fixture();l.equipment[0].parameters.modeChangeTime=3;const e=new CadFlowEngine(l);e.sources=[];stored(e,'A',1);e.step(.02);const line=e.state.asrs.stackers.A,before=line.availableAt-e.state.t;e.reliabilityFor(e.nodes.get('rack')).downRemaining=2;for(let i=0;i<40;i++)e.step(.02);assert.ok(Math.abs(line.availableAt-e.state.t-before)<.021);
});
test('disconnected outfeed does not consume shared resource with an unfinishable retrieval',()=>{
 const l=fixture();l.cadSchematic.edges=[];const e=new CadFlowEngine(l);e.sources=[];stored(e,'A',1);buffered(e,1,2);run(e,40);
 assert.equal(e.state.events.filter(x=>x.type==='asrs-retrieval-start').length,0);assert.equal(e.state.asrs.zones.B.putaways,1);
});
test('PLC completion acknowledgement keeps the shared resource until confirmed',()=>{
 const l=fixture();Object.assign(l.equipment[0].parameters,{handoverAckTime:3});const e=new CadFlowEngine(l,{simDuration:100});e.sources=[];stored(e,'A',1);stored(e,'B',2);run(e);
 const complete=e.state.events.find(x=>x.type==='plc-complete'&&x.equipmentId==='rack'),acquire=e.state.events.find(x=>x.type==='stacker-resource-acquired'&&x.zone==='B');assert.ok(complete);assert.ok(acquire.t>=complete.t+3-1e-8);
});
test('shared LIVE scene shows a single physical crane and preserves line inventories',()=>{
 const e=new CadFlowEngine(fixture());e.sources=[];stored(e,'A',1);stored(e,'B',2);e.step(1);
 const model=asrsSceneModel(e.nodes.get('rack'),e.state,()=>'#00ffff');assert.equal(model.zones.length,3);assert.equal(model.zones.filter(z=>z.resourcePresent).length,1);assert.equal(new Set(model.zones.map(z=>z.stackerId)).size,1);
});
test('resource count mapping and transfer time survive project JSON and reset',()=>{
 const l=fixture(2);Object.assign(l.equipment[0].parameters,{stackerResourceAssignments:{0:2,1:1,2:2},stackerLineChangeTime:4});const saved=JSON.parse(JSON.stringify(projectSnapshot(l,{},10))),e=new CadFlowEngine(saved);e.reset();assert.equal(e.state.asrs.stackerCount,2);assert.deepEqual(e.state.asrs.resources[2].lines,['A','C']);assert.equal(e.nodes.get('rack').parameters.stackerLineChangeTime,4);
});
test('long line switching remains a timed wait rather than a deadlock',()=>{
 const l=fixture();l.equipment[0].parameters.stackerLineChangeTime=8;const e=new CadFlowEngine(l,{simDuration:100});e.sources=[];stored(e,'A',1);stored(e,'B',2);
 let checked=false;for(let i=0;i<3000;i++){e.step(.02);const r=e.state.asrs.resources[1];if(r.owner==='B'&&r.readyAt-e.state.t>3){assert.equal(e.state.stall.active,false);checked=true;}}
 assert.ok(checked);
});
test('shared resource execution is invariant to 1x and 50x update grouping',()=>{
 const execute=dt=>{const e=new CadFlowEngine(fixture(1),{simDuration:40});e.sources=[];['A','B','C'].forEach((key,i)=>stored(e,key,i+1));for(let i=0;i<40/dt;i++)e.step(dt);return e.state;};assert.deepEqual(execute(1),execute(.02));
});

test('sequence rack future release does not monopolize a shared stacker',()=>{
 const l=fixture();Object.assign(l.equipment[0],{equipmentRole:'sequenceRack'});Object.assign(l.equipment[0].parameters,{sequenceCount:1,sequenceStackers:{0:{interval:80},1:{interval:1},2:{interval:1}}});
 const e=new CadFlowEngine(l,{simDuration:100});e.sources=[];['A','B','C'].forEach((key,i)=>stored(e,key,i+1));run(e,40);assert.equal(e.state.completedProducts.length,2,e.flowDiagnosticText());assert.equal(e.state.asrs.zones.A.inventory,1);
});
test('same named lines in separate warehouses use independent resource identities',()=>{
 const first=fixture(),second=fixture();for(const item of second.equipment)item.id='other-'+item.id;for(const edge of second.cadSchematic.edges){edge.from='other-'+edge.from;edge.to='other-'+edge.to;}
 first.equipment.push(...second.equipment);first.cadSchematic.edges.push(...second.cadSchematic.edges);const e=new CadFlowEngine(first,{simDuration:100});e.sources=[];
 stored(e,'A',1);const w=e.state.warehouses['other-rack'],rack=e.nodes.get('other-rack');w.zones.A.inventory=1;w.zones.A.occupiedSlots[0]=true;w.inventory=1;e.state.cadTokens.push(e.prepareToken({id:2,nodeId:rack.id,flowKey:'A',storageFlowKey:'A',cargoType:'A',asrsPhase:'stored',asrsTarget:asrsTargetCell(rack,0),readyAt:Infinity,createdAt:0}));
 e.step(1);assert.equal(e.state.asrs.resources[1].owner,'A');assert.equal(w.resources[1].owner,'A');assert.notEqual(w.resources[1].id,e.state.asrs.resources[1].id);e.step(60);assert.equal(e.state.completedProducts.length,2);
});

test('reducing resource or line counts remaps only obsolete assignments',()=>{const item={parameters:{productTypes:3,stackerCount:2,stackerResourceAssignments:{0:2,1:1,2:2}}};assert.deepEqual(resizedStackerAssignments(item,{stackerCount:1}),{0:1,1:1,2:1});assert.deepEqual(resizedStackerAssignments(item,{productTypes:2}),{0:2,1:1});});
