// Infeed is an explicit role, not a side effect of a disconnected input edge.
export const isFlowSource=item=>!item?.asrsStation&&(item?.type==='source'||item?.type==='dock'&&item.parameters?.dockRole==='inbound');

// Independent, repeatable streams; equipment order and anagrams do not share a seed.
export function equipmentReliabilitySeed(id,runSeed=1){
 let hash=2166136261;
 for(const char of JSON.stringify([String(runSeed),String(id)])){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}
 return hash>>>0||1;
}

export function advanceDockExchange(truck,dt,available=true){
 if(truck?.phase!=='exchanging'||!available)return false;
 truck.exchangeRemaining=Math.max(0,truck.exchangeRemaining-dt);
 if(truck.exchangeRemaining>1e-9)return false;
 truck.exchangeRemaining=0;truck.phase='ready';return true;
}
