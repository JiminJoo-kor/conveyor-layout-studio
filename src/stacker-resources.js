// A capacity/dispatch model. Line storage coordinates remain line-local;
// line-change time represents the transfer between serviced aisles.
export const stackerResourceCount=item=>Math.max(1,Math.round(Number(item?.parameters?.stackerCount)||Number(item?.parameters?.productTypes)||3));
export function resizedStackerAssignments(item,change){
 const parameters={...item.parameters,...change},count=stackerResourceCount({parameters}),lines=Math.max(1,Number(parameters.productTypes)||3);
 return Object.fromEntries(Object.entries(parameters.stackerResourceAssignments||{}).filter(([line])=>Number(line)<lines).map(([line,id])=>[line,Number(id)<=count?Number(id):Number(line)%count+1]));
}
export function createStackerResources(item,names){
 const count=stackerResourceCount(item),assignments=item?.parameters?.stackerResourceAssignments||{};
 const resources=Object.fromEntries(Array.from({length:count},(_,index)=>[index+1,{id:`${item?.id||'warehouse'}:resource:${index+1}`,index:index+1,lines:[],owner:null,lastLine:null,readyAt:0,acquiredAt:0,position:null,mode:'inbound'}]));
 names.forEach((name,index)=>{const configured=Number(assignments[index]),id=Number.isInteger(configured)&&configured>=1&&configured<=count?configured:index%count+1;resources[id].lines.push(name);});
 return resources;
}

