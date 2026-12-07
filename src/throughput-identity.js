// Names are labels, never the identity of a warehouse measurement boundary.
export function scopedLineThroughput(layout,warehouses,state,elapsed){
 const normalize=name=>String(name||'').replace(/입고|출고|inbound|outbound/gi,'').replace(/\s+/g,'').toLowerCase();
 const rows=new Map(),branches=layout.cadSchematic?.inboundBranches||[];
 const addRow=(id,name,extra={})=>{if(!rows.has(id))rows.set(id,{id,name,...extra,generated:0,asrsInbound:0,asrsOutbound:0});return rows.get(id);};
 for(const warehouse of warehouses)for(const [name,zone] of Object.entries(warehouse.zones||{})){
  const index=zone.index??Object.keys(warehouse.zones).indexOf(name),lineId=zone.id||`${warehouse.equipmentId}:zone:${index+1}`;
  addRow(lineId,name,{lineId,equipmentId:warehouse.equipmentId});
 }
 const matches=name=>[...rows.values()].filter(row=>normalize(row.name)===normalize(name));
 branches.forEach((branch,index)=>{if(!matches(branch.name).length)addRow(branch.id||`branch:${index}`,branch.name,{branchId:branch.id});});
 const resolve=(name,equipmentId,lineId,type)=>{
  if(lineId&&rows.has(lineId))return rows.get(lineId);
  const candidates=matches(name),scoped=candidates.filter(row=>row.equipmentId===equipmentId);
  if(scoped.length===1)return scoped[0];
  if(candidates.length===1&&(!equipmentId||!candidates[0].equipmentId||type==='source-injected'))return candidates[0];
  // Older ambiguous logs are not attributed to an arbitrary warehouse.
  return addRow(lineId||JSON.stringify(['unresolved',equipmentId||'',name]),name||'라인 미확인',{equipmentId,unresolved:true});
 };
 const add=(type,name,count,equipmentId,lineId)=>{
  const field={'source-injected':'generated','asrs-stored':'asrsInbound','asrs-handoff-complete':'asrsOutbound'}[type];
  if(field&&name)resolve(name,equipmentId,lineId,type)[field]+=count;
 };
 for(const [key,count] of Object.entries(state.historySummary?.eventCounts||{})){
  const [type,name,field,equipmentId,lineId]=JSON.parse(key);
  if(['flowKey','zone','outboundLine'].includes(field))add(type,name,count,equipmentId,lineId);
 }
 for(const event of state.events||[])add(event.type,event.type==='source-injected'?event.flowKey:event.type==='asrs-stored'?event.zone:event.throughputLine||event.outboundLine,1,event.equipmentId,event.lineId);
 const seconds=Math.max(1,Number(elapsed)||0);
 return [...rows.values()].map(r=>{
  const duplicate=[...rows.values()].filter(x=>x.name===r.name).length>1;
  const owner=layout.equipment?.find(x=>x.id===r.equipmentId);
  return {...r,displayName:r.unresolved?`${r.name} · 식별 확인 필요`:duplicate?`${owner?.name||r.equipmentId||r.branchId||r.id} · ${r.name}`:r.name,generatedUph:r.generated/seconds*3600,asrsInboundUph:r.asrsInbound/seconds*3600,asrsOutboundUph:r.asrsOutbound/seconds*3600};
 });
}
