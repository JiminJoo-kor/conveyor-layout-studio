import test from 'node:test';
import assert from 'node:assert/strict';
import {synchronizeAutomaticMotion} from '../src/automatic-motion.js';
import {motionConfigFor,motionProfileSummary,motionProfileProgressAtTime} from '../src/kinematics.js';
import {equipmentSequenceSnapshot,runtimeMotionConfig} from '../src/engine.js';
for(const [type,key,p] of [
 ['conveyor','speed',{length:5,speed:.5}],['sorter','speed',{length:5,speed:.5}],['processLine','lineSpeed',{pitch:5,lineSpeed:30}],
 ['agv','travelSpeed',{shuttleDistance:5,travelSpeed:.5}],['amr','travelSpeed',{shuttleDistance:5,travelSpeed:.5}],['shuttle','travelSpeed',{shuttleDistance:5,travelSpeed:.5}],
 ['forklift','speed',{travelDistance:5,speed:.5}],['lift','liftSpeed',{liftHeight:5,liftSpeed:.5}],['forkingDevice','receiveSpeed',{strokeDistance:5,receiveSpeed:.5,transferSpeed:.5}]]){
 test(type+' automatic inputs and runtime configuration stay synchronized',()=>{
  const item={type,parameters:{...p,autoMotionTuning:1}},layout={cargoSpec:{length:1200,weight:100,unit:'mm'}};
  synchronizeAutomaticMotion(item);const first=runtimeMotionConfig(item,layout);
  item.parameters[key]*=2;synchronizeAutomaticMotion(item);const next=runtimeMotionConfig(item,layout);
  assert.ok(next.acceleration>=first.acceleration);assert.ok(next.targetSpeed>=first.targetSpeed);
  assert.equal(next.motionProfile,'trapezoidal');
  const profile=motionProfileSummary(5,next);assert.ok(Math.abs(profile.s1+profile.s2+profile.s3-5)<1e-8);
  assert.equal(motionProfileProgressAtTime(profile.total,5,next),1);
 });
}
test('storage axes update independently and manual values remain untouched',()=>{
 const item={type:'asrs',parameters:{autoMotionTuning:1,columns:8,levels:4,travelSpeed:1,liftSpeed:1,downSpeed:1,forkSpeed:.5}};
 synchronizeAutomaticMotion(item);const first={...item.parameters};item.parameters.travelSpeed=2;synchronizeAutomaticMotion(item);
 assert.ok(item.parameters.travelAcceleration>first.travelAcceleration);assert.equal(item.parameters.forkAcceleration,first.forkAcceleration);
 item.parameters.autoMotionTuning=0;const manual={...item.parameters};synchronizeAutomaticMotion(item);assert.deepEqual(item.parameters,manual);
});

test('lift and forklift motion phase samples match their configured profile',()=>{
 for(const type of ['lift','forklift']){
  const item={type,parameters:{autoMotionTuning:1,liftHeight:5,travelDistance:5,liftSpeed:1,speed:1,loadTime:2,unloadTime:2}};synchronizeAutomaticMotion(item);
  const config=motionConfigFor(item),profile=motionProfileSummary(5,config),token={nodeEnteredAt:0,operationDuration:profile.total+4};
  const sample=equipmentSequenceSnapshot(item,token,2+profile.t1/2,{cargoSpec:{length:1200,unit:'mm'}});
  assert.equal(sample.phase,'move');assert.ok(Math.abs(sample.progress-motionProfileProgressAtTime(profile.t1/2,5,config))<1e-8);
 }
});
