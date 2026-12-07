import {createStackerResources,resizedStackerAssignments} from './stacker-resources.js';
import {distanceLabel,inputDisplayValue,inputStoredValue} from './distance-units.js';
import {initializeAsrsHandoverPositions} from './asrs-parameter-defaults.js';
import { equipmentPorts } from './route.js';

export const hasAsrsStations=item=>['asrs','stackerCrane'].includes(item?.type);
export const stationId=(parent,index,kind)=>`${parent}::station-${index+1}-${kind}`;
const portIndex=port=>{const match=/^product-(\d+)-(in|out)$/.exec(port||'');return match?Number(match[1])-1:null;};

// Dimensions are derived; operator overrides belong to the persistent interface.
const autoStationParameters=new Set(['length','width']);
function stationOverrides(child,defaults={},stored={}){
  const overrides={...(stored||{}),...(child?.asrsStation?.parameterOverrides||{})};
  const baseline=child?.asrsStation?.derivedParameters||defaults;
  for(const [key,value] of Object.entries(child?.parameters||{})){
    if(autoStationParameters.has(key))continue;
    if(JSON.stringify(value)!==JSON.stringify(baseline[key]))overrides[key]=structuredClone(value);
  }
  return overrides;
}
function stationDefaults(parent,layout,spec){return {length:spec.length,width:spec.width,speed:spec.speed,safetyGap:spec.gap,continuousHandover:1,handoverDelay:0,acceleration:Number(parent.parameters?.stationAcceleration)||.8,deceleration:Number(parent.parameters?.stationDeceleration)||.8,loadCapacity:Math.max(Number(parent.parameters?.loadCapacity)||1000,(Number(layout.cargoSpec?.weight)||100)*spec.count),availability:100,efficiency:100};}
export function compactAsrsStations(layout){
  const result=structuredClone(layout),children=new Map(result.equipment.filter(e=>e.asrsStation).map(e=>[e.id,e]));
  for(const parent of result.equipment.filter(hasAsrsStations)){
    parent.parameters??={};
    if(![...children.values()].some(child=>child.asrsStation.parentId===parent.id))continue;
    parent.parameters.stationInterfaces=[...children.values()].filter(child=>child.asrsStation.parentId===parent.id).map(child=>{const overrides=stationOverrides(child,stationDefaults(parent,result,asrsStationSpec(parent,result,child.asrsStation.kind,child.asrsStation.index)));return {id:child.id,index:child.asrsStation.index,kind:child.asrsStation.kind,...(child.asrsStation.placement?{placement:child.asrsStation.placement}:{}),...(Object.keys(overrides).length?{parameterOverrides:overrides}:{})};});
  }
  result.equipment=result.equipment.filter(e=>!e.asrsStation);
  if(result.cadSchematic?.edges)result.cadSchematic.edges=result.cadSchematic.edges.filter(edge=>!edge.asrsStationInternal).map(edge=>{
    const compact={...edge};
    for(const end of ['from','to']){const child=children.get(compact[end]);if(!child)continue;const station=child.asrsStation;compact[end]=station.parentId;compact[`${end}Port`]=`product-${station.index+1}-${station.kind}`;}
    return compact;
  });
  return result;
}

function inboundLineIndex(nodeId,edges,branches){
  let frontier=[nodeId];const seen=new Set();
  while(frontier.length){const matches=new Set();for(const id of frontier)branches.forEach((branch,index)=>{if(branch.nodeIds?.includes(id))matches.add(index);});if(matches.size===1)return [...matches][0];if(matches.size>1)return null;
    const next=[];for(const id of frontier){if(seen.has(id))continue;seen.add(id);for(const edge of edges)if(edge.to===id&&!seen.has(edge.from))next.push(edge.from);}frontier=next;
  }return null;
}

