import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CadFlowEngine} from '../src/engine.js';
import {planConveyorDriveSections} from '../src/drive-sections.js';
const fixture=()=>JSON.parse(readFileSync(new URL('../examples/empty-box-stack-line.json',import.meta.url),'utf8'));
test('empty entries in stable indices never rescan the entire token collection',()=>{
 const engine=new CadFlowEngine(fixture());
 engine.withStableNodeIndex(()=>engine.withStableTransferIndex(()=>{
  const tokens=engine.state.cadTokens,original=tokens.filter;tokens.filter=()=>{throw Error('unexpected full scan');};
  try{assert.deepEqual(engine.tokensAtNode('missing'),[]);assert.equal(engine.firstTransferRequest('missing'),null);assert.equal(engine.hasOpposingTransfer({from:'a',to:'b'}),false);}finally{tokens.filter=original;}
 }));
});
test('indexed sensor sampling preserves raw signal and edge semantics',()=>{
 const a=new CadFlowEngine(fixture()),b=new CadFlowEngine(fixture());
 b.sampleEquipmentSensors=function(){return Object.fromEntries([...this.nodes.values()].map(item=>[item.id,this.controlSignals.sample(item.id,this.rawEquipmentSensorState(item),this.state.t,item.parameters)]));};
 for(let i=0;i<6000;i++){a.step(.02);b.step(.02);assert.deepEqual(a.state.sensorSignals,b.state.sensorSignals);}
 assert.deepEqual(a.state.events,b.state.events);assert.deepEqual(a.state.completedProducts,b.state.completedProducts);
});
test('drive plan reuse invalidates when cargo or equipment changes',()=>{
 const item={id:'cv',type:'conveyor',parameters:{length:5,speed:.5,autoMotionTuning:1}},cargo={length:1200,weight:100,unit:'mm'};
 const first=planConveyorDriveSections(item,cargo);assert.equal(planConveyorDriveSections(item,cargo),first);
 item.parameters.speed=.6;const next=planConveyorDriveSections(item,cargo);assert.notEqual(next,first);
 cargo.weight=200;assert.notEqual(planConveyorDriveSections(item,cargo),next);
});

test('settled sensor reuse preserves delayed edges and changing raw diagnostics',()=>{
 const a=new CadFlowEngine(fixture()).controlSignals,b=new CadFlowEngine(fixture()).controlSignals,eventsA=[],eventsB=[];a.emit=(...args)=>eventsA.push(args);b.emit=(...args)=>eventsB.push(args);
 for(let i=0;i<1000;i++){const raw={entryOccupied:i%71>20,exitOccupied:i%53>30,processing:i%71>20,pendingInfeed:Math.floor(i/120)%3,firstRequestId:Math.floor(i/160)%2?null:9},params={sensorOnDelay:.08,sensorOffDelay:.06,sensorDebounce:.04,plcScanTime:.1};b.sampleCache.clear();assert.deepEqual(a.sample('cv',raw,i*.02,params),b.sample('cv',raw,i*.02,params));}assert.deepEqual(eventsA,eventsB);
});
test('permission convergence agrees with ordered-signature reference',()=>{
 const a=new CadFlowEngine(fixture()),b=new CadFlowEngine(fixture());
 b.stabilizeFlowPermissions=function(dt){let previous='';const limit=Math.max(2,this.nodes.size+1);for(let pass=0;pass<limit;pass++){this.withStableTransferIndex(()=>this.applyOccupancyInterlocks(dt));this.withStableTransferIndex(()=>this.updatePredictiveReservations());const next=this.flowPermissionSignature();if(next===previous)return pass+1;previous=next;}return limit;};
 for(let i=0;i<6000;i++){a.step(.02);b.step(.02);}assert.deepEqual(a.state.events,b.state.events);assert.deepEqual(a.state.completedProducts,b.state.completedProducts);assert.deepEqual(a.state.sensorSignals,b.state.sensorSignals);
});
