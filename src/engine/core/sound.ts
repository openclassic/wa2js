import { updateMs } from "./native.ts";
import type { BnrRec } from "./types.ts";
import { musicUrls, soundUrl, voiceUrl, type Manifest } from "./media.ts";

export type MusicPosition = { part: 0 | 1; seconds: number };
type Cue = { chr?:number; savedVolume?:number; url:string; tail?:string; loop:boolean; vol:number; position?:MusicPosition };
export type SoundState = Partial<Record<string,Cue>>;

export function validSoundState(value:unknown): value is SoundState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key,c]) => {
    if (!c || typeof c !== "object" || typeof c.loop!=="boolean" ||
        typeof c.url!=="string" || !Number.isFinite(c.vol) || c.vol<0 || c.vol>scriptGain(256)) return false;
    const music = /^assets\/audio\/bgm\/(ic|root)\/bgm\d{5}\.ogg$/;
    const p=c.position;
    if ([c.chr,c.savedVolume].some(n=>n!==undefined && (!Number.isInteger(n)||n<0||n>256))) return false;
    if (p!==undefined && (!p || typeof p!=="object" ||
      Object.keys(p).some(k=>k!=="part" && k!=="seconds") ||
      !(p.part===0 || (key==="bgm" && p.part===1 && !!c.tail)) || !Number.isFinite(p.seconds) ||
      p.seconds<0 || p.seconds>86400)) return false;
    if (key==="bgm") return music.test(c.url) && (c.tail===undefined || (typeof c.tail==="string" && music.test(c.tail)));
    if (c.tail!==undefined || (key==="voice0" && !c.loop && p!==undefined)) return false;
    if (/^voice[0-2]$/.test(key)) return /^assets\/audio\/voice\/(ic|root)\/v\d{5}\.ogg$/.test(c.url);
    if (/^se[0-6]$/.test(key)) return /^assets\/audio\/se\/(ic|root)\/se\d{5}\.ogg$/.test(c.url);
    return false;
  });
}

export type SoundPart={url:string;ch:number;loop:boolean;vol:number;fadeMs:number;offset?:MusicPosition;concert?:boolean};
export interface Playback {
  channelActive?(key:string):boolean;
  playTogether(parts:SoundPart[]):void;
  playBgm(url:string,ms:number,tail:string|undefined,loop:boolean,vol:number):void;
  playVoice(url:string,ch:number,loop:boolean,vol:number):void;
  playSe(url:string,ch:number|undefined,loop:boolean,vol:number,ms:number):void;
  prepareSe(url:string,ch:number):void;
  stop(key:string,ms?:number):void;
  level(key:string,vol:number,ms:number):void;
}

// The two live performances are non-looping SEP tracks 9779/9780. Saves
// retain the archive name, even when both editions share one physical file.
export const concert=(url:string)=>/^assets\/audio\/se\/(ic\/se0082[67]|root\/se0112[89])\.ogg$/.test(url);

// The two fstp dword instructions at 45FC51 and 45FC5E round to float.
export function directSoundDb(input:number,mixer=10) {
  if(input<=0 || mixer<=0) return -10000;
  return Math.trunc(Math.fround(Math.log10(Math.fround(input*mixer/255/10)))*2000) || 0;
}
export function basicAudioDb(input:number) {
  return input<=0 ? -10000 : Math.trunc(2000*Math.log10(input/256)) || 0;
}
export function scriptGain(raw:unknown,mixer=10):number {
  const db=directSoundDb(Math.min(256,Number(raw??255)),mixer);
  return db===-10000 ? 0 : 10**(db/2000);
}
export function adjacentVolume(handle:number,chr:number,nextChr:number,volume:number,saved:number) {
  if(handle===-1) return {saved,target:undefined};
  if(chr===nextChr) return {saved:saved||volume,target:1};
  return {saved:0,target:saved||undefined};
}
// The PC scales the raw script value by master and channel settings
// before calling DirectSound with mixer 10. The recorded opening uses
// 147 for raw 255 and 148 for raw 256 on voice, and 23 for SE 40.
export function channelGain(raw:number,bus:"voice"|"bgm"|"se") {
  const level=bus==="bgm"?134:195;
  return scriptGain(Math.min(255,Math.trunc(raw*195*level/65536)));
}
export function rawVolume(gain:number) {
  return Math.round(gain*255);
}
export function fadeVolume(from:number,to:number,i:number,count:number) {
  return Math.trunc(((count-i)*from+i*to)/count);
}

