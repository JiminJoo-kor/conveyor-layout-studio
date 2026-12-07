export function lineThroughput(layout,warehouses,state,elapsed){
 const base=[...(layout.cadSchematic?.inboundBranches||[]).map(x=>x.name),...warehouses.flatMap(x=>Object.keys(x.zones||{}))].filter(Boolean);
 const normalize=name=>String(name||'').replace(/입고|출고|inbound|outbound/gi,'').replace(/\s+/g,'').toLowerCase();
 const canonical=name=>{if(base.includes(name))return name;const matches=[...new Set(base)].filter(x=>normalize(x)===normalize(name));return matches.length===1?matches[0]:name;};
 const rows=new Map();
 const row=name=>{name=canonical(name);if(!name)return null;if(!rows.has(name))rows.set(name,{name,generated:0,asrsInbound:0,asrsOutbound:0});return rows.get(name);};
 base.forEach(row);
 const add=(type,name,count)=>{const field={'source-injected':'generated','asrs-stored':'asrsInbound','asrs-handoff-complete':'asrsOutbound'}[type];if(field){const target=row(name);if(target)target[field]+=count;}};
 for(const [key,count] of Object.entries(state.historySummary?.eventCounts||{})){const [type,name,field]=JSON.parse(key);if(field==='flowKey'||field==='zone'||field==='outboundLine')add(type,name,count);}
 for(const event of state.events||[])add(event.type,event.type==='source-injected'?event.flowKey:event.type==='asrs-stored'?event.zone:event.throughputLine||event.outboundLine,1);
 return [...rows.values()].map(r=>({...r,generatedUph:r.generated/elapsed*3600,asrsInboundUph:r.asrsInbound/elapsed*3600,asrsOutboundUph:r.asrsOutbound/elapsed*3600}));
}
