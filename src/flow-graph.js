import {createStackerResources,stackerResourceCount} from './stacker-resources.js';
import {controlParameterKeys} from './control-signals.js';
import {variantValidationErrors} from './equipment-variants.js';
import {equipmentParameterMaster} from './parameter-master.js';
import {isFlowSource} from './flow-boundaries.js';
// Equipment IDs and directed ports, not CAD names or drawing coordinates, own flow.
export const isStorage = item => ['asrs', 'stackerCrane'].includes(item?.type);
export const isTransport = item => ['conveyor', 'sorter'].includes(item?.type);
export const productPort = port => {
  const match = /^product-(\d+)-(in|out)$/.exec(port || '');
  return match ? { index: Number(match[1]) - 1, direction: match[2] } : null;
};
export function validateFlowGraph(layout) {
  const errors = [], warnings = [], nodes = new Map();
  for (const item of layout.equipment || []) {
    if(!Object.hasOwn(equipmentParameterMaster,item.type))errors.push(`지원하지 않는 설비 유형: ${item.id} (${item.type ?? '유형 없음'})`);
    errors.push(...variantValidationErrors(item));
    if (!item.id || nodes.has(item.id)) errors.push(`설비 ID 중복/누락: ${item.id}`);
    nodes.set(item.id, item);
  }
  const seen = new Set();
  for (const edge of layout.cadSchematic?.edges || []) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    if (!from || !to) { errors.push(`연결 설비 없음: ${edge.from} → ${edge.to}`); continue; }
    if (from.type === 'processLine' || to.type === 'processLine') errors.push(`공정 라인 주석은 실행 연결점이 아닙니다: ${edge.from} → ${edge.to}`);
    if (from === to) errors.push(`동일 설비 자기 연결: ${edge.from}`);
    const key = [edge.from, edge.fromPort || '', edge.to, edge.toPort || ''].join('|');
    if (seen.has(key)) errors.push(`중복 연결: ${key}`);
    seen.add(key);
    for (const [item, port, direction] of [[from, edge.fromPort, 'out'], [to, edge.toPort, 'in']]) {
      if (!port) continue; // Legacy automatic side selection is still supported.
      const product = productPort(port);
      if (product) {
        if (!isStorage(item) || product.direction !== direction || product.index < 0 || product.index >= Number(item.parameters?.productTypes || 3)) errors.push(`잘못된 입출고 연결점: ${item.id}.${port}`);
      } else if (!['left', 'right', 'top', 'bottom'].includes(port)) errors.push(`알 수 없는 연결점: ${item.id}.${port}`);
    }
    if(!edge.asrsStationInternal){if(from.asrsStation&&(from.asrsStation.kind!=='out'||edge.fromPort!=='right'))errors.push(`내부 출고 컨베이어 외측 출력점으로 연결하세요: ${from.id}`);if(to.asrsStation&&(to.asrsStation.kind!=='in'||edge.toPort!=='left'))errors.push(`내부 입고 컨베이어 외측 입력점으로 연결하세요: ${to.id}`);}
    if (from.type === 'sink' || from.type === 'dock' && from.parameters?.dockRole === 'outbound') warnings.push(`배출 설비에 후속 연결 있음: ${from.id}`);
  }
  for (const item of nodes.values()) {
    const p = item.parameters || {};
    for(const key of controlParameterKeys)if(p[key]!=null&&(!Number.isFinite(Number(p[key]))||Number(p[key])<0||key==='communicationFault'&&![0,1].includes(Number(p[key]))))errors.push('PLC/센서 설정 오류: '+item.id+'.'+key);
    if(controlParameterKeys.some(key=>key!=='communicationFault'&&Number(p[key])>0&&Number(p[key])<.02))warnings.push('센서·PLC 시간은 20ms 고정 계산 간격으로 양자화됩니다: '+item.id);
    if(!isFlowSource(item)&&!item.asrsStation&&!isStorage(item)&&item.type!=='processLine'&&!(layout.cadSchematic?.edges||[]).some(edge=>edge.to===item.id)&&(layout.cadSchematic?.edges||[]).some(edge=>edge.from===item.id))warnings.push(`투입원 미지정: ${item.id} · 연결 해제만으로 물류를 생성하지 않습니다. 입고 DOCK 또는 투입구를 연결하세요.`);
    if(p.departureTime!=null&&(!Number.isFinite(Number(p.departureTime))||Number(p.departureTime)<0))errors.push(`트럭 교대시간은 0 이상이어야 합니다: ${item.id}.departureTime`);
    if(p.truckCapacity!=null&&(!Number.isInteger(Number(p.truckCapacity))||Number(p.truckCapacity)<1))errors.push(`트럭 적재 수량은 양의 정수여야 합니다: ${item.id}.truckCapacity`);
    if(item.type==='conveyor'&&Number(p.diverterEnabled)===1){
      if(p.diverterMotionMode!=null&&!['stop','moving'].includes(p.diverterMotionMode))errors.push(`디버터 동작 방식 오류: ${item.id}`);
      const directions=p.diverterDirections||[],vertical=['up','down'],horizontal=['left','right'];
      if(!Array.isArray(directions)||directions.some(d=>!vertical.includes(d)&&!horizontal.includes(d))||directions.some(d=>vertical.includes(d))&&directions.some(d=>horizontal.includes(d)))errors.push(`디버터 방향은 상·하 또는 좌·우 한 축만 선택해야 합니다: ${item.id}`);
      if(p.diverterPorts!=null&&(!Array.isArray(p.diverterPorts)||p.diverterPorts.some(port=>!['left','right','top','bottom'].includes(port))))errors.push(`디버터 연결점 설정 오류: ${item.id}`);
      if(p.diverterRoutingMode!=null&&!['rules','ratio','available','straight'].includes(p.diverterRoutingMode))errors.push(`디버터 분배 모드 오류: ${item.id}`);
      if(p.diverterRules!=null&&(!Array.isArray(p.diverterRules)||p.diverterRules.some(rule=>!rule||!['cargo','destination'].includes(rule.field)||typeof rule.value!=='string'||typeof rule.route!=='string')))errors.push(`디버터 분배 조건 오류: ${item.id}`);
      if(p.diverterAlternatives!=null&&(!Array.isArray(p.diverterAlternatives)||p.diverterAlternatives.some(key=>typeof key!=='string')))errors.push(`디버터 대체 경로 설정 오류: ${item.id}`);
      if(p.diverterWeights!=null&&(typeof p.diverterWeights!=='object'||Object.values(p.diverterWeights).some(value=>!Number.isInteger(value)||value<0||value>100)))errors.push(`디버터 비중은 0~100 정수여야 합니다: ${item.id}`);
      for(const key of ['diverterSpeed','diverterAcceleration','diverterDeceleration','diverterStroke'])if(p[key]!=null&&(!Number.isFinite(Number(p[key]))||Number(p[key])<=0))errors.push(`디버터 파라미터는 양수여야 합니다: ${item.id}.${key}`);
    }
    for (const key of ['length', 'speed', 'travelSpeed', 'receiveSpeed', 'transferSpeed', 'liftSpeed', 'acceleration', 'deceleration', 'safetyGap']) {
      if (p[key] != null && (!Number.isFinite(Number(p[key])) || Number(p[key]) < 0 || key !== 'safetyGap' && Number(p[key]) === 0)) errors.push(`유효하지 않은 파라미터: ${item.id}.${key} (속도·길이·가감속은 양수, 안전간격은 0 이상)`);
    }
    for(const [index,counts] of Object.entries(p.stationLineCounts||{}))for(const kind of ['in','out'])if(counts?.[kind]!=null&&(!Number.isInteger(Number(counts[kind]))||Number(counts[kind])<1))errors.push(`양의 정수가 필요한 내부 컨베이어 수량: ${item.id}.${index}.${kind}`);
    for(const key of ['stationConveyorSpeed','stationSafetyGap'])if(p[key]!=null&&(!Number.isFinite(Number(p[key]))||Number(p[key])<=0))errors.push(`양수가 필요한 내부 컨베이어 파라미터: ${item.id}.${key}`);
    for (const key of ['rows', 'columns', 'levels', 'productTypes', 'stackerCount', 'capacity', 'retrievalCarryCount', 'infeedBufferCount', 'outfeedBufferCount']) if(p[key] != null && (!Number.isInteger(Number(p[key])) || Number(p[key]) < 1)) errors.push(`양의 정수가 필요한 파라미터: ${item.id}.${key}`);
    if(isStorage(item)){
      const count=stackerResourceCount(item),lines=Number(p.productTypes)||3;
      if(p.stackerLineChangeTime!=null&&(!Number.isFinite(Number(p.stackerLineChangeTime))||Number(p.stackerLineChangeTime)<0))errors.push('라인 간 전환시간 오류: '+item.id);
      for(const [line,id] of Object.entries(p.stackerResourceAssignments||{}))if(!Number.isInteger(Number(line))||Number(line)<0||Number(line)>=lines||!Number.isInteger(Number(id))||Number(id)<1||Number(id)>count)errors.push('스태커 라인 배정 오류: '+item.id+'.'+line);
      if(count>lines)warnings.push('라인보다 많은 스태커는 미배정 예비 자원입니다: '+item.id);
    }
    if (!['sink', 'processLine'].includes(item.type) && !(item.type === 'dock' && p.dockRole === 'outbound') && !(layout.cadSchematic?.edges || []).some(edge => edge.from === item.id)) warnings.push(`후속 연결 없음: ${item.id} (출구에서 대기)`);
  }
  return { valid: !errors.length, errors, warnings };
}

