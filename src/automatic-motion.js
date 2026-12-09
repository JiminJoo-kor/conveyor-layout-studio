import {recommendedMotionDynamics,motionConfigFor} from './kinematics.js';
const synchronized=new WeakSet();
export const automaticMotionSynchronized=item=>synchronized.has(item)&&item.parameters?.autoMotionTuning===1;
// One parameter update path for imported layouts, UI edits and runtime reloads.
export function synchronizeAutomaticMotion(item){
 const p=item.parameters??={};if(p.autoMotionTuning!==1)return;synchronized.add(item);
 if(item.type==='turntable'){
  const angle=Math.max(Math.PI/180,Math.abs(Number(p.rotationAngleDeg)||90)*Math.PI/180),speed=1.5*angle/Math.max(.1,Number(p.rotationTime)||6),values=recommendedMotionDynamics(angle,speed);
  p.rotationAcceleration=values.acceleration;p.rotationDeceleration=values.deceleration;return;
 }
 if(['asrs','stackerCrane'].includes(item.type)){
  for(const [distance,speed,a,d] of [
   [Math.max(.1,((p.columns||8)-1)*(p.columnPitch||1.5)),p.travelSpeed||2.5,'travelAcceleration','travelDeceleration'],
   [Math.max(.1,((p.levels||4)-1)*(p.levelHeight||1.5)),Math.max(p.liftSpeed||1,p.downSpeed||p.liftSpeed||1),'liftAcceleration','liftDeceleration'],
   [p.forkStroke||.94,p.forkSpeed||.65,'forkAcceleration','forkDeceleration']]){
   const values=recommendedMotionDynamics(distance,speed);p[a]=values.acceleration;p[d]=values.deceleration;
  }return;
 }
 const distance=['conveyor','sorter'].includes(item.type)?p.length||5:item.type==='processLine'?p.pitch||5:['agv','amr','shuttle'].includes(item.type)?p.shuttleDistance||5:item.type==='forklift'?p.travelDistance||5:item.type==='lift'?p.liftHeight||3:item.type==='forkingDevice'?p.strokeDistance||1.5:0;
 if(distance){Object.assign(p,recommendedMotionDynamics(distance,motionConfigFor(item).targetSpeed));p.motionProfile=1;}
}
