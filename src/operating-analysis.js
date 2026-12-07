// Equipment-seconds: parallel cargo never multiplies a machine's elapsed time.
export const operatingLabels={fault:'고장·비가동',active:'동작',waiting:'대기·차단',stored:'재고 보관',idle:'유휴·투입 없음'};
export function accumulateOperatingTime(engine,dt){
 const s=engine.state;if(!(dt>0))return;
 s.operatingTimes??={};
 const grouped=new Map();for(const token of s.cadTokens){if(!grouped.has(token.nodeId))grouped.set(token.nodeId,[]);grouped.get(token.nodeId).push(token);}
 for(const item of engine.nodes.values()){
  const tokens=grouped.get(item.id)||[],row=s.operatingTimes[item.id]??={equipmentId:item.id,seconds:{fault:0,active:0,waiting:0,stored:0,idle:0},reasons:{},elapsed:0};
  const fault=s.equipmentReliability?.[item.id]?.available===false,warehouse=s.warehouses?.[item.id],truck=s.outboundTrucks?.[item.id],stack=s.stackMachines?.[item.id];
  const moving=tokens.some(t=>Number(t.motionState?.velocity)>1e-5&&!t.beltInterlocked&&t.queueState!=='Queue');
  const timed=tokens.some(t=>!t.edge&&!t.motion&&Number.isFinite(t.readyAt)&&t.readyAt>s.t&&t.asrsPhase!=='stored');
  const special=warehouse&&Object.values(warehouse.stackers).some(line=>line.targetMode&&line.availableAt>s.t)||warehouse&&Object.values(warehouse.resources||{}).some(r=>r.owner&&r.readyAt>s.t)||truck?.phase==='exchanging'||Number(s.mobileReturns?.[item.id]?.completedAt)>s.t||stack&&!['waiting','holding','ready'].includes(stack.phase);
  const waits=tokens.filter(t=>t.waitDiagnostic?.reason&&t.asrsPhase!=='stored');
  const state=fault?'fault':moving||timed||special?'active':waits.length?'waiting':tokens.some(t=>t.asrsPhase==='stored')?'stored':tokens.length||stack&&(stack.held.length||stack.deck.length||stack.outgoing.length)?'waiting':'idle';
  const reason=state==='fault'?'설비 고장/비가동':state==='waiting'?(waits[0]?.waitDiagnostic?.reason||'작업 조건·묶음 수량 대기'):null;
  row.seconds[state]+=dt;row.elapsed+=dt;row.state=state;row.reason=reason;row.occupancy=tokens.length;
  row.remainingSeconds=waits.reduce((max,t)=>Math.max(max,Number(t.waitDiagnostic.remainingSeconds)||0),0);
  if(reason){const key=state+':'+reason;row.reasons[key]=(row.reasons[key]||0)+dt;}
 }
}
export function operatingAnalysis(state,nodes=[]){
 const names=new Map(nodes.map(n=>[n.id,n.name||n.id]));
 return Object.values(state?.operatingTimes||{}).map(row=>({...row,name:names.get(row.equipmentId)||row.equipmentId,label:operatingLabels[row.state],lostSeconds:row.seconds.waiting+row.seconds.fault,waitPercent:row.elapsed?100*row.seconds.waiting/row.elapsed:0})).sort((a,b)=>b.lostSeconds-a.lostSeconds||a.equipmentId.localeCompare(b.equipmentId));
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderOperatingAnalysis(rows=[]){
 return `<h3>실측 설비 시간 · 대기 병목 후보</h3><p>시뮬레이션 고정 주기 표본 · 단위: 설비·초. 고장 → 동작 → 대기 → 보관 → 유휴 순으로 한 상태만 집계합니다. 병렬 작업 중 일부 물류의 대기는 설비 전체 대기로 합산하지 않습니다. 대기가 길다는 사실만으로 원인 설비를 확정하지 않습니다.</p><div class="table-wrap"><table><thead><tr><th>설비 / ID</th><th>현재 상태 · 사유</th><th>점유</th><th>대기 잔여(초)</th><th>동작(초)</th><th>대기(초)</th><th>고장(초)</th><th>보관(초)</th><th>유휴(초)</th><th>측정 합계(초)</th><th>누적 대기·고장 사유</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${escape(r.name)}<br><small>${escape(r.equipmentId)}</small></td><td>${escape(r.label)}${r.reason?'<br>'+escape(r.reason):''}</td><td>${r.occupancy}</td><td>${r.remainingSeconds>0?r.remainingSeconds.toFixed(2):'—'}</td>${['active','waiting','fault','stored','idle'].map(k=>`<td>${r.seconds[k].toFixed(2)}</td>`).join('')}<td>${r.elapsed.toFixed(2)}</td><td>${Object.entries(r.reasons).sort((a,b)=>b[1]-a[1]).map(([reason,seconds])=>escape(reason.replace(/^[^:]+:/,''))+': '+seconds.toFixed(2)+'초').join('<br>')||'—'}</td></tr>`).join('')||'<tr><td colspan="11">재생 후 실측 시간이 누적됩니다.</td></tr>'}</tbody></table></div>`;
}