export function asrsStationSpec(parent,layout,kind,index=null){
  const p=parent.parameters||{},spec=layout.cargoSpec||{},mm=spec.unit==='mm'||!spec.unit&&(Number(spec.length)>20||Number(spec.width)>20),scale=spec.unit==='cm'?.01:mm?.001:1;
  const length=Number(spec.length)||(mm?1200:1.2),width=Number(spec.width)||(mm?800:.8);
  // Circumscribed footprint accommodates retained cargo orientation, including AMR rotations.
  const footprint=Math.hypot(length*scale,width*scale),gap=Math.max(.02,Number(p.stationSafetyGap??.2)),margin=.1;
  const count=Math.max(1,Math.round(Number(index==null?null:p.stationLineCounts?.[index]?.[kind])||Number(p[kind==='in'?'infeedBufferCount':'outfeedBufferCount'])||Number(p.retrievalCarryCount)||1));
  return {count,footprint,gap,margin,length:count*footprint+(count-1)*gap+2*margin,width:footprint+2*margin,speed:Math.max(.01,Number(p.stationConveyorSpeed)||.5),visualLength:layout.cadViewMode==='hybrid'?58:78,visualWidth:layout.cadViewMode==='hybrid'?16:24};
}

export function positionAsrsStations(layout){
  const parents=new Map(layout.equipment.filter(hasAsrsStations).map(p=>[p.id,p]));
  for(const parent of parents.values()){
    const p=parent.parameters,count=Math.max(1,Number(p.productTypes)||3),width=asrsStationSpec(parent,layout,'in').visualWidth,spacing=width+40,inSide=p.infeedSide||'left',outSide=p.outfeedSide||'right',same=inSide===outSide,span=(count*(same?2:1))*spacing+48;
    p.stationVisualSpacing=spacing;parent.asrsVisualBounds={width:Math.max(280,[inSide,outSide].some(s=>['top','bottom'].includes(s))?span:178),height:Math.max(count*84+40,[inSide,outSide].some(s=>['left','right'].includes(s))?span:132)};
  }
  for(const child of layout.equipment.filter(e=>e.asrsStation)){
    const parent=parents.get(child.asrsStation.parentId);if(!parent)continue;
    const {index,kind}=child.asrsStation,spec=asrsStationSpec(parent,layout,kind,index),p=parent.parameters||{},side=p[kind==='in'?'infeedSide':'outfeedSide']||(kind==='in'?'left':'right');
    const directions={left:{x:-1,y:0,angle:180},right:{x:1,y:0,angle:0},top:{x:0,y:-1,angle:-90},bottom:{x:0,y:1,angle:90}},direction=directions[side]||directions.left;
    const angle=(Number(parent.rotation)||0)*Math.PI/180,dx=direction.x*Math.cos(angle)-direction.y*Math.sin(angle),dy=direction.x*Math.sin(angle)+direction.y*Math.cos(angle);
    const ports=equipmentPorts(parent),anchor=ports[`product-${index+1}-${kind}`],offset=spec.visualLength/2+8;if(!anchor)continue;
    child.x=parent.x+(anchor.x-parent.x)+dx*offset;child.y=parent.y+(anchor.y-parent.y)+dy*offset;
    child.rotation=(Number(parent.rotation)||0)+direction.angle+(kind==='in'?180:0);
    const placement=child.asrsStation.placement;
    if(placement){child.x=parent.x+placement.x*Math.cos(angle)-placement.y*Math.sin(angle);child.y=parent.y+placement.x*Math.sin(angle)+placement.y*Math.cos(angle);child.rotation=(Number(parent.rotation)||0)+placement.rotation;}
    const gap=Number(child.parameters.safetyGap??spec.gap),length=spec.count*spec.footprint+(spec.count-1)*gap+2*spec.margin;
    Object.assign(child.asrsStation,spec,{gap,length,speed:child.parameters.speed??spec.speed});Object.assign(child.parameters,{length,width:spec.width});
  }
}

