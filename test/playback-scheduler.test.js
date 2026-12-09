import test from 'node:test';
import assert from 'node:assert/strict';
import {PlaybackScheduler} from '../src/playback-scheduler.js';

test('default scheduler runs timer and message callbacks',async()=>{
 const scheduler=new PlaybackScheduler();
 try{await new Promise(resolve=>scheduler.request(resolve));await new Promise(resolve=>scheduler.request(resolve,true));}
 finally{scheduler.dispose();}
});

test('catch-up yields via messages; idle playback uses a timer',()=>{
 const messages=[],timers=new Map(),calls=[];
 const channel={port1:{close(){}},port2:{postMessage:id=>messages.push(id),close(){}}};
 const scheduler=new PlaybackScheduler({channelFactory:()=>channel,timer:callback=>{const id=timers.size+1;timers.set(id,callback);return id;},cancelTimer:id=>timers.delete(id)});
 scheduler.request(()=>calls.push('idle'));
 scheduler.request(()=>calls.push('catch-up'),true);
 assert.equal(timers.size,1);assert.equal(messages.length,1);assert.deepEqual(calls,[]);
 channel.port1.onmessage({data:messages.shift()});assert.deepEqual(calls,['catch-up']);
 [...timers.values()][0]();assert.deepEqual(calls,['catch-up','idle']);scheduler.dispose();
});

test('pause and restart cannot run a queued stale callback',()=>{
 const messages=[],calls=[],channel={port1:{close(){}},port2:{postMessage:id=>messages.push(id),close(){}}};
 const scheduler=new PlaybackScheduler({channelFactory:()=>channel});
 const old=scheduler.request(()=>calls.push('old'),true);scheduler.cancel(old);
 scheduler.request(()=>calls.push('new'),true);
 for(const data of messages)channel.port1.onmessage({data});
 assert.deepEqual(calls,['new']);assert.equal(scheduler.pending.size,0);scheduler.dispose();
});
