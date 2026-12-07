import test from 'node:test';
import assert from 'node:assert/strict';
import {syncAsrsStations,compactAsrsStations,positionAsrsStations} from '../src/asrs-stations.js';
import {projectSnapshot} from '../src/project-save.js';
import {CadFlowEngine} from '../src/engine.js';
import {validateFlowGraph} from '../src/flow-graph.js';
import {lineThroughput} from '../src/line-throughput.js';
import {appendHistory,historicalEventCount} from '../src/history-memory.js';
const layout=()=>({schemaVersion:1,cargoSpec:{length:1200,width:800,weight:100,unit:'mm'},equipment:[{id:'rack',type:'asrs',parameters:{productTypes:2,zoneNames:['A','B'],stationConveyorSpeed:.5,infeedBufferCount:2,outfeedBufferCount:2}}],cadSchematic:{edges:[]}});

for(const compact of [false,true])test(`station settings survive ${compact?'compact':'full'} JSON, sync and engine reset`,()=>{
 const l=layout();syncAsrsStations(l);const child=l.equipment.find(x=>x.asrsStation);
 Object.assign(child.parameters,{speed:.123,safetyGap:.4,mtbf:60,mttr:12,acceleration:.3,continuousHandover:0,customSetting:{sample:7}});
 child.asrsStation.placement={x:12,y:30,rotation:90};
 const saved=JSON.parse(JSON.stringify(compact?compactAsrsStations(l):projectSnapshot(l,{},4)));
 syncAsrsStations(saved);const e=new CadFlowEngine(saved);e.reset();
 const restored=saved.equipment.find(x=>x.id===child.id);
 for(const key of ['speed','safetyGap','mtbf','mttr','acceleration','continuousHandover','customSetting'])assert.deepEqual(restored.parameters[key],child.parameters[key]);
 assert.deepEqual(restored.asrsStation.placement,child.asrsStation.placement);
 assert.equal(restored.asrsStation.gap,.4);
 assert.ok(restored.parameters.length>=2*Math.hypot(1.2,.8)+.4);
 const snapshot=structuredClone(saved);syncAsrsStations(saved);assert.deepEqual(saved,snapshot);
});
test('parent changes update inherited values while preserving explicit station overrides',()=>{
 const l=layout();syncAsrsStations(l);const children=l.equipment.filter(x=>x.asrsStation);children[0].parameters.speed=.2;
 syncAsrsStations(l);l.equipment[0].parameters.stationConveyorSpeed=1.1;syncAsrsStations(l);positionAsrsStations(l);
 assert.equal(children[0].parameters.speed,.2);assert.equal(children[1].parameters.speed,1.1);
 l.cargoSpec.length=2000;syncAsrsStations(l);assert.ok(children[0].parameters.length>4);
});
test('legacy stations without override metadata retain non-default settings',()=>{
 const l=layout();syncAsrsStations(l);const child=l.equipment.find(x=>x.asrsStation);
 delete child.asrsStation.derivedParameters;delete child.asrsStation.parameterOverrides;
 Object.assign(child.parameters,{speed:.1,mtbf:99});syncAsrsStations(l);
 assert.equal(child.parameters.speed,.1);assert.equal(child.parameters.mtbf,99);
});
test('unknown machine types fail execution validation with object identity',()=>{
 const l={equipment:[{id:'bad-id',type:'unknown-machine'}],cadSchematic:{edges:[]}};
 assert.equal(validateFlowGraph(l).valid,false);assert.match(validateFlowGraph(l).errors.join(' '),/bad-id.*unknown-machine/);
 assert.throws(()=>new CadFlowEngine(l),/지원하지 않는 설비 유형/);
});
test('invalid configured stacker counts are rejected and valid legacy counts are preserved',()=>{
 for(const count of [0,-1,1.5,'bad']){const l=layout();l.equipment[0].parameters.stackerCount=count;assert.equal(validateFlowGraph(l).valid,false);}
 const l=layout();l.equipment[0].parameters.stackerCount=1;const engine=new CadFlowEngine(l);engine.reset();
 assert.equal(l.equipment[0].parameters.stackerCount,1);assert.equal(engine.state.asrs.configuredStackerCount,1);assert.equal(engine.state.asrs.stackerCount,2);
 assert.ok(engine.graphValidation.warnings.some(x=>x.includes('공유 스태커 운전은 지원되지')));
});
const warehouses=[{equipmentId:'w1',zones:{A:{id:'w1:zone:1',index:0}}},{equipmentId:'w2',zones:{A:{id:'w2:zone:1',index:0}}}];
test('same-named warehouse lines retain separate inbound and outbound totals after pruning',()=>{
 const state={events:[]};for(let i=0;i<6000;i++)appendHistory(state,'events',{type:'asrs-handoff-complete',equipmentId:i%2?'w1':'w2',lineId:i%2?'w1:zone:1':'w2:zone:1',throughputLine:'A',outboundLine:'공용 출고'});
 state.events.push({type:'asrs-stored',equipmentId:'w1',zone:'A'});
 const rows=lineThroughput({},warehouses,state,60);
 assert.equal(rows.length,2);assert.equal(rows[0].asrsOutbound,3000);assert.equal(rows[1].asrsOutbound,3000);assert.equal(rows[0].asrsInbound,1);assert.equal(rows[1].asrsInbound,0);
 assert.notEqual(rows[0].id,rows[1].id);assert.notEqual(rows[0].displayName,rows[1].displayName);
 assert.equal(historicalEventCount(state,'asrs-handoff-complete','공용 출고','outboundLine'),6000);
});
test('stable line identity survives display renames and zero elapsed time remains finite',()=>{
 const changed=[{equipmentId:'w1',zones:{Renamed:{id:'w1:zone:1',index:0}}}];
 const rows=lineThroughput({},changed,{events:[{type:'asrs-stored',equipmentId:'w1',lineId:'w1:zone:1',zone:'A'}]},0);
 assert.equal(rows.length,1);assert.equal(rows[0].name,'Renamed');assert.equal(rows[0].asrsInbound,1);assert.ok(Number.isFinite(rows[0].asrsInboundUph));
});
test('old ambiguous events remain unresolved instead of contaminating either warehouse',()=>{
 const rows=lineThroughput({},warehouses,{events:[{type:'asrs-stored',zone:'A'}]},60);
 assert.equal(rows.filter(x=>!x.unresolved).reduce((n,x)=>n+x.asrsInbound,0),0);
 assert.equal(rows.find(x=>x.unresolved).asrsInbound,1);
});
test('engine storage events carry the persistent warehouse zone identity',()=>{
 const e=new CadFlowEngine(layout());e.emit('asrs-stored',{equipmentId:'rack',zone:'A'});e.emit('asrs-handoff-complete',{equipmentId:'rack',throughputLine:'B',outboundLine:'out'});
 assert.equal(e.state.events[0].lineId,'rack:zone:1');assert.equal(e.state.events[1].lineId,'rack:zone:2');
});
test('repeated compact serialization preserves interface overrides',()=>{
 const l=layout();syncAsrsStations(l);l.equipment.find(x=>x.asrsStation).parameters.speed=.17;
 const compact=compactAsrsStations(l);assert.deepEqual(compactAsrsStations(compact),compact);
});
test('source injection uses the unique connected warehouse zone instead of its display name',()=>{
 const l=layout();l.equipment.push({id:'source',type:'source',parameters:{cargoType:'A'}});
 l.cadSchematic.edges=[{from:'source',to:'rack',toPort:'product-2-in'}];
 const e=new CadFlowEngine(l);e.emit('source-injected',{equipmentId:'source',flowKey:'A'});
 assert.equal(e.state.events[0].lineId,'rack:zone:2');
 const rows=lineThroughput(l,Object.values(e.state.warehouses),e.state,1);
 assert.equal(rows.length,2);assert.equal(rows.find(x=>x.lineId==='rack:zone:2').generated,1);
});
