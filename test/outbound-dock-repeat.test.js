import test from 'node:test';
import assert from 'node:assert/strict';
import {CadFlowEngine} from '../src/engine.js';
for(const upstream of ['conveyor','amr','agv'])for(const stale of [false,true])test(`${upstream} repeatedly unloads into outbound dock, stale downstream=${stale}`,()=>{
 const layout={cargoSpec:{length:500,width:400,weight:1,unit:'mm'},equipment:[{id:'s',type:'source',parameters:{injectionInterval:1}},{id:'m',type:upstream,parameters:{length:2,speed:2,shuttleDistance:2,loadTime:.2,unloadTime:.2}},{id:'d',type:'dock',parameters:{dockRole:'outbound',processTime:1,truckCapacity:8}},{id:'blocked',type:'station',parameters:{processTime:9999}}],cadSchematic:{edges:[{from:'s',to:'m'},{from:'m',to:'d'},...(stale?[{from:'d',to:'blocked'}]:[])]}};
 const e=new CadFlowEngine(layout,{simDuration:120});for(let i=0;i<6000;i++)e.step(.02);
 assert.ok(e.state.completedProducts.length>=8,e.flowDiagnosticText());assert.ok(e.state.outboundTrucks.d.departures>=1);assert.equal(e.state.cadTokens.filter(t=>t.nodeId==='blocked').length,0);
 assert.equal(new Set(e.state.completedProducts.map(t=>t.id)).size,e.state.completedProducts.length);
});
