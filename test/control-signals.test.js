import test from 'node:test';
import assert from 'node:assert/strict';
import {ControlSignals,controlParameterKeys} from '../src/control-signals.js';
import {CadFlowEngine} from '../src/engine.js';
import {parameterFieldsFor} from '../src/cad.js';
import {validateFlowGraph} from '../src/flow-graph.js';
const edge={from:'a',to:'b'},token={id:1,nodeId:'a'},from={id:'a',parameters:{plcScanTime:.1,signalDelay:.2,handoverTimeout:.5}},to={id:'b',parameters:{}};
const tick=(e,s)=>{for(let i=0;i<Math.round(s/.02);i++)e.step(.02);};
const fixture=(parameters={})=>({cargoSpec:{length:.2,width:.1,unit:'m'},equipment:[{id:'a',type:'source',parameters:{processTime:.02,injectionInterval:.1,...parameters}},{id:'b',type:'conveyor',parameters:{length:2,speed:2,continuousHandover:1}},{id:'c',type:'sink',parameters:{dischargeTime:.02}}],cadSchematic:{edges:[edge,{from:'b',to:'c'}]}});

test('approval waits for scan and communication latency; repeated queries do not advance time',()=>{
 const r=new ControlSignals();assert.equal(r.permit(token,edge,from,to,.03,true),false);
 for(let i=0;i<100;i++)assert.equal(r.permit(token,edge,from,to,.03,true),false);
 assert.equal(r.permit(token,edge,from,to,.28,true),false);assert.equal(r.permit(token,edge,from,to,.3,true),true);
 assert.equal(r.permit(token,edge,from,to,.31,false),false);assert.equal(r.permit(token,edge,from,to,.32,true),false);assert.equal(r.permit(token,edge,from,to,.6,true),true);
});
test('communication loss revokes approval and recovery requires a fresh delay',()=>{
 const r=new ControlSignals(),receiver=structuredClone(to);r.permit(token,edge,from,receiver,0,true);assert.equal(r.permit(token,edge,from,receiver,.2,true),true);
 receiver.parameters.communicationFault=1;assert.equal(r.permit(token,edge,from,receiver,.3,true),false);
 receiver.parameters.communicationFault=0;assert.equal(r.permit(token,edge,from,receiver,.4,true),false);assert.equal(r.permit(token,edge,from,receiver,.6,true),true);
});
test('timeout warns once without dropping cargo or forcing an unsafe retry',()=>{
 const events=[],r=new ControlSignals((type,data)=>events.push({type,...data}));r.permit(token,edge,from,to,0,false);
 for(let t=1;t<5;t++)assert.equal(r.permit(token,edge,from,to,t,false),false);
 assert.equal(events.filter(x=>x.type==='plc-timeout').length,1);assert.equal(r.snapshot()[0].productId,1);
});
test('completion acknowledgement locks its connection only and pauses while offline',()=>{
 const a={id:'a',parameters:{handoverAckTime:1}},b=structuredClone(to),r=new ControlSignals(),nodes=new Map([['a',a],['b',b]]);
 assert.equal(r.permit(token,edge,a,b,0,true),true);r.complete(token,edge,a,0);
 assert.equal(r.permit({id:2,nodeId:'a'},edge,a,b,.1,true),false);
 assert.equal(r.permit({id:3,nodeId:'a'},{...edge,fromPort:'top'},a,b,.1,true),true);
 b.parameters.communicationFault=1;r.update(2,nodes,{},[]);assert.equal(r.snapshot().find(x=>x.phase==='complete').remainingAck,1);
 b.parameters.communicationFault=0;r.update(2.5,nodes,{},[]);assert.equal(r.snapshot()[0].remainingAck,.5);
 r.update(3,nodes,{},[]);assert.equal(r.snapshot().length,0);
});
test('sensor input image filters bounce and exposes raw state and transition edges',()=>{
 const r=new ControlSignals(),p={sensorOnDelay:.1,sensorOffDelay:.1,sensorDebounce:.1,plcScanTime:.1},raw=v=>({entryOccupied:v,exitOccupied:false});
 r.sample('a',raw(false),0,p);assert.equal(r.sample('a',raw(true),.02,p).entryOccupied,false);
 r.sample('a',raw(false),.1,p);r.sample('a',raw(true),.12,p);
 const waiting=r.sample('a',raw(true),.3,p);assert.equal(waiting.raw.entryOccupied,true);assert.equal(waiting.entryOccupied,false);
 const on=r.sample('a',raw(true),.4,p);assert.equal(on.entryOccupiedRising,true);
 assert.equal(r.sample('a',raw(true),.42,p).entryOccupiedRising,false);
 r.sample('a',raw(false),.44,p);assert.equal(r.sample('a',raw(false),.7,p).entryOccupiedFalling,true);
});
test('engine delayed handover retains one owner and produces ordered handshake events',()=>{
 const e=new CadFlowEngine(fixture({signalDelay:.4,plcScanTime:.1,handoverAckTime:.2}),{simDuration:10});tick(e,.3);
 assert.equal(e.state.cadTokens.length,1);assert.equal(e.state.cadTokens[0].nodeId,'a');tick(e,4);
 const events=e.state.events.filter(x=>x.productId===1&&x.type.startsWith('plc-')).map(x=>x.type);
 assert.deepEqual(events.slice(0,4),['plc-request','plc-approved','plc-complete','plc-acknowledged']);
 assert.ok(e.state.completedProducts.length>0);assert.equal(new Set(e.state.cadTokens.map(x=>x.id)).size,e.state.cadTokens.length);
 assert.match(e.flowDiagnosticText(),/PLC 요청·승인·완료확인/);
});
test('engine communication loss preserves cargo, emits one timeout, and recovers',()=>{
 const e=new CadFlowEngine(fixture({communicationFault:1,handoverTimeout:.2,signalDelay:.1}),{simDuration:10});tick(e,2);
 assert.equal(e.state.cadTokens[0].nodeId,'a');assert.equal(e.state.events.filter(x=>x.type==='plc-timeout').length,1);
 e.nodes.get('a').parameters.communicationFault=0;tick(e,4);assert.ok(e.state.completedProducts.length>0);
 e.reset();assert.equal(e.controlSignals.snapshot().length,0);
});
test('physical occupancy cannot be bypassed by a delayed sensor clear signal',()=>{
 const l=fixture();l.equipment[1].parameters.sensorOnDelay=10;const e=new CadFlowEngine(l);for(let i=0;i<250&&!e.state.cadTokens.some(t=>t.nodeId==='b');i++)e.step(.02);
 const b=e.nodes.get('b');assert.equal(e.equipmentSensorState(b).entryOccupied,false);assert.equal(e.rawEquipmentSensorState(b).entryOccupied,true);
 assert.equal(e.canAcceptNode(b,{id:999,cargoOrientation:0},edge),false);
});
test('control parameter ranges, UI fields and calculation resolution are explicit',()=>{
 for(const key of controlParameterKeys){const l=fixture({[key]:-1});assert.equal(validateFlowGraph(l).valid,false);}
 assert.equal(validateFlowGraph(fixture({communicationFault:2})).valid,false);
 assert.ok(validateFlowGraph(fixture({plcScanTime:.001})).warnings.some(x=>x.includes('20ms')));
 for(const type of ['source','conveyor','asrs','amr','agv','dock'])assert.ok(controlParameterKeys.every(key=>parameterFieldsFor({type}).some(f=>f.key===key)));
});
test('control timing and filtered sensors agree across playback step groupings',()=>{
 const run=dt=>{const e=new CadFlowEngine(fixture({signalDelay:.1,plcScanTime:.1,handoverAckTime:.1}),{simDuration:10});for(let i=0;i<Math.round(10/dt);i++)e.step(dt);return e.state;};
 const base=run(.02);for(const dt of [.04,.2,1])assert.deepEqual(run(dt),base);
});

test('long expected signal delay is diagnosed as a timer rather than global deadlock',()=>{
 const e=new CadFlowEngine(fixture({signalDelay:5}),{simDuration:20});tick(e,3);assert.equal(e.state.stall.active,false);assert.match(e.state.cadTokens[0].waitDiagnostic.reason,/PLC/);
});
for(const type of ['conveyor','amr','agv'])test(type+' respects communication interlock before downstream ownership transfer',()=>{
 const l=fixture();l.equipment[1].type=type;Object.assign(l.equipment[1].parameters,{communicationFault:1,signalDelay:.2,shuttleDistance:1,receiveSpeed:1,travelSpeed:2,transferSpeed:1});
 l.equipment[1].parameters.communicationFault=0;const e=new CadFlowEngine(l,{simDuration:100});for(let i=0;i<500&&!e.state.cadTokens.some(t=>t.nodeId==='b');i++)e.step(.02);e.nodes.get('b').parameters.communicationFault=1;tick(e,15);assert.equal(e.state.completedProducts.length,0);assert.ok(e.state.cadTokens.some(t=>t.nodeId==='b'));
 e.nodes.get('b').parameters.communicationFault=0;tick(e,20);assert.ok(e.state.completedProducts.length>0);
});
