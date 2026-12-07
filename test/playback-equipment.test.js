import test from 'node:test';
import assert from 'node:assert/strict';
import {CadFlowEngine} from '../src/engine.js';
import {PlaybackBudget} from '../src/playback-budget.js';
const types=['conveyor','amr','agv','shuttle','forklift','forkingDevice','turntable','lift','sorter','handoffPoint','robot','station','asrs'];
function run(type,speeds){
 const layout={cargoSpec:{length:500,width:400,weight:1,unit:'mm'},equipment:[{id:'in',type:'source',parameters:{interval:3}},{id:'machine',type,parameters:{length:2,speed:1,travelSpeed:2,shuttleDistance:2,travelDistance:2,liftHeight:1,liftSpeed:2,loadTime:.2,unloadTime:.2,processTime:.2,forkTime:.2,rotationTime:.2,transferTime:.2,rows:1,columns:3,levels:1,productTypes:1,putawayTime:.2,retrievalTime:.2,forkStroke:.1,forkSpeed:2,modeChangeTime:0}},{id:'out',type:'sink',parameters:{processTime:.1}}],cadSchematic:{edges:[{from:'in',to:'machine'},{from:'machine',to:'out'}]}};
 const engine=new CadFlowEngine(layout,{simDuration:60});let cost=0,frames=0;const step=engine.step.bind(engine);engine.step=dt=>{assert.equal(dt,.02);step(dt);cost+=.2;};
 const budget=new PlaybackBudget({clock:()=>cost,budgetMs:4});
 for(let now=50;engine.state.t<60&&frames<20000;now+=50){budget.advance(engine,now,speeds[frames++%speeds.length]);}
 assert.ok(engine.state.t>=60);assert.ok(engine.state.events.some(e=>e.equipmentId==='machine'||e.targetId==='machine'),type+' must be exercised');
 return {state:engine.state,kpis:engine.getKpis()};
}
for(const type of types)test(type+' playback 1/2/10/50 and changes preserve all engine state and KPIs',()=>{
 const baseline=run(type,[1]);for(const speeds of [[2],[10],[50],[1,50,2,10]])assert.deepEqual(run(type,speeds),baseline);
});
