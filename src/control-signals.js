// Optional simulation I/O. Physical occupancy remains authoritative, even when
// the sampled signal is delayed. All durations use simulation seconds.
export const controlParameterLabels={plcScanTime:'PLC 스캔 주기(초)',signalDelay:'인계 승인 통신 지연(초)',handoverTimeout:'인계 승인 경고 시간(초)',handoverAckTime:'인계 완료 확인 지연(초)',communicationFault:'통신 단절 모의(0 정상 / 1 단절)',sensorOnDelay:'센서 ON 지연(초)',sensorOffDelay:'센서 OFF 지연(초)',sensorDebounce:'센서 디바운스(초)'};
export const controlParameterKeys=Object.keys(controlParameterLabels);
const seconds=(p,key)=>Math.max(0,Number(p?.[key])||0);
const linkKey=edge=>JSON.stringify([edge.from,edge.fromPort||'',edge.to,edge.toPort||'']);
export const controlEnabled=item=>['plcScanTime','signalDelay','handoverTimeout','handoverAckTime','communicationFault'].some(key=>seconds(item?.parameters,key)>0);

export class ControlSignals {
 constructor(emit=()=>{}){this.emit=emit;this.transfers=new Map();this.sensors=new Map();this.sampleCache=new Map();}
 // Queries can repeat during fixed-point permission stabilization. No query
 // increments a timer: deadlines and scan boundaries use absolute engine time.
 permit(token,edge,from,to,time,physical){
  const p=from?.parameters||{},offline=Number(p.communicationFault)===1||Number(to?.parameters?.communicationFault)===1;
  if(!this.transfers.size&&!controlEnabled(from)&&!offline)return physical;
  const link=linkKey(edge),key=JSON.stringify([link,token.id]);
  if(!controlEnabled(from)&&!offline&&!this.transfers.has(key))return physical;
  let record=this.transfers.get(key);
  if(!record){record={key,link,productId:token.id,sourceId:edge.from,targetId:edge.to,requestedAt:time,phase:'requested',stableSince:null,warned:false};this.transfers.set(key,record);this.event('plc-request',record,time);}
  if(record.phase==='complete')return false;
  const occupied=[...this.transfers.values()].some(other=>other!==record&&other.link===link&&other.phase==='complete');
  const reason=offline?'통신 단절':occupied?'이전 인계 완료 확인 대기':!physical?'하류 수용 조건 대기':null;
  if(reason){if(record.phase==='approved')this.event('plc-approval-revoked',record,time,reason);record.phase='requested';record.stableSince=null;record.reason=reason;}
  else {
   record.stableSince??=time;
   const scan=seconds(p,'plcScanTime'),sampledAt=scan?Math.ceil((record.stableSince-1e-9)/scan)*scan:record.stableSince;
   const readyAt=sampledAt+seconds(p,'signalDelay');record.readyAt=readyAt;record.reason='PLC 스캔·승인 지연 대기';
   if(time+1e-9>=readyAt){if(record.phase!=='approved')this.event('plc-approved',record,time);record.phase='approved';record.reason=null;}
  }
  const timeout=seconds(p,'handoverTimeout');
  if(record.phase!=='approved'&&timeout>0&&time-record.requestedAt+1e-9>=timeout&&!record.warned){record.warned=true;this.event('plc-timeout',record,time,record.reason);}
  return physical&&record.phase==='approved';
 }
 event(type,record,time,reason){this.emit(type,{equipmentId:record.sourceId,targetId:record.targetId,productId:record.productId,signalTime:time,...(reason?{reason}:{})});}
 complete(token,edge,from,time){
  const key=JSON.stringify([linkKey(edge),token.id]),record=this.transfers.get(key);if(!record)return;
  record.phase='complete';record.completedAt=time;record.remainingAck=seconds(from?.parameters,'handoverAckTime');record.lastAt=time;record.reason='인계 완료 확인 대기';this.event('plc-complete',record,time);
 }
 update(time,nodes,reliability,tokens){
  const live=new Set(tokens.map(token=>token.id));
  for(const [key,record] of this.transfers){
   if(record.phase==='complete'){
    const available=[record.sourceId,record.targetId].every(id=>Number(nodes.get(id)?.parameters?.communicationFault)!==1&&reliability?.[id]?.available!==false);
    if(available)record.remainingAck=Math.max(0,record.remainingAck-Math.max(0,time-record.lastAt));record.lastAt=time;
    if(available&&record.remainingAck<=1e-9){this.event('plc-acknowledged',record,time);this.transfers.delete(key);}
   }else if(!live.has(record.productId)||!tokens.some(token=>token.id===record.productId&&token.nodeId===record.sourceId)){this.event('plc-request-cancelled',record,time,'물류 소유 또는 경로 변경');this.transfers.delete(key);}
  }
 }
 sample(id,raw,time,p={}){
  const cached=this.sampleCache.get(id);
  if(cached&&Object.keys(raw).length===Object.keys(cached.input).length&&Object.keys(raw).every(key=>cached.input[key]===raw[key])&&['entryOccupied','exitOccupied'].every(name=>cached.result[name]===Boolean(raw[name])&&!cached.result[name+'Rising']&&!cached.result[name+'Falling']))return cached.result;
  const result={...raw,raw:{entryOccupied:raw.entryOccupied,exitOccupied:raw.exitOccupied}};
  for(const name of ['entryOccupied','exitOccupied']){
   const key=JSON.stringify([id,name]);let channel=this.sensors.get(key);
   if(!channel){channel={value:false,candidate:false,since:time,rising:false,falling:false};this.sensors.set(key,channel);}
   channel.rising=false;channel.falling=false;
   const value=Boolean(raw[name]);if(value!==channel.candidate){channel.candidate=value;channel.since=time;}
   const delay=seconds(p,value?'sensorOnDelay':'sensorOffDelay')+seconds(p,'sensorDebounce'),scan=seconds(p,'plcScanTime'),due=channel.since+delay,sampledAt=scan?Math.ceil((due-1e-9)/scan)*scan:due;
   if(channel.value!==value&&time+1e-9>=sampledAt){channel.rising=value;channel.falling=!value;channel.value=value;this.emit('sensor-signal-changed',{equipmentId:id,sensor:name,value,signalTime:time});}
   result[name]=channel.value;result[name+'Rising']=channel.rising;result[name+'Falling']=channel.falling;
  }
  this.sampleCache.set(id,{input:{...raw},result});
  return result;
 }
 hasTimedWork(time,nodes,reliability){
  return [...this.transfers.values()].some(record=>record.reason==='PLC 스캔·승인 지연 대기'&&record.readyAt>time||record.phase==='complete'&&record.remainingAck>0&&[record.sourceId,record.targetId].every(id=>Number(nodes.get(id)?.parameters?.communicationFault)!==1&&reliability?.[id]?.available!==false));
 }
 snapshot(){return [...this.transfers.values()].map(record=>({...record}));}
}
