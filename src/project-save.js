export function projectSnapshot(layout,params,playback){
 const copy=structuredClone(layout);
 copy.simulationParams={...copy.simulationParams,...params,playback:Math.max(1,Math.min(50,Number(playback)||1))};
 return copy;
}
export async function saveProjectAs(snapshot){
 const suggested=(snapshot.name||'conveyor-layout').replace(/[\\/:*?"<>|]/g,'_')+'.json';
 if(typeof window.showSaveFilePicker==='function'){
  const handle=await window.showSaveFilePicker({suggestedName:suggested,types:[{description:'레이아웃 프로젝트 JSON',accept:{'application/json':['.json']}}]});
  const stream=await handle.createWritable();await stream.write(JSON.stringify(snapshot,null,2));await stream.close();return handle.name;
 }
 const answer=window.prompt('저장할 파일 이름을 입력하세요.',suggested);if(answer===null)return null;
 const name=answer.trim().replace(/[\\/:*?"<>|]/g,'_');if(!name)throw new Error('파일 이름을 입력해 주세요.');
 const filename=/\.json$/i.test(name)?name:name+'.json',url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return filename;
}
