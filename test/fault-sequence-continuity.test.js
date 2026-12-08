import test from 'node:test';
import assert from 'node:assert/strict';
import {CadFlowEngine,equipmentSequenceSnapshot} from '../src/engine.js';

for(const type of ['amr','agv','forkingDevice','turntable'])test(`${type}: equipment fault preserves timed operation progress and resumes`,()=>{
 const item={id:'machine',type,parameters:{length:4,speed:1,shuttleDistance:10,travelSpeed:1,receiveSpeed:1,transferSpeed:1,processTime:10,rotationTime:10,forkTime:10}};
 const e=new CadFlowEngine({equipment:[item,{id:'out',type:'sink'}],cargoSpec:{length:1,width:.5,unit:'m'},cadSchematic:{edges:[{from:'machine',to:'out'}]}},{simDuration:100});e.sources=[];
 const token=e.prepareToken({id:1,nodeId:item.id,createdAt:0,nodeEnteredAt:0,operationDuration:30,readyAt:30});e.state.cadTokens.push(token);
 e.step(3);const before=equipmentSequenceSnapshot(item,token,e.state.t,e.layout);
 e.reliabilityFor(item).downRemaining=10;e.step(2);
 const stopped=equipmentSequenceSnapshot(item,token,e.state.t,e.layout);
 assert.equal(stopped.phase,before.phase);assert.ok(Math.abs(stopped.progress-before.progress)<1e-8,`${before.progress} -> ${stopped.progress}`);
 assert.equal(token.nodeId,item.id);assert.equal(e.getKpis().completedCount,0);
 e.reliabilityFor(item).downRemaining=0;e.step(1);
 const resumed=equipmentSequenceSnapshot(item,token,e.state.t,e.layout);
 assert.ok(resumed.phase!==stopped.phase||resumed.progress>stopped.progress);
});

for(const type of ['amr','agv'])test(`${type}: unloaded return waits through a fault`,()=>{
 const item={id:'vehicle',type,parameters:{shuttleDistance:10,travelSpeed:1}};
 const e=new CadFlowEngine({equipment:[item],cadSchematic:{edges:[]}},{simDuration:100});e.sources=[];
 e.emit('sensor-outfeed',{equipmentId:item.id,productId:1});e.step(2);
 const returning=e.state.mobileReturns[item.id],elapsed=e.state.t-returning.startedAt,remaining=returning.completedAt-e.state.t;
 e.reliabilityFor(item).downRemaining=10;e.step(3);
 assert.ok(Math.abs(e.state.t-returning.startedAt-elapsed)<1e-8);
 assert.ok(Math.abs(returning.completedAt-e.state.t-remaining)<1e-8);
 e.reliabilityFor(item).downRemaining=0;e.step(1);
 assert.ok(Math.abs(returning.completedAt-e.state.t-(remaining-1))<1e-8);
});
