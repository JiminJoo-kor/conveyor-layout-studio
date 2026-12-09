// A queued message yields to the browser without the nested timer's 4 ms floor.
// Use it only when there is simulation work left; idle turns still use timers.
export class PlaybackScheduler {
 constructor({channelFactory=()=>new MessageChannel(),timer=(callback,delay)=>setTimeout(callback,delay),cancelTimer=id=>clearTimeout(id)}={}){
  this.channelFactory=channelFactory;this.timer=timer;this.cancelTimer=cancelTimer;
  this.sequence=0;this.pending=new Map();this.channel=null;
 }
 request(callback,catchingUp=false){
  const id=++this.sequence,entry={callback,timer:null};this.pending.set(id,entry);
  if(catchingUp){
   if(!this.channel){this.channel=this.channelFactory();this.channel.port1.onmessage=event=>this.run(event.data);}
   this.channel.port2.postMessage(id);
  }else entry.timer=this.timer(()=>this.run(id),0);
  return id;
 }
 run(id){const entry=this.pending.get(id);if(!entry)return;this.pending.delete(id);entry.callback();}
 cancel(id){const entry=this.pending.get(id);if(!entry)return;if(entry.timer!==null)this.cancelTimer(entry.timer);this.pending.delete(id);}
 dispose(){for(const id of this.pending.keys())this.cancel(id);this.channel?.port1.close();this.channel?.port2.close();this.channel=null;}
}
