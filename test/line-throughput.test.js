import test from 'node:test';
import assert from 'node:assert/strict';
import {lineThroughput} from '../src/line-throughput.js';
import {appendHistory} from '../src/history-memory.js';
const layout={cadSchematic:{inboundBranches:[{name:'트림 라인'},{name:'도어 라인'}],lanes:[{name:'트림 출고 라인'}]}};
test('입출고 이름을 같은 행에 합산하고 별도 출고 행을 만들지 않는다',()=>{
 const rows=lineThroughput(layout,[],{events:[{type:'asrs-stored',zone:'트림 라인'},{type:'asrs-handoff-complete',outboundLine:'트림 출고 라인'}]},100);
 assert.equal(rows.length,2);assert.equal(rows[0].asrsInbound,1);assert.equal(rows[0].asrsOutbound,1);assert.equal(rows[0].asrsOutboundUph,36);
});
test('실제 보관 라인이 하류 이름보다 우선하며 로그 정리 후에도 유지된다',()=>{
 const state={events:[]};for(let i=0;i<6000;i++)appendHistory(state,'events',{type:'asrs-handoff-complete',throughputLine:'도어 라인',outboundLine:'공용 출고'});
 const rows=lineThroughput(layout,[],state,100);assert.equal(rows.length,2);assert.equal(rows.find(x=>x.name==='도어 라인').asrsOutbound,6000);
});
