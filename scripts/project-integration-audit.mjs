// Project contents and detailed evidence stay at the caller-selected local path.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CadFlowEngine,cargoLengthOnEquipment} from '../src/engine.js';
import {PlaybackBudget} from '../src/playback-budget.js';
import {validateLayout,removeUnreferencedLegacyDemoEquipment} from '../src/layout.js';
import {validateFlowGraph} from '../src/flow-graph.js';
import {HISTORY_LIMITS} from '../src/history-memory.js';
const [file,output,durationArg='600',speedArg='1',scenario='baseline']=process.argv.slice(2);
if(!file||!output)throw Error('Usage: project-integration-audit.mjs input.json output.json [seconds] [speed] [baseline|communication|failure|all-stop]');
if(!Number.isFinite(Number(durationArg))||Number(durationArg)<=0||!Number.isFinite(Number(speedArg))||Number(speedArg)<=0||!['baseline','communication','failure','all-stop'].includes(scenario))throw Error('Invalid duration, playback speed or scenario');
const bytes=readFileSync(file),layout=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
const validation=validateLayout(layout,{forExecution:false});if(!validation.valid)throw Error(JSON.stringify(validation));
removeUnreferencedLegacyDemoEquipment(layout);
const duration=Number(durationArg),speed=Number(speedArg),engine=new CadFlowEngine(layout,{...layout.simulationParams,simDuration:duration,randomSeed:42});
const graph=validateFlowGraph(engine.layout);if(!graph.valid)throw Error(JSON.stringify(graph));
const eventCounts={},lineEvents={},faults=[],samples=[],failures=[],started=performance.now();let injected=0,nextSample=1,lastChecked=-1,injectedFault=false,recovered=false,checks=0,failureCount=0,maxConcurrentMissions=0;
const emit=engine.emit.bind(engine),hash=createHash('sha256');
engine.emit=(type,data={})=>{eventCounts[type]=(eventCounts[type]||0)+1;hash.update(JSON.stringify([engine.state.t,type,data]));const line=data.zone||data.throughputLine;if(line&&type.startsWith('asrs-')){const key=JSON.stringify([data.equipmentId,line,type]);lineEvents[key]=(lineEvents[key]||0)+1;}if(type==='source-injected')injected+=Math.max(1,Number(engine.nodes.get(data.equipmentId)?.parameters?.initialStackCount)||1);if(/timeout|stall-detected/.test(type)&&faults.length<20)faults.push({t:engine.state.t,type,...data});if(scenario==='all-stop'&&engine.state.t>120.04&&engine.state.t<179.98&&['source-injected','equipment-complete','sensor-infeed','asrs-stored'].includes(type)){failureCount++;if(failures.length<20)failures.push({t:engine.state.t,errors:[{kind:'transfer-during-all-stop',type,...data}]});}return emit(type,data);};
const target=[...engine.nodes.values()].find(x=>scenario==='failure'?['asrs','stackerCrane'].includes(x.type):x.asrsStation?.kind==='in')||[...engine.nodes.values()].find(x=>x.type==='conveyor');
function check(){
 const second=Math.floor(engine.state.t);if(second===lastChecked)return;lastChecked=second;checks++;
 if(scenario!=='baseline'&&engine.state.t>=120&&!injectedFault){if(scenario==='communication')target.parameters.communicationFault=1;else if(scenario==='all-stop')for(const node of engine.nodes.values())engine.reliabilityFor(node).downRemaining=60;else engine.reliabilityFor(target).downRemaining=60;injectedFault=true;}
 if(scenario!=='baseline'&&engine.state.t>=180&&!recovered){target.parameters.communicationFault=0;recovered=true;}
 const k=engine.getKpis(),tokens=engine.state.cadTokens,boxes=k.completedBoxes??k.completedCount;
 maxConcurrentMissions=Math.max(maxConcurrentMissions,...Object.values(engine.state.warehouses).map(w=>new Set([...Object.keys(w.putawayMissions||{}),...Object.keys(w.pickMissions||{})]).size));
 const errors=[];
 if(injected!==boxes+k.wip)errors.push({kind:'conservation',injected,completed:boxes,wip:k.wip});
 if(new Set(tokens.map(t=>t.id)).size!==tokens.length)errors.push({kind:'duplicate-id'});
 if(tokens.some(t=>!engine.nodes.has(t.nodeId)))errors.push({kind:'missing-owner'});
 for(const warehouse of Object.values(engine.state.warehouses))for(const zone of Object.values(warehouse.zones)){
  const occupied=zone.occupiedSlots.filter(Boolean).length;
  if(occupied!==zone.inventory)errors.push({kind:'cell-inventory',zone:zone.id,occupied,inventory:zone.inventory});
 }
 for(const node of engine.nodes.values())if(node.type==='conveyor'){
  const residents=tokens.filter(t=>t.nodeId===node.id&&!t.edge&&!t.incomingHandover&&Number.isFinite(t.motionState?.position)).sort((a,b)=>b.motionState.position-a.motionState.position);
  for(let i=1;i<residents.length;i++){
   const leader=residents[i-1],follower=residents[i],actual=leader.motionState.position-follower.motionState.position,required=cargoLengthOnEquipment(node,engine.layout,leader)+Math.max(0,Number(node.parameters.safetyGap)||0);
   if(actual+1e-6<required)errors.push({kind:'conveyor-spacing',equipmentId:node.id,leader:leader.id,follower:follower.id,actual,required});
  }
 }
 for(const [key,limit] of Object.entries(HISTORY_LIMITS))if((engine.state[key]?.length||0)>limit)errors.push({kind:'history-limit',key});
 failureCount+=errors.length;if(errors.length&&failures.length<20)failures.push({t:engine.state.t,errors});
 if(engine.state.t>=nextSample||engine.state.t>=duration){global.gc?.();samples.push({t:engine.state.t,injected,completed:boxes,wip:k.wip,inventory:k.asrs.inventory,putaways:k.asrs.putaways,retrievals:k.asrs.retrievals,heapMiB:process.memoryUsage().heapUsed/1048576,eventRecords:engine.state.events.length,signals:engine.controlSignals.transfers.size});console.log(JSON.stringify({scenario,speed,...samples.at(-1),failures:failures.length}));nextSample+=60;}
}
// Deterministic virtual frames exercise the same fixed-step budget used by the UI.
let cost=0;const step=engine.step.bind(engine);engine.step=dt=>{step(dt);cost+=.2;};
const budget=new PlaybackBudget({clock:()=>cost});
for(let frame=1;engine.state.t<duration;frame++){budget.advance(engine,frame*50,speed,check);if(frame%20000===0)console.log(JSON.stringify({scenario,speed,t:engine.state.t,wallSeconds:(performance.now()-started)/1000}));}
check();
const result={inputSha256:createHash('sha256').update(bytes).digest('hex'),scope:'Local project engine replay; virtual frames do not measure real browser playback.',scenario,speed,seconds:engine.state.t,wallSeconds:(performance.now()-started)/1000,equipment:engine.nodes.size,graph,eventCounts,lineEvents,maxConcurrentMissions,eventDigest:hash.digest('hex'),checks,failureCount,failures,faults,samples,kpis:engine.getKpis(),faultTarget:scenario==='baseline'?null:target.id,finalDiagnostic:engine.flowDiagnosticText()};
writeFileSync(output,JSON.stringify(result,null,2));console.log(JSON.stringify({output,seconds:result.seconds,wallSeconds:result.wallSeconds,failures:failures.length,completed:result.kpis.completedCount,wip:result.kpis.wip,eventDigest:result.eventDigest}));
if(failures.length)process.exitCode=1;
