import test from 'node:test';
import assert from 'node:assert/strict';
import {CadFlowEngine,conveyorCargoCapacity,cargoLengthOnEquipment} from '../src/engine.js';
import {equipmentReliabilitySeed,advanceDockExchange} from '../src/flow-boundaries.js';
import {validateFlowGraph} from '../src/flow-graph.js';
import {equipmentOperatingStatus} from '../src/equipment-status.js';
import {PlaybackBudget} from '../src/playback-budget.js';
const tick=(e,seconds)=>{for(let i=0;i<Math.round(seconds/.02);i++)e.step(.02);};
const dockLayout=(time=5,upstream='conveyor')=>({cargoSpec:{length:500,width:400,weight:1,unit:'mm'},equipment:[{id:'s',type:'source',parameters:{injectionInterval:.2,processTime:.1}},{id:'cv',type:upstream,parameters:{length:3,speed:2,shuttleDistance:1,loadTime:.1,unloadTime:.1}},{id:'d',type:'dock',parameters:{dockRole:'outbound',truckCapacity:2,processTime:.2,departureTime:time}}],cadSchematic:{edges:[{from:'s',to:'cv'},{from:'cv',to:'d'}]}});
test('disconnecting ordinary equipment never creates a new automatic source',()=>{
 for(const type of ['conveyor','amr','agv','forkingDevice','station']){
  const l=dockLayout();l.equipment=l.equipment.filter(x=>x.id!=='s');l.equipment[0].type=type;l.cadSchematic.edges=l.cadSchematic.edges.filter(x=>x.from!=='s');
  const e=new CadFlowEngine(l);tick(e,5);assert.equal(e.sources.length,0);assert.equal(e.state.cadTokens.length,0);
  assert.ok(e.graphValidation.warnings.some(w=>w.includes('투입원 미지정')));
 }
});
test('explicit inbound DOCK injects while outbound DOCK never injects',()=>{
 const l=dockLayout();l.equipment[0].type='dock';l.equipment[0].parameters.dockRole='inbound';const e=new CadFlowEngine(l);tick(e,10);
 assert.deepEqual(e.sources.map(x=>x.id),['s']);assert.ok(e.state.events.some(x=>x.type==='source-injected'));
});
test('a failed source waits for recovery before generating cargo',()=>{
 const e=new CadFlowEngine(dockLayout());e.reliabilityFor(e.nodes.get('s')).downRemaining=2;
 tick(e,1);assert.equal(e.state.events.filter(x=>x.type==='source-injected').length,0);
 tick(e,2);assert.ok(e.state.events.some(x=>x.type==='source-injected'));
});
test('capacity zero rejects oversize cargo including continuous handover',()=>{
 const l=dockLayout(),cv=l.equipment[1];cv.parameters.length=.49;cv.parameters.continuousHandover=1;l.equipment[0].rotation=-90;
 assert.equal(conveyorCargoCapacity(cv,l),0);const e=new CadFlowEngine(l);tick(e,5);
 assert.equal(e.canAcceptNode(cv,null,{from:'s',to:'cv'}),false);assert.equal(e.state.cadTokens.filter(x=>x.nodeId==='cv').length,0);
 cv.parameters.length=.5;assert.equal(conveyorCargoCapacity(cv,l),1);
 cv.parameters.length=1.1;cv.parameters.safetyGap=.2;assert.equal(conveyorCargoCapacity(cv,l),1);
 cv.parameters.length=1.2;assert.equal(conveyorCargoCapacity(cv,l),2);
});
test('cargo orientation is included in the longitudinal capacity',()=>{
 const l=dockLayout(),cv=l.equipment[1];cv.parameters.length=.45;
 assert.equal(conveyorCargoCapacity(cv,l,{cargoOrientation:0}),0);
 assert.equal(conveyorCargoCapacity(cv,l,{cargoOrientation:Math.PI/2}),1);
 const e=new CadFlowEngine(l);assert.equal(e.sourceDownstreamAvailable(e.nodes.get('s')),true);
});
test('diverter option cannot bypass the conveyor physical capacity',()=>{
 const l=dockLayout();l.equipment[0].rotation=-90;Object.assign(l.equipment[1].parameters,{length:.3,diverterEnabled:1});
 const e=new CadFlowEngine(l);assert.equal(e.equipmentCapacity(e.nodes.get('cv')),0);assert.equal(e.sourceDownstreamAvailable(e.nodes.get('s')),false);
});
for(const upstream of ['conveyor','amr','agv'])test(`${upstream}: exchange blocks all arrivals until ready and resumes`,()=>{
 const e=new CadFlowEngine(dockLayout(5,upstream),{simDuration:120});
 for(let i=0;i<6000&&!e.state.outboundTrucks.d.departures;i++)e.step(.02);
 const truck=e.state.outboundTrucks.d,departed=e.state.t,completed=e.getKpis().completedCount;
 assert.equal(truck.phase,'exchanging');assert.equal(e.availableInboundSlots(e.nodes.get('d')),0);assert.equal(e.canAcceptNode(e.nodes.get('d')),false);
 assert.equal(equipmentOperatingStatus(e.nodes.get('d'),e.state).key,'waiting');
 tick(e,4);assert.equal(e.getKpis().completedCount,completed);assert.ok(truck.exchangeRemaining>.9);assert.equal(e.state.stall?.active,false);
 tick(e,20);assert.ok(e.getKpis().completedCount>completed);
 const ready=e.state.events.find(x=>x.type==='truck-ready');assert.ok(ready.t-departed>=5-1e-8);
 const arrivals=e.state.events.filter(x=>x.type==='sensor-infeed'&&x.equipmentId==='d'&&x.t>departed+1e-9);
 assert.ok(arrivals.every(x=>x.t>=ready.t-1e-9));
});
test('long exchange time changes turnover while zero exchange remains immediate',()=>{
 const results=[0,600].map(time=>{const e=new CadFlowEngine(dockLayout(time),{simDuration:60});tick(e,60);return e;});
 assert.equal(results[1].state.outboundTrucks.d.departures,1);assert.equal(results[1].getKpis().completedCount,2);
 assert.ok(results[0].getKpis().completedCount>results[1].getKpis().completedCount);
});
test('exchange clock freezes during dock downtime and resets with the engine',()=>{
 const truck={phase:'exchanging',exchangeRemaining:5};assert.equal(advanceDockExchange(truck,2,false),false);assert.equal(truck.exchangeRemaining,5);
 assert.equal(advanceDockExchange(truck,4,true),false);assert.equal(advanceDockExchange(truck,1,true),true);assert.equal(truck.phase,'ready');
 const e=new CadFlowEngine(dockLayout());e.state.outboundTrucks.d.phase='exchanging';e.state.outboundTrucks.d.exchangeRemaining=5;
 e.reliabilityFor(e.nodes.get('d')).downRemaining=2;tick(e,1);assert.equal(e.state.outboundTrucks.d.exchangeRemaining,5);
 e.reset();assert.equal(e.state.outboundTrucks.d.phase,'ready');assert.equal(e.state.outboundTrucks.d.exchangeRemaining,0);
});
test('invalid dock duration and capacity are rejected',()=>{
 for(const [key,values] of [['departureTime',[-1,NaN,Infinity]],['truckCapacity',[0,1.5,-1]]])for(const value of values){const l=dockLayout();l.equipment[2].parameters[key]=value;assert.equal(validateFlowGraph(l).valid,false);}
});
test('independent deterministic fault seeds distinguish anagrams and run seeds',()=>{
 assert.notEqual(equipmentReliabilitySeed('ab'),equipmentReliabilitySeed('ba'));
 assert.notEqual(equipmentReliabilitySeed('ab',1),equipmentReliabilitySeed('ab',2));
 const a=new CadFlowEngine(dockLayout(),{randomSeed:7}),b=new CadFlowEngine(dockLayout(),{randomSeed:7});
 const stream=e=>Array.from({length:10},()=>e.reliabilityFor(e.nodes.get('cv')).random());
 const baseline=stream(a);assert.deepEqual(stream(b),baseline);a.reset();assert.deepEqual(stream(a),baseline);
});
test('DOCK exchange and safety spacing are invariant to playback acceleration',()=>{
 const run=speed=>{const e=new CadFlowEngine(dockLayout(3),{simDuration:60});let cost=0;const step=e.step.bind(e);e.step=dt=>{step(dt);cost+=.1;};const budget=new PlaybackBudget({clock:()=>cost,budgetMs:4});
  for(let frame=1;e.state.t<60&&frame<20000;frame++)budget.advance(e,frame*50,speed);
  assert.ok(e.state.t>=60);return e.state;};
 const base=run(1);for(const speed of [2,10,50])assert.deepEqual(run(speed),base);
});
test('queued conveyor cargo maintains its physical safety gap while DOCK is exchanging',()=>{
 const l=dockLayout(8);l.equipment[1].parameters.safetyGap=.2;
 const e=new CadFlowEngine(l,{simDuration:60});let queued=false;
 for(let i=0;i<3000;i++){
  e.step(.02);const loads=e.state.cadTokens.filter(t=>t.nodeId==='cv').sort((a,b)=>b.motion.controller.position-a.motion.controller.position);
  if(loads.length>1&&e.state.outboundTrucks.d.phase==='exchanging')queued=true;
  for(let j=1;j<loads.length;j++)assert.ok(loads[j-1].motion.controller.position-loads[j].motion.controller.position>=cargoLengthOnEquipment(e.nodes.get('cv'),l,loads[j-1])+.2-1e-7,`gap violated at ${e.state.t}`);
 }
 assert.ok(queued,'must exercise multiple waiting loads');
});
