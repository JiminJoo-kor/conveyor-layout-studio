import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewBrowserMemory,continuousPlaybackSegments} from '../scripts/review-browser-memory.mjs';
const samples=()=>Array.from({length:121},(_,i)=>({wallSeconds:i*5,simulationTime:`${Math.floor(i*10/60)}:${String(i*10%60).padStart(2,'0')}`,runState:'실행 중',visibility:'visible',jsHeapBytes:(12+i%6)*1048576,domNodes:6000}));
test('continuous progressing playback reports GC range without treating sawtooth peaks as retained growth',()=>{
 const r=reviewBrowserMemory({samples:samples()});assert.deepEqual(r.continuityIssues,[]);assert.equal(r.wallSeconds,600);assert.equal(r.simulationSecondsAdvanced,1200);assert.equal(r.heapFloorChangeMiB,0);
});
test('elapsed wall time alone cannot validate stalled or interrupted playback',()=>{
 const rows=samples();for(const row of rows)row.simulationTime='00:01';rows[120].wallSeconds=4000;
 const r=reviewBrowserMemory({samples:rows});assert.ok(r.continuityIssues.includes('nonadvancing-simulation-interval'));assert.ok(r.continuityIssues.includes('sampling-interruption'));
});
test('missing heap telemetry is not coerced to zero memory',()=>{
 const rows=samples();for(const row of rows)row.jsHeapBytes=null;
 const r=reviewBrowserMemory({samples:rows});assert.ok(r.continuityIssues.includes('insufficient-heap-samples'));assert.equal(r.heapFloorChangeMiB,null);
});
test('a brief pause inside the run is flagged even when sampling gap is short',()=>{
 const rows=samples();rows[30].runState='일시정지';
 assert.ok(reviewBrowserMemory({samples:rows}).continuityIssues.includes('interrupted-run-state'));
});

test('separate visible segments cannot be added together to claim a continuous soak',()=>{
 const rows=samples();rows[60].visibility='hidden';
 const r=reviewBrowserMemory({samples:rows});
 assert.equal(r.continuousSegmentCount,2);assert.equal(r.longestContinuousWallSeconds,295);
 assert.ok(r.continuityIssues.includes('background-samples'));
 const valid=continuousPlaybackSegments(rows);assert.equal(valid[0].length,60);assert.equal(valid[1].length,60);
});

test('two-hour acceptance uses retained coverage, not the last elapsed timestamp',()=>{
 const rows=samples().map(row=>({...row,wallSeconds:row.wallSeconds+7200}));
 const r=reviewBrowserMemory({samples:rows},{minimumWallSeconds:7200});
 assert.equal(r.longestContinuousWallSeconds,600);assert.ok(r.continuityIssues.includes('insufficient-continuous-wall-time'));
});

test('second-rounded UI clock at 0.1x does not classify every repeated five-second sample as a stall',()=>{
 const rows=samples().map((row,i)=>({...row,simulationTime:`00:${String(Math.floor(i/2)).padStart(2,'0')}`}));
 const r=reviewBrowserMemory({samples:rows});assert.deepEqual(r.continuityIssues,[]);
 assert.equal(r.longestContinuousWallSeconds,600);assert.equal(r.maximumUnchangedClockSeconds,5);
 assert.equal(r.repeatedClockSamples,60);
});

test('sustained twenty-second frozen clock is still rejected and splits continuous coverage',()=>{
 const rows=samples();for(let i=31;i<=35;i++)rows[i].simulationTime=rows[30].simulationTime;
 const r=reviewBrowserMemory({samples:rows});assert.ok(r.continuityIssues.includes('nonadvancing-simulation-interval'));
 assert.equal(r.maximumUnchangedClockSeconds,25);assert.ok(r.longestContinuousWallSeconds<600);
});