// Reconcile derived children, not a one-project migration. IDs survive JSON round trips.
export function syncAsrsStations(layout){
  const old=new Map(layout.equipment.filter(e=>e.asrsStation).map(e=>[e.id,e])),parents=layout.equipment.filter(hasAsrsStations);
  if(!parents.length&&!old.size)return layout;
  layout.cadSchematic??={edges:[],lanes:[],inboundBranches:[]};
  const edges=(layout.cadSchematic.edges||[]).filter(e=>!e.asrsStationInternal).map(edge=>{
    const result={...edge};for(const end of ['from','to']){const child=old.get(result[end]);if(child){const station=child.asrsStation;result[end]=station.parentId;result[`${end}Port`]=`product-${station.index+1}-${station.kind}`;}}
    return result;
  });
  layout.equipment=layout.equipment.filter(e=>!e.asrsStation);
  for(const parent of parents){
    initializeAsrsHandoverPositions(parent);parent.parameters??={};parent.parameters.stationConveyorsEnabled=1;
    const count=Math.max(1,Math.round(Number(parent.parameters?.productTypes)||3));
    if(parent.parameters.productTypes==null)parent.parameters.productTypes=count;
    for(let index=0;index<count;index++)for(const kind of ['in','out']){
      const retained=[...old.values()].find(n=>n.asrsStation.parentId===parent.id&&n.asrsStation.index===index&&n.asrsStation.kind===kind),storedInterface=parent.parameters.stationInterfaces?.find(entry=>entry.index===index&&entry.kind===kind);
      const id=retained?.id||storedInterface?.id||stationId(parent.id,index,kind),spec=asrsStationSpec(parent,layout,kind,index),name=parent.parameters?.zoneNames?.[index]||layout.cadSchematic.inboundBranches?.[index]?.name||`품목 ${index+1}`;
      const item=retained||{id,type:'conveyor',x:0,y:0,rotation:0};
      const derivedParameters=stationDefaults(parent,layout,spec),parameterOverrides=stationOverrides(retained,derivedParameters,storedInterface?.parameterOverrides);
      Object.assign(item,{name:`${parent.name||'AS/RS'} · ${name} ${kind==='in'?'입고':'출고'} CV`,asrsStation:{placement:item.asrsStation?.placement||storedInterface?.placement,parentId:parent.id,index,kind,...spec,derivedParameters,parameterOverrides},source:{origin:'dxf',parameterLengthUnit:'m',reason:'asrs-station'},reviewStatus:'approved',parameters:{...derivedParameters,...parameterOverrides}});
      layout.equipment.push(item);
      edges.push(kind==='in'?{from:id,to:parent.id,fromPort:'right',toPort:`product-${index+1}-in`,kind:'warehouse',asrsStationInternal:parent.id}:{from:parent.id,to:id,fromPort:`product-${index+1}-out`,toPort:'left',kind:'warehouse',asrsStationInternal:parent.id});
    }
    // A legacy unnumbered output was shared by every stacker. Preserve that fan-in.
    for(const edge of [...edges])if(!edge.asrsStationInternal&&edge.from===parent.id&&portIndex(edge.fromPort)==null){edge.fromPort='product-1-out';for(let index=1;index<count;index++)edges.push({...edge,fromPort:`product-${index+1}-out`});}
    const originalEdges=edges.map(edge=>({...edge}));
    for(const edge of edges){if(edge.asrsStationInternal)continue;for(const [end,kind] of [['to','in'],['from','out']])if(edge[end]===parent.id){
      let index=portIndex(edge[`${end}Port`]);
      if(index==null&&kind==='in')index=inboundLineIndex(edge.from,originalEdges,layout.cadSchematic.inboundBranches||[]);
      // Invalid explicit product ports remain invalid, so validation reports them instead of rerouting cargo.
      if(index!=null&&index>=count)continue;
      index=Math.max(0,index??0);edge[end]=layout.equipment.find(n=>n.asrsStation?.parentId===parent.id&&n.asrsStation.index===index&&n.asrsStation.kind===kind)?.id||stationId(parent.id,index,kind);edge[`${end}Port`]=kind==='in'?'left':'right';
    }}
  }
  layout.cadSchematic.edges=[...edges.filter(e=>!e.asrsStationInternal),...edges.filter(e=>e.asrsStationInternal)];positionAsrsStations(layout);return layout;
}

