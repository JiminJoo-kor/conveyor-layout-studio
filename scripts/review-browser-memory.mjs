import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function reviewBrowserMemory(record,{warmupSeconds=120,minimumWallSeconds=300,maxSampleGapSeconds=20}={}){
 const samples=record.samples||[],seconds=value=>{
  const parts=String(value??'').trim().split(':').map(Number);
  return parts.length>=2&&parts.every(Number.isFinite)?parts.reduce((n,p)=>n*60+p,0):null;
 };
 const running=samples.filter(s=>s.runState==='실행 중'),issues=[];
 let maximumGap=0,stalledIntervals=0,resetIntervals=0;
 for(let i=1;i<running.length;i++){
  const previous=running[i-1],current=running[i],gap=current.wallSeconds-previous.wallSeconds;
  maximumGap=Math.max(maximumGap,gap);
  const before=seconds(previous.simulationTime),after=seconds(current.simulationTime);
  if(before===null||after===null){issues.push('missing-simulation-time');continue;}
  if(after<before)resetIntervals++;
  if(after===before&&gap>=4)stalledIntervals++;
 }
 const first=running[0],last=running.at(-1),wallSeconds=last&&first?last.wallSeconds-first.wallSeconds:0;
 if(first&&last&&samples.some(s=>s.wallSeconds>first.wallSeconds&&s.wallSeconds<last.wallSeconds&&s.runState!=='실행 중'))issues.push('interrupted-run-state');
 if(wallSeconds<minimumWallSeconds)issues.push('insufficient-continuous-wall-time');
 if(maximumGap>maxSampleGapSeconds)issues.push('sampling-interruption');
 if(resetIntervals)issues.push('simulation-clock-reset');
 if(stalledIntervals)issues.push('nonadvancing-simulation-interval');
 if(running.some(s=>s.visibility!=='visible'))issues.push('background-samples');
 const steady=running.filter(s=>s.wallSeconds>=(first?.wallSeconds||0)+warmupSeconds);
 const bins=new Map();
 for(const s of steady){const minute=Math.floor((s.wallSeconds-first.wallSeconds)/60);if(!bins.has(minute))bins.set(minute,[]);bins.get(minute).push(s);}
 const windows=[...bins].map(([minute,rows])=>{
  const heaps=rows.map(s=>s.jsHeapBytes).filter(x=>Number.isFinite(x)&&x>0);
  return{minute,samples:rows.length,heapMinMiB:heaps.length?Math.min(...heaps)/1048576:null,heapMaxMiB:heaps.length?Math.max(...heaps)/1048576:null,domMin:Math.min(...rows.map(s=>s.domNodes)),domMax:Math.max(...rows.map(s=>s.domNodes))};
 });
 if(!windows.length||windows.some(w=>w.heapMinMiB===null))issues.push('insufficient-heap-samples');
 const completeWindows=windows.filter(w=>w.samples>=10&&w.heapMinMiB!==null);
 return{sampleCount:samples.length,runningSamples:running.length,wallSeconds,simulationSecondsAdvanced:first&&last?seconds(last.simulationTime)-seconds(first.simulationTime):0,maximumSampleGapSeconds:maximumGap,stalledIntervals,resetIntervals,continuityIssues:[...new Set(issues)],windows,heapFloorChangeMiB:completeWindows.length>=2?completeWindows.at(-1).heapMinMiB-completeWindows[0].heapMinMiB:null,scope:'Observed JS heap without forced GC and DOM counts; excludes browser native/GPU memory. Continuity validation is not proof of no memory leak.',lastSample:samples.at(-1)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!process.argv[2])throw Error('Usage: node scripts/review-browser-memory.mjs input.json [output.json]');
 const report=reviewBrowserMemory(JSON.parse(readFileSync(process.argv[2],'utf8')));
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));
}
