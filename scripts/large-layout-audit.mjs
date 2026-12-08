import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {CadFlowEngine} from '../src/engine.js';
import {historyCount} from '../src/history-memory.js';
const layout={schemaVersion:1,id:'synthetic-large-audit',name:'범용 부하 검증 · 112설비 · 8라인',displayMode:'cad',cadViewMode:'schematic',canvas:{width:2100,height:1100,grid:20},cargoSpec:{length:.4,width:.3,weight:2,unit:'m'},simulationParams:{simDuration:900,playback:10},equipment:[],cadSchematic:{edges:[],inboundBranches:[],lanes:[]}};
for(let lane=0;lane<8;lane++){
 const ids=[];
 for(let col=0;col<14;col++){
  const id=`L${lane+1}-${col}`,type=col===0?'source':col===13?'sink':'conveyor';ids.push(id);
  layout.equipment.push({id,name:`라인 ${lane+1} · ${type==='conveyor'?'CV '+col:type==='source'?'입고':'출고'}`,type,source:{origin:'dxf',parameterLengthUnit:'m'},x:70+col*145,y:70+lane*130,width:105,height:40,rotation:lane%2?180:0,parameters:type==='source'?{injectionInterval:2,processTime:.1}:type==='sink'?{dischargeTime:.1}:{length:2,speed:1.2,acceleration:1,deceleration:1,safetyGap:.2,continuousHandover:1,...(col===6?{plcScanTime:.04,signalDelay:.08,handoverAckTime:.1,handoverTimeout:5}:{} )}});
  if(col)layout.cadSchematic.edges.push({from:ids[col-1],to:id});
 }
 layout.cadSchematic.inboundBranches.push({id:`line-${lane+1}`,name:`라인 ${lane+1}`,nodeIds:ids});
}
writeFileSync('test/fixtures/large-112-equipment.json',JSON.stringify(layout,null,2));
if(process.argv.includes('--fixture-only'))process.exit(0);
const e=new CadFlowEngine(structuredClone(layout),{simDuration:900,randomSeed:42});let injected=0,peakWip=0;const original=e.emit.bind(e);e.emit=(type,data)=>{if(type==='source-injected')injected++;return original(type,data);};
const samples=[],start=performance.now();
for(let second=0;second<900;second++){
 if(second===120)e.nodes.get('L1-6').parameters.communicationFault=1;
 if(second===150)e.nodes.get('L1-6').parameters.communicationFault=0;
 e.step(1);const s=e.state,k=e.getKpis();peakWip=Math.max(peakWip,k.wip);
 assert.equal(injected,k.completedCount+s.cadTokens.length);assert.equal(new Set(s.cadTokens.map(t=>t.id)).size,s.cadTokens.length);
 assert.ok(s.events.length<=5000);assert.ok(s.completedProducts.length<=1000);assert.ok(e.controlSignals.transfers.size<=s.cadTokens.length+layout.equipment.length);
 if(second%60===59){global.gc?.();samples.push({seconds:s.t,heapMiB:process.memoryUsage().heapUsed/1048576,wip:k.wip,completed:k.completedCount,domIndependent:true,signalRecords:e.controlSignals.transfers.size});console.log(JSON.stringify(samples.at(-1)));}
}
assert.ok(e.getKpis().completedCount>0);assert.ok(e.state.events.some(x=>x.type==='sensor-outfeed'&&x.equipmentId==='L1-6'));
const steady=samples.filter(x=>x.seconds>300),growth=steady.at(-1).heapMiB-steady[0].heapMiB;assert.ok(growth<16,'retained heap growth exceeds audit budget');
writeFileSync('docs/audit/large-layout-runtime-results.json',JSON.stringify({date:'2026-12-07',equipmentCount:112,lines:8,simulationSeconds:e.state.t,wallSeconds:(performance.now()-start)/1000,injected,completed:e.getKpis().completedCount,wip:e.getKpis().wip,peakWip,eventCount:historyCount(e.state,'events'),postWarmupHeapGrowthMiB:growth,samples,scope:'Engine heap after explicit GC, not browser/GPU. One line communication fault injected 120–150s; independent lines continue.'},null,2));