export function appendAsrsStationControls(items,root,layout,onChange){
  for(const item of items.filter(e=>['asrs','stackerCrane'].includes(e.type))){
    const card=root.querySelector(`[data-parameter-card="${CSS.escape(item.id)}"]`);if(!card)continue;
    const group=document.createElement('section');group.className='parameter-option-group asrs-flow-configuration';
    const title=document.createElement('h3');title.className='asrs-flow-stage';title.innerHTML='<span>1</span> Connection';group.append(title);
    const stationHeading=document.createElement('strong');stationHeading.className='parameter-option-title asrs-flow-stage';stationHeading.innerHTML='<span>2</span> Station Conveyor';group.append(stationHeading);
    for(const key of ['stackerCount','productTypes']){const input=card.querySelector('[data-parameter="'+key+'"]');input?.addEventListener('change',()=>{const value=Number(input.value);if(Number.isInteger(value)&&value>0)item.parameters.stackerResourceAssignments=resizedStackerAssignments(item,{[key]:value});});}
    const names=Array.from({length:Number(item.parameters.productTypes)||3},(_,index)=>item.parameters.zoneNames?.[index]||layout.cadSchematic?.inboundBranches?.[index]?.name||'품목 '+(index+1)),resources=createStackerResources(item,names);
    const required=document.createElement('p');required.textContent='AS/RS 필수 구성 · 모든 라인에 입고·출고 스테이션이 자동 배치됩니다. 실제 스태커 '+Object.keys(resources).length+'대 · '+Object.values(resources).map(r=>'#'+r.index+': '+(r.lines.join(' / ')||'예비')).join(' · ')+'. 공유 자원은 작업·인계 확인 완료 후 다음 라인에 배정됩니다. 라인 간 이동은 설정한 전환시간으로 계산하며 레일 경로 모션은 별도 모델입니다.';group.append(required);
    {for(const [key,label,kind] of [['infeedBufferCount','라인별 입고 수용 수량','in'],['outfeedBufferCount','라인별 출고 수용 수량','out'],['stationConveyorSpeed','내부 컨베이어 속도(m/s)',null],['stationSafetyGap','내부 최소 안전간격(m)',null],['stationAcceleration','내부 컨베이어 가속도(m/s²)',null],['stationDeceleration','내부 컨베이어 감속도(m/s²)',null]]){
      const row=document.createElement('label'),input=document.createElement('input');input.type='number';input.min=kind?'1':'.02';input.step=kind?'1':'.01';input.value=kind?asrsStationSpec(item,layout,kind).count:item.parameters[key]??(key==='stationConveyorSpeed'?.5:key==='stationSafetyGap'?.2:.8);input.value=inputDisplayValue(key,input.value);input.min=inputDisplayValue(key,input.min);input.step=key==='stationSafetyGap'?'1':input.step;const displayLabel=distanceLabel(key,label);input.setAttribute('aria-label',displayLabel);row.append(displayLabel,input);group.append(row);input.addEventListener('change',()=>{if(!input.checkValidity())return;onChange(item,key,inputStoredValue(key,input.value));});
    }
    for(const kind of ['in','out']){const spec=asrsStationSpec(item,layout,kind),text=document.createElement('p');text.textContent=`${kind==='in'?'입고':'출고'}: 라인당 ${spec.count}개 · 자동 길이 ${Math.round(spec.length*1000)}mm × 폭 ${Math.round(spec.width*1000)}mm`;group.append(text);}
    const perLine=document.createElement('details'),summary=document.createElement('summary');summary.textContent='라인별 개별 수량·자동 치수';perLine.append(summary);
    for(let index=0;index<Math.max(1,Number(item.parameters.productTypes)||3);index++){
      const name=item.parameters.zoneNames?.[index]||layout.cadSchematic?.inboundBranches?.[index]?.name||`품목 ${index+1}`;
      const assignmentRow=document.createElement('label'),assignment=document.createElement('select');assignment.setAttribute('aria-label',name+' 담당 스태커');
      for(const resource of Object.values(resources)){const option=document.createElement('option');option.value=String(resource.index);option.textContent='스태커 #'+resource.index;option.selected=resource.lines.includes(name);assignment.append(option);}
      assignmentRow.append(name+' 담당 스태커',assignment);perLine.append(assignmentRow);assignment.addEventListener('change',()=>onChange(item,'stackerResourceAssignments',{...item.parameters.stackerResourceAssignments,[index]:Number(assignment.value)}));
      for(const kind of ['in','out']){const spec=asrsStationSpec(item,layout,kind,index),row=document.createElement('label'),input=document.createElement('input');input.type='number';input.min='1';input.step='1';input.value=spec.count;input.setAttribute('aria-label',`${name} ${kind==='in'?'입고':'출고'} 수량`);row.append(`${name} ${kind==='in'?'입고':'출고'} · ${Math.round(spec.length*1000)}mm`,input);perLine.append(row);input.addEventListener('change',()=>{if(!input.checkValidity())return;const counts=structuredClone(item.parameters.stationLineCounts||{});counts[index]={...counts[index],[kind]:Number(input.value)};onChange(item,'stationLineCounts',counts);});}
    }group.append(perLine);
    const interfaceHeading=document.createElement('strong');interfaceHeading.className='parameter-option-title asrs-flow-stage';interfaceHeading.innerHTML='<span>3</span> Interface';group.append(interfaceHeading);
    const external=(layout.cadSchematic?.edges||[]).filter(edge=>!edge.asrsStationInternal).map(edge=>{const child=layout.equipment.find(node=>node.asrsStation&&(node.id===edge.from||node.id===edge.to));return child?.asrsStation?.parentId===item.id?child:null;}).filter(Boolean),connected=new Set(external.map(child=>`${child.asrsStation.index}:${child.asrsStation.kind}`));
    const interfaceStatus=document.createElement('p');interfaceStatus.textContent=`외부 연결 ${connected.size} / ${Math.max(1,Number(item.parameters.productTypes)||3)*2} · 저장 기준: AS/RS product-N-in/out`;group.append(interfaceStatus);
    const requested=Math.max(...Array.from({length:Math.max(1,Number(item.parameters.productTypes)||3)},(_,index)=>asrsStationSpec(item,layout,'out',index).count)),weight=Number(layout.cargoSpec?.weight)||100,limit=Number(item.parameters.loadCapacity)||1000;
    if(requested*weight>limit){const warning=document.createElement('p');warning.setAttribute('role','status');warning.textContent=`허용 하중 주의: 설정 ${requested}개 × ${weight}kg가 ${limit}kg을 초과합니다. 실제 1회 운반은 최대 ${Math.max(0,Math.floor(limit/weight))}개로 제한됩니다.`;group.append(warning);}
    const note=document.createElement('small');note.textContent='입고는 설정 수량을 받은 뒤 처리하며, 수량 미달 시 가능한 출고를 우선합니다. 출고는 실제 인출 묶음을 동시에 내려놓고 하류에는 설비별 승인으로 전달합니다. 출고 수용 수량이 스태커의 1회 운반 수량입니다. 라인별 개별 설정을 우선하며 재고가 부족하면 있는 수량만 인출합니다. 물류 크기·회전 자세·안전간격·양끝 여유로 치수를 자동 계산합니다. 총 허용 하중을 넘으면 운반 수량이 제한됩니다. Station Conveyor 치수는 자동 계산하며, 개별 속도·안전간격·고장 설정은 저장하고 다시 불러와도 유지합니다. 개별 설정이 없는 값은 부모 AS/RS 설정을 따릅니다. 변경 시 시뮬레이션이 초기화됩니다.';group.append(note);}
    card.append(group);
  }
}