export function installStackerResources(Engine){
 Object.assign(Engine.prototype,{
  stackerResource(asrs,key){return Object.values(asrs.resources||{}).find(resource=>resource.lines.includes(key));},
  stackerLineActive(asrs,key){
   const line=this.updateAsrsLineState(key,asrs);
   const confirming=this.controlSignals.snapshot().some(record=>record.phase==='complete'&&record.sourceId===asrs.equipmentId&&JSON.parse(record.link)[1]===`product-${line.index+1}-out`);
   return confirming||Boolean(line.targetMode)||Number(line.handoffReleaseAt)>this.state.t+1e-9||Boolean(asrs.putawayMissions?.[key]||asrs.pickMissions?.[key])||this.state.cadTokens.some(token=>(token.nodeId===asrs.equipmentId&&['putaway','retrieval'].includes(token.asrsPhase)||token.edge?.to===asrs.equipmentId&&token.asrsInfeedAcceptedAt!=null)&&this.asrsStackerKey(token,asrs)===key);
  },
  asrsOutfeedConnected(asrs,key){
   const index=asrs.stackers[key]?.index;
   return (this.outgoing.get(asrs.equipmentId)||[]).some(edge=>{const target=this.nodes.get(edge.to);if(target?.asrsStation)return target.asrsStation.kind==='out'&&target.asrsStation.index===index&&(this.outgoing.get(target.id)||[]).length>0;return !edge.fromPort||edge.fromPort==='product-'+(index+1)+'-out';});
  },
  stackerLineDemand(asrs,key){
   const storage=this.nodes.get(asrs.equipmentId),zone=asrs.zones[key],index=zone.index;
   if(this.state.equipmentReliability?.[storage.id]?.available===false)return false;
   const stored=this.state.cadTokens.some(token=>token.nodeId===storage.id&&token.asrsPhase==='stored'&&(token.storageFlowKey||token.flowKey)===key&&zone.occupiedSlots[token.asrsTarget?.index]);
   const schedule=asrs.sequenceSchedules?.[key],sequenceReady=!schedule||schedule.active||this.state.t>=Number(schedule.nextDue||0);
   if(stored&&this.asrsOutfeedConnected(asrs,key)&&sequenceReady&&(zone.releaseRemaining>0||zone.inventory>=this.asrsBatchConfig(asrs).size))return true;
   const station=[...this.nodes.values()].find(item=>item.asrsStation?.parentId===storage.id&&item.asrsStation.index===index&&item.asrsStation.kind==='in');
   if(station&&zone.occupiedSlots.filter((v,i)=>!v&&!zone.reservedSlots?.[i]).length>=station.asrsStation.count&&this.state.equipmentReliability?.[station.id]?.available!==false&&Number(station.parameters?.communicationFault)!==1){
    const loads=this.state.cadTokens.filter(token=>token.nodeId===station.id).sort((a,b)=>(b.motionState?.position||0)-(a.motionState?.position||0));
    if(loads.length>=station.asrsStation.count&&loads.every((token,i)=>Number(token.motionState?.position)>=Number(station.parameters.length)-loads.slice(0,i).reduce((sum,prior)=>sum+this.minimumFollowingSpacing(station,prior),0)-1e-6))return true;
   }
   return this.state.cadTokens.some(token=>token.edge?.to===storage.id&&!this.nodes.get(token.nodeId)?.asrsStation&&this.asrsStackerKey(token,asrs)===key&&zone.inventory<zone.capacity);
  },
  stackerResourceBlocked(asrs,key){
   const resource=this.stackerResource(asrs,key);if(!resource||resource.lines.length<2)return false;
   if(resource.lines.some(line=>line!==key&&this.stackerLineActive(asrs,line)))return true;
   if(resource.owner)return resource.owner!==key||this.state.t+1e-9<resource.readyAt;
   // Round robin among ready lines, without claiming a resource for a probe.
   const start=(resource.lines.indexOf(resource.lastLine)+1)%resource.lines.length;
   const ordered=resource.lines.slice(start).concat(resource.lines.slice(0,start));
   const next=ordered.find(line=>this.stackerLineDemand(asrs,line));return Boolean(next&&next!==key);
  },
  claimStackerResource(asrs,key){
   const resource=this.stackerResource(asrs,key);if(!resource||resource.lines.length<2)return false;
   if(this.stackerResourceBlocked(asrs,key))return true;
   if(!resource.owner){
    if(!this.stackerLineDemand(asrs,key))return true;
    const line=asrs.stackers[key],changed=resource.lastLine!=null&&resource.lastLine!==key,storage=this.nodes.get(asrs.equipmentId);
    resource.owner=key;resource.acquiredAt=this.state.t;resource.readyAt=this.state.t+(changed?Math.max(0,Number(storage.parameters.stackerLineChangeTime)||0):0);
    if(resource.position)line.position={...resource.position};line.mode=resource.mode;
    this.emit('stacker-resource-acquired',{equipmentId:asrs.equipmentId,resourceId:resource.id,zone:key,fromLine:resource.lastLine,lineChangeDuration:resource.readyAt-this.state.t});
   }
   return this.state.t+1e-9<resource.readyAt;
  },
  stackerTimedWork(){
   return Object.values(this.state.warehouses).some(asrs=>this.state.equipmentReliability?.[asrs.equipmentId]?.available!==false&&(Object.values(asrs.resources||{}).some(r=>r.owner&&r.readyAt>this.state.t)||Object.values(asrs.stackers).some(line=>line.targetMode&&line.availableAt>this.state.t)));
  },
  stackerResourceDiagnostic(token){
   const asrs=this.warehouseAt(token.nodeId)||this.warehouseAt(token.edge?.to)||this.warehouseAt(this.nodes.get(token.nodeId)?.asrsStation?.parentId);if(!asrs)return null;
   const key=this.asrsStackerKey(token,asrs),r=this.stackerResource(asrs,key);if(!r||r.lines.length<2)return null;
   if(r.owner&&r.owner!==key)return{reason:'공유 스태커 #'+r.index+' · '+r.owner+' 작업 종료 대기',targetId:asrs.equipmentId,resourceId:r.id,blockerProductId:asrs.stackers[r.owner]?.activeTokenId??null};
   if(r.owner===key&&r.readyAt>this.state.t)return{reason:'공유 스태커 라인 전환 중',targetId:asrs.equipmentId,resourceId:r.id,remainingSeconds:r.readyAt-this.state.t};
   return null;
  },
  updateStackerResources(dt=0){
   for(const asrs of Object.values(this.state.warehouses)){
    if(this.state.equipmentReliability?.[asrs.equipmentId]?.available===false)for(const line of Object.values(asrs.stackers))if(line.targetMode){line.startedAt+=dt;line.availableAt+=dt;}
    for(const resource of Object.values(asrs.resources||{})){
    if(!resource.owner)continue;
    if(this.state.equipmentReliability?.[asrs.equipmentId]?.available===false){if(resource.readyAt>this.state.t)resource.readyAt+=dt;continue;}
    const key=resource.owner,line=asrs.stackers[key];
    if(this.state.t+1e-9<resource.readyAt||this.state.t<=resource.readyAt+this.fixedDt+1e-9||this.stackerLineActive(asrs,key))continue;
    resource.position=line.position?{...line.position}:resource.position;resource.mode=line.mode;resource.lastLine=key;resource.owner=null;
    this.emit('stacker-resource-released',{equipmentId:asrs.equipmentId,resourceId:resource.id,zone:key});
   }
   }
  }
 });
}