export function playEvents(m:Manifest,scope:string,state:SoundState,events:BnrRec[],skip:boolean,audio?:Playback) {
  const together:SoundPart[]=[];
  const flush=()=>{
    if (!together.length) return;
    const parts=together.splice(0);
    audio?.playTogether(parts);
  };
  for (const r of events) {
    // 1008_030 starts the crowd in the same tick as the music. 1008
    // separates the two by Wait(60), so the crowd remains a later cue.
    const crowd=together[0]?.concert && r.ev==="seCh" && r.mode===0 && r.ch===0 && r.id===3020;
    if (!crowd && (r.ev!=="seCh" || r.mode!==2)) flush();
    const ms = skip ? 0 : Math.max(0,Number(r.fade ?? 0))*updateMs;
    const vol = scriptGain(r.vol);
    const ch = Number(r.ch ?? 0);
    const loop = !!r.loop;
    switch(r.ev) {
      case "bgm": {
        const [url,tail] = musicUrls(m,scope,Number(r.track));
        if (!url) break;
        state.bgm = {url,tail,loop,vol};
        void audio?.playBgm(url,ms,tail,loop,vol);
        break;
      }
      case "bgmStop":
        delete state.bgm;
        audio?.stop("bgm",ms);
        break;
      case "se":
      case "seCh": {
        const url=soundUrl(m,scope,Number(r.id));
        if (!url) break;
        const channel = r.ev==="seCh" ? ch : undefined;
        if (channel!==undefined && r.mode===1) {
          if (!skip || loop) audio?.prepareSe(url,ch);
          break;
        }
        if (channel!==undefined) {
          // Single-shot SE channels also carry entire concert performances.
          // captureSound drops finished clips at each checkpoint.
          if (loop || !skip) state["se"+ch] = {url,loop,vol};
          else delete state["se"+ch];
        }
        if (!skip && channel===2 && !loop && concert(url))
          together.push({url,ch,loop,vol,fadeMs:ms,concert:true});
        else if ((!skip || loop) && (r.mode===2 || crowd)) together.push({url,ch,loop,vol,fadeMs:ms});
        else if (!skip || loop) void audio?.playSe(url,channel,loop,vol,ms);
        else if (channel!==undefined) audio?.stop("se"+ch);
        break;
      }
      case "voice": {
        const url=voiceUrl(r.clip);
        if (!url) break;
        if (!ch || loop || !skip) state["voice"+ch]={url,loop,vol,...(r.chr===undefined?{}:{chr:Number(r.chr)})};
        else delete state["voice"+ch];
        if (!skip || loop) {
          audio?.playVoice(url,ch,loop,vol);
          const key="voice"+(ch+1), next=state[key];
          if(next?.chr!==undefined && r.chr!==undefined && audio?.channelActive?.(key)!==false) {
            const {saved,target}=adjacentVolume(0,Number(r.chr),next.chr,rawVolume(next.vol),next.savedVolume??0);
            if(target!==undefined) {
              next.savedVolume=saved;
              next.vol=scriptGain(target);
              audio?.level(key,next.vol,0);
            }
          }
        }
        else audio?.stop("voice"+ch);
        break;
      }
      case "seChEnd":
      case "voiceStop": {
        const key=(r.ev==="seChEnd"?"se":"voice")+ch;
        delete state[key];
        audio?.stop(key,ms);
        break;
      }
      case "bgmVol":
      case "voiceVol":
      case "seVol": {
        const key=r.ev==="bgmVol"?"bgm":(r.ev==="voiceVol"?"voice":"se")+ch;
        const current=state[key];
        if (current) state[key]={...current,vol};
        audio?.level(key,vol,ms);
        break;
      }
    }
  }
  flush();
}