export function createWarehouseState(storage, layout) {
  const p = storage?.parameters || {}, rows = Math.max(1, Math.round(Number(p.rows) || 2)), columns = Math.max(1, Math.round(Number(p.columns) || 8)), levels = Math.max(1, Math.round(Number(p.levels) || 4)), productTypes = Math.max(1, Math.round(Number(p.productTypes) || 3));
  const branches = layout.cadSchematic?.inboundBranches || [], used = new Set();
  const names = Array.from({ length: productTypes }, (_, index) => {
    const base = p.zoneNames?.[index] || branches[index]?.name || `품목 ${index + 1}`;
    let name=base,suffix=index+1;while(used.has(name))name=`${base} (${suffix++})`;
    used.add(name); return name;
  });
  const cellCount = rows * columns * levels;
  const zones = Object.fromEntries(names.map((name, index) => [name, { id: `${storage?.id || 'warehouse'}:zone:${index + 1}`, index, name, inventory: 0, capacity: cellCount, putaways: 0, retrievals: 0, releaseRemaining: 0, occupiedSlots: Array(cellCount).fill(false) }]));
  const stackers = Object.fromEntries(names.map((name, index) => [name, { id: `${storage?.id || 'warehouse'}:stacker:${index + 1}`, index, cargoType: name, mode: 'inbound', targetMode: null, availableAt: 0 }]));
  const resources=createStackerResources(storage,names);for(const resource of Object.values(resources))for(const name of resource.lines)stackers[name].resourceId=resource.id;
  return { equipmentId: storage?.id, inventory: 0, capacity: cellCount * productTypes, cellCount, levels, rows, columns, productTypes, configuredStackerCount:p.stackerCount??null,stackerConfigurationMode:Object.values(resources).some(r=>r.lines.length>1)?'shared':'per-line',stackerCount:stackerResourceCount(storage),resources, stackers, zones, lineStates: { ...stackers }, putaways: 0, retrievals: 0, busyTime: 0 };
}
