import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSnapshot} from '../src/project-save.js';
test('save preserves layout and all nested equipment, station, CAD and simulation settings',()=>{
 const layout={name:'공장',canvas:{width:1200,height:800},equipment:[{id:'rack',parameters:{stationLineCounts:{0:{out:2}}}},{id:'station',x:42,y:91,rotation:90,asrsStation:{parentId:'rack',index:0,kind:'out'},parameters:{speed:.4,safetyGap:.3}}],cadSchematic:{edges:[{from:'rack',to:'station',asrsStationInternal:true}]},cargoPatternColors:{A:'#ff0000'},background:{dataUrl:'data:image/png;base64,AA'},simulationParams:{measurementSeconds:150},cadPendingCandidates:[{id:'candidate'}]};
 const saved=JSON.parse(JSON.stringify(projectSnapshot(layout,{simDuration:3600},7)));
 assert.deepEqual(saved.equipment,layout.equipment);assert.deepEqual(saved.cadSchematic,layout.cadSchematic);assert.deepEqual(saved.background,layout.background);assert.deepEqual(saved.cargoPatternColors,layout.cargoPatternColors);assert.deepEqual(saved.simulationParams,{measurementSeconds:150,simDuration:3600,playback:7});saved.equipment[0].parameters.stationLineCounts[0].out=8;assert.equal(layout.equipment[0].parameters.stationLineCounts[0].out,2);
});
