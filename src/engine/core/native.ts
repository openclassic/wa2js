// Normal gameplay path, 418F15..4190C7. Present-only iterations never
// advance the VM. A late iteration can suppress subsequent presents.
export function schedule(now:number, deadline:number, debt=0, rate=60) {
  if (now<deadline) return {update:false,present:true,deadline,debt};
  if (debt>0) return {update:true,present:false,deadline,debt:debt-1};
  const late=Math.min(100,now-deadline);
  return {update:true,present:true,deadline:now+Math.trunc(1000/rate),
    debt:Math.trunc(late/(1000/rate))};
}

// The outer loop requests Sleep(2) after presentation. Model a 10 ms
// total iteration (Wine CC measured about 100 presents/sec). Keep the
// sample grid independent of browser refresh and of absolute song time.
export const pollMs=10;
export const updateMs=Math.ceil(schedule(0,0).deadline/pollMs)*pollMs;
// With paced audio and software presentation, two 1500-update spans
// took 33.95 and 33.05 s. Use the nearest whole ms per poll for live
// presentation. Virtual playback retains its deterministic 10 ms grid.
export const presentationPollMs=11;
export class VmClock {
  private remainder=0;
  private now=0;
  private next=schedule(0,0);
  advance(ms:number,interval=pollMs) {
    this.remainder+=ms;
    let updates=0;
    while(this.remainder>=interval){
      this.remainder-=interval;
      this.now+=interval;
      this.next=schedule(this.now,this.next.deadline,this.next.debt);
      if(this.next.update) updates++;
    }
    return updates;
  }
}

export function readLscrWord(view:DataView, pc:number) {
  return {value:view.getUint32(pc,true),pc:pc+4};
}
