import type { SessionPorts, Transition } from "../ports/runtime.ts";
import { VmClock, presentationPollMs } from "./native.ts";
import { clone } from "./clone.ts";
import { endCard } from "./endings.ts";
import type { GameAction, HoldSource, Panel } from "./actions.ts";
import { cameraSnapshot } from "./camera.ts";
import { correctedStems, restoreCast, restoredPlate } from "./cast.ts";
import { newRoute, upcomingScene, type Route } from "./flow.ts";
import { interludePlan } from "./interludeScript.ts";
import { assetScope, movieUrl, scriptLocale, type ScriptLocale } from "./media.ts";
import { layerTimes } from "./overlays.ts";
import { packHistory, unpackHistory } from "./rewind.ts";
import { choiceLabel, Runner, type Choice, type Step } from "./runner.ts";
import { cursorAt, resumeIndex, resumeSpeaker, validateReturnStack, type HistoryLine, type SaveBlob } from "./save.ts";
import { concert, playEvents, validSoundState, type SoundState } from "./sound.ts";
import { cleanText, finishPassage, paragraphAt, passage, RevealClock, type TextRun } from "./text.ts";

export interface ReaderLine {
  skipped:boolean; read:boolean; text:string; speaker:string|null; textLen:number; runs:TextRun[];
  start:number; excerpt:string; novel:boolean; scene:string; paragraph:number; paragraphs:number;
  readOffset?:number; inlineWait?:boolean;
}
export type ReaderRow = { choice:Choice; prefix:string; seen:boolean };
type WaitStep = Extract<Step,{kind:"wait"}>;
export interface SceneWait {
  step:WaitStep; pause:boolean; chapterPause:boolean; elapsed:number; deadline:number;
  cue?:{at:number; id:number};
  cardTick?: number;
  stopAt?: number;
  logo?: {start:number; end:number; timer:number; fadeTick?:number};
  pendingSe?:number[];
  pendingVoice?:number[];
  queuedVoice?:number;
  concert?:boolean;
  pendingMs?:number;
}
const MAX_EFFECT_WAIT_MS=4500;
export interface SessionSettings {
  locale?:ScriptLocale;
  textSpeed:number; timedDialogue:boolean; skipUnread:boolean; autoDelay:number;
}
export const defaultSessionSettings:SessionSettings={
  textSpeed:24,timedDialogue:true,skipUnread:false,autoDelay:1400,
};

/** A rendered frame has bounded visible time but an absolute music clock. */
interface Frame {
  startupPending?:boolean; paused:boolean; readingBlocked:boolean; ensemblePending:boolean; concertPending:boolean;
  animateLayers:boolean; platePending?:boolean;
}

export class GameSession {
  private readonly io:SessionPorts;
  settings:SessionSettings;
  reduced=false;
  runner:Runner|null=null;
  loading=false;
  private ticket=0;
  private time=0;
  stageTime=0;
  sound:SoundState={};
  line:ReaderLine|null=null;
  held?:{novel:boolean;frames?:number;height:number};
  choices:Choice[]=[];
  rows:ReaderRow[]=[];
  selected=0;
  liveText="";
  panel:Panel|null=null;
  hidden=false;
  auto=false;
  private skipMode:"locked"|HoldSource|undefined;
  get skip() { return this.skipMode!==undefined; }
  get heldSkip() { return this.skipMode==="locked" ? undefined : this.skipMode; }
  private autoMs=0;
  private skipMs=0;
  private clock:RevealClock|null=null;
  reveal=0;
  shownMs=0;
  private lastVoiceMs=0;
  timedPaused=false;
  wait:SceneWait|null=null;
  calendar:Runner["pendingCal"]=null;
  private calendarMs=0;
  movie:string[]|null=null;
  movieIndex=0;
  endCard:string|null=null;
  private exitMs=0;
  log:HistoryLine[]=[];
  readonly points=new WeakMap<HistoryLine,SaveBlob>();
  currentStop:SaveBlob|null=null;
  private pendingChoice=false;
  private replayChoice?:Route["trail"];
  private resumeOffset?:number;
  private preserveAuto=true;
  private autoFailed=false;
  private readonly read=new Set<string>();

  constructor(io:SessionPorts,settings:SessionSettings={...defaultSessionSettings}) {
    this.io=io;
    this.settings=settings;
  }

  /** Detached snapshot for tests and non-live consumers. The stage adapter
   * uses the live runner instead of copying script data on every frame. */
  getSnapshot() {
    const r=this.runner;
    return clone({
      scene:r?.scene,idx:r?.idx,route:r?.route,loading:this.loading,line:this.line,reveal:this.line ? this.reveal : 0,
      choices:this.choices,rows:this.rows,selected:this.selected,panel:this.panel,hidden:this.hidden,
      auto:this.auto,skip:this.skip,history:this.log,wait:this.wait,calendar:this.calendar,
      movie:this.movie,movieIndex:this.movie ? this.movieIndex : 0,endCard:this.endCard,sound:this.sound,
      stage:r && {bg:r.bg,bgStems:r.bgStems,sprites:r.sprites,spriteStyle:r.spriteStyle,positions:r.positions,
        camera:cameraSnapshot(r.camera,r.cameraMs),weather:r.weather,layers:r.layers,layerMs:r.layerMs,
        exposure:r.exposure,filter:r.filter,chroma:r.chroma,tod:r.tod,clockMs:r.clockMs},
      save:this.currentStop,
    });
  }

  start(id:string,blob?:SaveBlob|null,selection?:Route["trail"]) {
    this.finishChoice();
    this.panel=null;
    this.replayChoice=selection;
    this.pendingChoice=!!selection;
    this.currentStop=selection ? (blob??null) : null;
    return this.enter(id,blob);
  }

  cancel() { this.stopModes(); this.ticket++; this.loading=true; this.wait=null; this.exitMs=0; }

  private banks?:Partial<Record<ScriptLocale,string[]>>;
  private translations=new WeakMap<HistoryLine,Partial<Record<ScriptLocale,Pick<HistoryLine,"speaker"|"text">>>>();
  get locale(){return scriptLocale(this.io.manifest,this.settings.locale);}
  private remember(entry:HistoryLine,r:Runner,choiceToken?:number){
    if(!this.banks)return;
    const op=r.events[r.idx];
    const variants:Partial<Record<ScriptLocale,Pick<HistoryLine,"speaker"|"text">>>={};
    for(const lang of ["zh","ja"] as const){
      const tokens=this.banks[lang];
      if(!tokens)continue;
      if(choiceToken!==undefined)variants[lang]={speaker:null,text:"▶ "+choiceLabel(tokens[choiceToken]).text};
      else if(op?.t==="line"){
        const source=tokens[op.token];
        const {current}=paragraphAt(source,r.pages?.[r.idx]?.novel,r.paragraph);
        variants[lang]={speaker:cleanText(tokens[r.speaker])||null,text:cleanText(current)};
      }
    }
    this.translations.set(entry,variants);
  }
  setLocale(wanted:ScriptLocale){
    const lang=scriptLocale(this.io.manifest,wanted);
    this.settings={...this.settings,locale:lang};
    const r=this.runner,tokens=this.banks?.[lang];
    if(!r||!tokens||r.tokens===tokens)return;
    r.tokens=tokens;
    const op=r.events[r.idx];
    if(this.line && op?.t==="line"){
      const {text,runs,start,excerpt,inlineWait}=passage(r);
      const speaker=cleanText(tokens[r.speaker])||null;
      this.line={...this.line,text,runs,start,excerpt,inlineWait,speaker,textLen:text.length,readOffset:undefined,
        paragraph:r.paragraph,paragraphs:r.paragraphs};
      this.reveal=text.length;
      this.clock=null;
      this.liveText=speaker?speaker+"："+excerpt:excerpt;
    }
    if(this.choices.length && op?.t==="choice"){
      this.rows=this.rows.map((row,i)=>{
        const {prefix,text}=choiceLabel(tokens[op.options[i].token]);
        return {...row,prefix,choice:{...row.choice,text}};
      });
      this.choices=this.choices.map(c=>this.rows[c.value-1].choice);
      this.liveText="分支："+this.choices.map(c=>c.text).join(" · ");
    }
    for(const entry of this.log){
      const variant=this.translations.get(entry)?.[lang];
      if(variant)Object.assign(entry,variant);
    }
    this.io.changed?.();
  }

  private async enter(id:string,blob?:SaveBlob|null,transition?:Transition,quick=false) {
    const ticket=++this.ticket;
    this.loading=true;
    this.wait=null;
    this.exitMs=0;
    let checking=false;
    try {
      const source=this.io.loadScene(id,blob,transition);
      // In-memory libraries can run through a goto synchronously.
      const data=source instanceof Promise ? await source : source;
      if (ticket!==this.ticket) return;
      const {txt,program}=data;
      const r=new Runner();
      const route=clone(transition?.route ?? blob?.route ?? newRoute());
      const flags=this.io.flags?.()??[];
      if (!transition && id.startsWith("3") && !route.flags.includes(21) && !flags.includes(21)) route.preview=true;
      // Replay a pending choice under exactly the original conditions.
      if (!this.pendingChoice) route.flags=[...new Set([...route.flags,...flags])];
      if (!transition && route.preview && !this.io.singleScene) this.io.toast?.("终章预览 · 本次通关标记仅保存在此路线中");
      checking=!!blob?.route;
      r.load(id,txt,program,route,blob?.route ? resumeIndex(blob,program) : transition?.idx,transition?.label);
      const sites=this.io.returnSites;
      if (blob?.route && sites && (route.stack.length || sites[id])) {
        await validateReturnStack(blob,route,program,r.idx,async callee=>sites[callee]??[]);
        if (ticket!==this.ticket) return;
      }
      checking=false;
      if (transition) r.chroma=transition.chroma;
      this.resumeOffset=blob?.route && blob.scope==="root" && r.idx===blob.idx ? blob.readOffset : undefined;
      if (!transition) {
        const {history:lines}=blob??{};
        this.log=unpackHistory(lines,this.points);
        this.preserveAuto=true;
        this.stopModes();
        this.calendar=null;
        this.sound=validSoundState(blob?.sound) ? clone(blob.sound) : {};
        this.io.restoreSound?.(this.sound);
      }
      if (blob?.route) {
        r.restoreStop(blob.clockMs,blob.layerTimes,blob.exposure);
        r.paragraph=blob.paragraph??0;
        restoreCast(r,program,r.idx,blob);
        r.camera=clone(blob.camera??{x:0,y:-(blob.offsetY??0),zoom:blob.zoom??1});
        r.weather=blob.weather ? {...blob.weather} : null;
        r.speaker=resumeSpeaker(blob,program,r.idx);
        r.bg=blob.bg;
        r.bgStems=correctedStems(id,blob.tod,restoredPlate(program,r.idx,r.route.pick,blob.bgStems));
        r.filter=blob.filter;
        r.chroma=blob.chroma??(blob.filter?.toLowerCase()==="sepia" ? 0 : 256);
        r.tod=blob.tod??null;
      } else if (blob) this.io.toast?.("旧存档缺少分支记录，已从本场景开头载入");
      this.banks=data.banks?Object.fromEntries(Object.entries(data.banks).map(([lang,body])=>[lang,body.split(",")])):undefined;
      r.tokens=this.banks?.[this.locale]??r.tokens;
      if(this.banks)for(const entry of this.log){
        const p=this.points.get(entry);
        if(p?.scene!==id||this.translations.has(entry)||program.ops[p.idx]?.t!=="line")continue;
        const prior=new Runner();
        prior.events=program.ops;prior.idx=p.idx;prior.pages=program.pages;
        prior.paragraph=p.paragraph??0;prior.speaker=p.speaker??0;
        this.remember(entry,prior);
        Object.assign(entry,this.translations.get(entry)?.[this.locale]);
      }
      this.runner=r;
      this.endCard=null;
      this.movie=null;
      this.line=null;
      this.held=undefined;
      this.choices=[];
      this.rows=[];
      this.selected=0;
      this.hidden=false;
      this.io.sceneReady?.(data,r,blob);
      this.loading=false;
      this.run();
      if (quick && !this.autoFailed) this.io.toast?.("已快速读档，原进度可在「自动与备份」找回");
    } catch (error) {
      if (ticket!==this.ticket) return;
      this.loading=true;
      this.stopModes();
      if (!this.io.sceneFailed) throw error;
      this.io.sceneFailed(id,error,checking,()=>{
        if (ticket===this.ticket) void this.enter(id,blob,transition,quick);
      });
    }
  }

  private saveAt(r:Runner,label:string):SaveBlob {
    const op=r.events[r.idx];
    return {
      sound:this.io.captureSound?.(this.sound)??clone(this.sound),
      clockMs:r.clockMs,layerTimes:layerTimes(r.layers,r.layerMs),paragraph:r.paragraph||undefined,
      readOffset:this.line?.novel ? this.line.readOffset : undefined,exposure:r.exposure,
      version:1,cursor:cursorAt(op),scene:r.scene,scope:"root",idx:r.idx,positions:{...r.positions},
      weather:this.io.weather?.(r)??clone(r.weather),spriteStyle:clone(r.spriteStyle),
      camera:cameraSnapshot(r.camera,r.cameraMs),zoom:r.camera.zoom,offsetY:-r.camera.y,
      history:packHistory(this.log,this.points,op?.t==="line"),route:clone(r.route),
      speaker:r.speaker,tod:r.tod,chroma:r.chroma,sprites:{...r.sprites},bg:r.bg,bgStems:r.bgStems,filter:r.filter,
      label:label.slice(0,48),at:this.io.now?.()??new Date(this.time).toISOString(),
    };
  }

  captureSave() {
    const r=this.runner;
    if (!r || this.loading || this.wait || !cursorAt(r.events[r.idx])) return;
    const save=this.saveAt(r,this.line?.excerpt??(this.choices.length ? "分支" : "影片"));
    if (this.line?.novel) save.readOffset=this.io.reading?.()?.readOffset()??this.currentStop?.readOffset;
    return clone(save);
  }

  /** Backgrounding during a transition must keep the last resumable stop. */
  suspend() {
    this.skipMode=undefined;
    this.autoMs=0;
    this.io.changed?.();
    const saved=this.currentStop,r=this.runner;
    if (!saved || !r || saved.scene!==r.scene || saved.idx!==r.idx) return saved;
    return {...saved,clockMs:r.clockMs,layerTimes:layerTimes(r.layers,r.layerMs),
      sound:saved.sound && this.io.captureSound ? this.io.captureSound(saved.sound) : saved.sound,
      weather:this.io.weather?.(r)??saved.weather,camera:cameraSnapshot(r.camera,r.cameraMs),
      readOffset:this.line?.novel ? this.io.reading?.()?.readOffset()??saved.readOffset : undefined};
  }

  private finishChoice() {
    if (this.pendingChoice) this.io.clearChoice?.();
    this.replayChoice=undefined;
    this.pendingChoice=false;
  }

  private autosave(save:SaveBlob) {
    this.finishChoice();
    this.currentStop=save;
    const ok=this.io.autosave?.(save,this.preserveAuto)??true;
    if (ok) this.preserveAuto=false;
    if (!ok && !this.autoFailed) this.io.toast?.("自动存档失败，请检查浏览器存储空间或权限",true);
    this.autoFailed=!ok;
  }

  restoreSave(blob:SaveBlob,quick=false) {
    this.finishChoice();
    this.panel=null;
    this.io.closeMenu?.();
    this.hidden=false;
    this.io.changed?.();
    return this.enter(blob.scene,blob,undefined,quick);
  }

  private rewind(index:number) {
    const point=this.points.get(this.log[index]);
    if (!point) {
      this.io.toast?.(index<0 ? "已到本次阅读的开头" : "此处没有可恢复的进度");
      return;
    }
    void this.restoreSave({...point,history:this.log.slice(Math.max(0,index-199),index)});
  }

  private store(action:Extract<GameAction,{type:"save"|"quickSave"|"quickLoad"}>) {
    const point=this.captureSave();
    const toast=this.io.toast;
    if (!point) return toast?.("请等场景载入完成后再存档");
    if (action.type==="save") {
      return !!this.io.save?.(action.slot,point);
    } else if (action.type==="quickSave") {
      const ok=this.io.writeQuick?.(point);
      toast?.(ok ? "已快速存档" : "快速存档失败，请检查存储空间和权限",!ok);
    } else {
      const saved=this.io.readQuick?.();
      if (!saved) return toast?.("暂无可用的快速存档");
      if (!this.io.checkpoint?.(point)) return toast?.("无法备份当前进度，已取消快速读档",true);
      void this.restoreSave(saved,true);
    }
  }

  private updateOffset(offset:number) {
    const saved=this.currentStop;
    if (!saved || !this.line?.novel || saved.readOffset===offset || this.wait || offset>this.line.textLen) return;
    const next={...saved,readOffset:offset};
    this.currentStop=next;
    const entry=this.log[this.log.length-1];
    if (entry) this.points.set(entry,{...next,history:undefined});
    if (this.io.updateOffset?.(saved,next)===false) this.io.toast?.("阅读位置未保存，请检查存储空间",true);
  }

  private commitChoice(r:Runner,c:Choice) {
    const op=r.events[r.idx];
    r.choose(c.value);
    this.choices=[];
    this.rows=[];
    this.selected=0;
    const entry={speaker:null,text:`▶ ${c.text}`};
    if(op?.t==="choice")this.remember(entry,r,op.options[c.value-1].token);
    this.log.push(entry);
    if (this.currentStop?.cursor?.kind==="choice") this.points.set(entry,{...this.currentStop,history:undefined});
    if (this.log.length>300) this.log.shift();
  }

  private hasRead(r:Runner) {
    return this.io.hasRead?.(r)??this.read.has(`${r.scene}/${r.idx}/${r.paragraph}`);
  }

  private finishLine(r:Runner,timed=false) {
    if (this.io.markRead) this.io.markRead(r);
    else this.read.add(`${r.scene}/${r.idx}/${r.paragraph}`);
    finishPassage(r,timed);
    this.run();
  }

  private play(r:Runner,events=r.sounds) {
    const {manifest,playback}=this.io;
    playEvents(manifest,assetScope(manifest,r.scene),this.sound,events,this.skip,playback);
  }

  private upcomingWaitVoice(r:Runner) {
    if (this.skip) return false;
    for (let i=r.idx;i<Math.min(r.events.length,r.idx+8);i++) {
      const op=r.events[i];
      if (op.t!=="effect") return false;
      const ch=Number(op.rec.ch ?? 0);
      if (op.rec.ev==="waitVoice" && ch===0) return true;
      if ((op.rec.ev==="voice" || op.rec.ev==="voiceStop") && ch===0) return false;
    }
    return false;
  }

  /** Run until a visible stop, blocking cue, or scene transfer. */
  private run(finishChapterPause=false) {
    const r=this.runner;
    if (!r || this.loading) return;
    if (this.line && !this.sound.voice0?.loop && !this.upcomingWaitVoice(r)) {
      this.io.leaveVoice?.();
      delete this.sound.voice0;
    }
    for (let guard=0;guard<400;guard++) {
      const waitAudio=!this.skip && !finishChapterPause;
      const step=r.step(waitAudio && !this.reduced,this.skip,this.skip ? "protected" : waitAudio);
      const parsed=step.kind==="line" ? passage(r) : null;
      if (this.skip && !this.settings.skipUnread && (step.kind==="movie" || (parsed && !this.hasRead(r)))) {
        this.skipMode=undefined;
        this.io.toast?.(step.kind==="movie" ? "已停在影片前" : "已停在未读剧情");
      }
      if (!r.route.preview) this.io.unlock?.(r.route.flags);
      this.play(r);
      if (r.pendingCal) {
        this.calendar=this.reduced && !this.skip && r.pendingCal.mode ? r.pendingCal : null;
        this.calendarMs=2200;
        r.pendingCal=null;
      }
      if (step.kind!=="wait") {
        this.held=undefined;
        // Consecutive waits share a transfer, but even a skipped movie
        // consumes its handoff without necessarily reaching an autosave.
        this.io.cancelMovieHandoff?.();
      }
      switch (step.kind) {
        case "wait": this.beginWait(r,step); break;
        case "line": {
          const {text,start,novel,runs,excerpt,beats,inlineWait}=parsed!;
          this.shownMs=this.lastVoiceMs=0;
          this.timedPaused=false;
          const readOffset=novel && this.resumeOffset!==undefined && this.resumeOffset<=text.length ? this.resumeOffset : undefined;
          this.resumeOffset=undefined;
          const immediate=this.reduced || readOffset!==undefined;
          this.clock=immediate ? null : new RevealClock(beats,runs,start);
          this.reveal=immediate ? text.length : start;
          const {speaker}=step;
          this.line={skipped:this.skip,read:this.hasRead(r),readOffset,runs,start,novel,scene:r.scene,paragraph:r.paragraph,
            paragraphs:r.paragraphs,inlineWait,excerpt,text,speaker,textLen:text.length};
          const entry={speaker,text:excerpt,voice:this.sound.voice0?.url??null};
          this.remember(entry,r);
          this.log.push(entry);
          if (this.log.length>300) this.log.shift();
          this.liveText=speaker ? `${speaker}：${excerpt}` : excerpt;
          const saved=this.saveAt(r,excerpt);
          this.points.set(entry,{...saved,history:undefined});
          this.autosave(saved);
          break;
        }
        case "choice": {
          const replay=this.replayChoice,before=this.currentStop;
          if (replay && before?.scene===r.scene && before.idx===r.idx) {
            this.replayChoice=undefined;
            const option=step.options.find(o=>o.value===replay.value);
            if (option) {
              r.route.trail=replay;
              this.commitChoice(r,option);
              continue;
            }
          }
          this.liveText=`分支：${step.options.map(o=>o.text).join(" · ")}`;
          const decision=this.saveAt(r,"分支");
          this.autosave(decision);
          const seen=this.io.noteChoice?.(decision);
          this.rows=step.rows.map(row=>({...row,seen:!!seen?.has(row.choice.value)}));
          this.choices=step.options;
          this.stopModes();
          this.selected=0;
          this.line=null;
          break;
        }
        case "movie": {
          const url=movieUrl(this.io.manifest,step.id*10);
          if (this.skip || !url) { r.afterMovie(); continue; }
          this.autosave(this.saveAt(r,"影片"));
          this.movie=url.split("|");
          this.movieIndex=0;
          this.autoMs=0;
          this.line=null;
          this.liveText="影片播放中：点击跳过";
          break;
        }
        case "goto":
          if (this.io.singleScene) return this.io.exit?.();
          void this.enter(step.target,null,{route:r.route,idx:step.idx,label:step.label,chroma:r.chroma});
          if (this.loading) this.io.changed?.();
          return;
        case "end":
          if (this.io.singleScene) return this.io.exit?.();
          this.line=null;
          this.loading=true;
          this.endCard=endCard(r.scene);
          this.exitMs=1800;
          break;
      }
      this.io.changed?.();
      return;
    }
    throw new Error("Too many consecutive stops in "+r.scene);
  }

  private beginWait(r:Runner,step:WaitStep) {
    const {close,actor,plate,sync,shake}=step;
    const previous=r.events[r.idx-1];
    const pause=previous?.t==="effect" && previous.rec.ev==="wait";
    const chapterPause=!!(pause && r.pendingInterlude?.script==="catch" && !actor && !plate && !sync && !close && upcomingScene(r,true));
    const hasConcert=Object.values(this.sound).some(c=>!!c && concert(c.url));
    // Concert Wait and Wait2 counts are authored against the 60 Hz
    // backing track. VM poll rounding would shift the next StartTimer.
    if(hasConcert && step.updates!==undefined)
      step={...step,ms:step.updates*1000/60,updates:undefined};
    const pendingSe=!hasConcert && step.pendingSe?.length ? step.pendingSe : undefined;
    // StartTimer and the voice it accompanies share one origin. An older
    // music timer must keep advancing through later voice downloads.
    const pendingVoice=r.clockMs===0 && !hasConcert
      ? r.sounds.filter(s=>s.ev==="voice").map(s=>Number(s.ch??0)) : [];
    this.updates=0;
    this.vmClock=new VmClock();
    this.wait={step,pause,chapterPause,elapsed:0,deadline:(r.clockMs??0)+step.ms,
      ...(hasConcert ? {concert:true} : {}),
      ...(pendingVoice.length ? {pendingVoice} : {}),
      ...(pendingSe ? {pendingSe} : {})};
    if (step.card!==undefined) {
      const plan=interludePlan(step.card);
      this.wait.cue={id:plan.sound,at:plan.soundAt*(1000/60)};
      this.wait.stopAt=plan.stopAt*1000/60;
      if(plan.kind==="logo")this.wait.logo={start:plan.timerAt,end:plan.fadeAt,timer:0};
    }
    const height=()=>this.io.reading?.()?.height()??0;
    if (close && (this.line || this.held)) this.held=close.frames ? {...close,height:height()} : undefined;
    else if ((actor || shake) && this.line) this.held={novel:this.line.novel,height:height()};
    if (!sync) this.line=null;
    this.io.waitStarted?.(r,this.wait);
  }

  private endWait(r:Runner,tapped:boolean) {
    const wait=this.wait!;
    this.wait=null;
    if(wait.step.plate && r.transition?.tick!==undefined) delete r.transition.tick;
    const abort=tapped || this.skip;
    if (wait.step.se!==undefined && (abort || !this.sound["se"+wait.step.se]?.loop)) {
      const key="se"+wait.step.se;
      delete this.sound[key];
      if (abort || this.io.channelActive?.(key)) this.io.playback?.stop(key,tapped && !this.skip ? 120 : 0);
    }
    if (wait.step.channel!==undefined && (abort || !this.sound["voice"+wait.step.channel]?.loop)) {
      const key="voice"+wait.step.channel;
      delete this.sound[key];
      if (abort || this.io.channelActive?.(key)) this.io.playback?.stop(key,tapped && !this.skip ? 120 : 0);
    }
    if(wait.stopAt!==undefined)this.play(r,[{ev:"seChEnd",ch:3,fade:60}]);
    this.io.waitEnded?.(r,wait,tapped);
    if (tapped && this.held?.novel && this.held.frames!==undefined) this.held=undefined;
    this.run(tapped && wait.chapterPause);
  }

  private vmClock=new VmClock();
  private updates=0;
  private tickWait(r:Runner,w:SceneWait,ms:number,live:boolean) {
    const {channel,se,sync}=w.step;
    const presented=live && !w.concert;
    // Card plans use 60-unit script time. Feed only complete VM updates
    // during live playback, keeping the absolute logo timer on its own clock.
    const card=presented && (w.step.calendar || w.step.card!==undefined);
    const stepped=card || (presented && r.exposing && r.clockMs===undefined);
    const updates=w.step.updates ?? (stepped ? Math.round(w.step.ms*.06) : presented && w.step.plate ? r.plateUpdates : undefined);
    const before=this.updates;
    if(updates!==undefined) this.updates+=this.vmClock.advance(ms,presented ? presentationPollMs : undefined);
    if(stepped) {
      let tick=this.updates;
      w.cardTick=tick;
      const logo=w.logo;
      if(logo && tick>=logo.start){
        // StartTimer/GetTimer drive just the moving logo. FB and both
        // holds on either side, including the snow, use VM updates.
        if(before>=logo.start)logo.timer+=ms;
        if(logo.timer>=5500 && logo.fadeTick===undefined && tick>before)logo.fadeTick=tick;
        tick=logo.fadeTick===undefined ? logo.start+Math.min(5500,logo.timer)*.06 : logo.end+tick-logo.fadeTick;
      }
      ms=tick*1000/60-w.elapsed;
    }
    if(presented && w.step.plate && updates!==undefined && r.transition && r.transition.code>=128)
      r.transition.tick=this.updates;
    w.elapsed+=ms;
    r.elapsed+=ms;
    if (w.cue && w.elapsed+1e-7>=w.cue.at) {
      this.play(r,[{ev:"seCh",ch:3,id:w.cue.id,loop:0,vol:255}]);
      w.cue=undefined;
    }
    if(w.stopAt!==undefined && w.elapsed+1e-7>=w.stopAt){
      this.play(r,[{ev:"seChEnd",ch:3,fade:60}]);
      w.stopAt=undefined;
    }
    this.io.waitFrame?.(w,ms);
    const pending=stepped ? w.elapsed+1e-7<w.step.ms : sync ? (r.clockMs??0)<w.deadline : updates!==undefined ? this.updates<updates : w.elapsed<w.step.ms;
    if ((!this.skip || w.step.interruptible===false) && (pending || (channel!==undefined && this.io.voiceBusy?.(channel)) ||
        (se!==undefined && this.io.effectBusy?.(se)))) return;
    this.endWait(r,false);
  }

  private stopModes() {
    this.auto=false;
    this.skipMode=undefined;
    this.autoMs=this.skipMs=0;
  }

  dispatch(action:GameAction) {
    const r=this.runner;
    // A scene transfer can outlive the key or button that started it.
    if (action.type==="stopHeldSkip") {
      if (this.heldSkip===undefined || (action.source!==undefined && this.heldSkip!==action.source)) return;
      this.skipMode=undefined;
      this.skipMs=0;
      this.io.changed?.();
      return;
    }
    if (action.type==="restoreSave") { void this.restoreSave(action.blob); return; }
    if (action.type==="reducedMotion") {
      this.reduced=action.enabled;
      if (this.reduced && this.line) { this.reveal=this.line.textLen; this.clock=null; }
      this.io.changed?.();
      return;
    }
    if (!r || (this.loading && action.type!=="closePanel")) return;
    if (this.movie && action.type!=="movieEnded") return;
    switch (action.type) {
      case "movieEnded":
        if (!this.movie) return;
        if (this.movieIndex+1<this.movie.length) this.movieIndex++;
        else { this.movie=null; r.afterMovie(); this.run(); return; }
        break;
      case "advance":
        if (this.panel || this.choices.length) return;
        if (this.hidden) this.hidden=false;
        else if (this.auto || this.skip) this.stopModes();
        else if (this.wait) { if(this.wait.step.interruptible===false)return; this.endWait(r,true); return; }
        else if (this.line) {
          if (this.reveal<this.line.textLen) {
            this.reveal=this.line.textLen;
            this.clock=null;
            break;
          }
          if (!this.io.reading?.()?.page()) this.finishLine(r);
          return;
        }
        break;
      case "previousPage":
        if (this.panel || this.wait || (!this.line && !this.choices.length)) return;
        this.stopModes();
        this.timedPaused=true;
        if (!this.line || !this.io.reading?.()?.previousPage()) this.rewind(this.log.length-(this.line ? 2 : 1));
        break;
      case "replayVoice": {
        const clip=this.sound.voice0;
        if (this.panel || !clip) return;
        this.timedPaused=true;
        this.stopModes();
        this.io.playback?.playVoice(clip.url,0,false,clip.vol);
        break;
      }
      case "choose": {
        const choice=this.choices.find(c=>c.value===action.value);
        if (!choice || this.panel) return;
        const previous=this.currentStop;
        this.io.noteSelection?.(r.route,previous,choice);
        this.commitChoice(r,choice);
        this.run();
        if (this.currentStop===previous) this.pendingChoice=!!this.io.rememberChoice?.(previous,r.route.trail);
        return;
      }
      case "highlight":
        if (this.panel || !this.choices[action.index] || (this.selected===action.index && !action.focus)) return;
        this.selected=action.index;
        if (action.focus) this.io.reading?.()?.focusChoice(this.selected);
        break;
      case "toggleHide":
        if (this.panel || !this.line || this.choices.length) return;
        this.stopModes();
        this.hidden=!this.hidden;
        break;
      case "toggleAuto":
        if (this.panel || this.choices.length) return;
        this.timedPaused=false;
        this.skipMode=undefined;
        this.auto=!this.auto;
        this.autoMs=0;
        break;
      case "startHeldSkip":
      case "toggleSkip":
        if (action.type==="startHeldSkip" && (this.skip || this.hidden || !this.line)) return;
        if (this.panel || this.choices.length) return;
        if (!this.skip && !this.settings.skipUnread && !this.hasRead(r)) {
          this.io.toast?.("未读剧情已保护，可在设定中允许跳过");
          return;
        }
        this.auto=false;
        this.skipMode=action.type==="startHeldSkip" ? action.source : this.skipMode==="locked" ? undefined : "locked";
        this.skipMs=0;
        break;
      case "openPanel": case "closePanel":
        if (this.panel && this.panel!=="history") this.io.closeMenu?.();
        this.panel=action.type==="openPanel" ? action.panel : null;
        this.autoMs=0;
        break;
      case "rewind": this.rewind(action.index); return;
      case "save": return this.store(action)===true;
      case "quickSave": case "quickLoad": this.store(action); break;
      case "readOffset": this.updateOffset(action.offset); return;
    }
    this.io.changed?.();
  }

  // Zero requests a frame. A static auto line owns just one deadline,
  // and a speaking line waits for the playback adapter's next change.
  get nextTickMs() {
    const r=this.runner;
    if (this.exitMs>0 || this.calendar || this.wait || r?.camera.holdFrames) return 0;
    if (!this.line || this.hidden) return Infinity;
    if (this.clock || this.skip ||
        (r?.pacing && this.settings.timedDialogue && !this.reduced && !this.timedPaused)) return 0;
    if (!this.auto || (this.sound.voice0 && this.io.voicePlaying?.(this.sound.voice0.url))) return Infinity;
    return Math.max(1,this.settings.autoDelay-this.autoMs);
  }

  /** A virtual clock may cover many frames. A browser supplies one frame at
   * a time so a late paint never runs through multiple unread passages. */
  tick(dtMs:number,frame?:Frame) {
    if (!Number.isFinite(dtMs) || dtMs<0) return;
    if (frame) return this.tickFrame(dtMs,frame);
    do {
      if (this.panel || this.loading || !this.runner) return this.tickFrame(dtMs);
      // Do not round each wait or skip pulse up to a whole virtual frame.
      let dt=Math.min(dtMs,100);
      const wait=this.wait;
      if (wait) {
        // The music clock keeps running behind a panel, visible time does not.
        const remaining=wait.step.sync ? wait.deadline-(this.runner.clockMs??0) : wait.step.ms-wait.elapsed;
        if ((this.skip && wait.step.interruptible!==false) || (wait.step.sync && remaining<=0)) {
          this.tickFrame(0);
          continue;
        }
        if (remaining>0) dt=Math.min(dt,remaining);
      } else if (this.skip) dt=Math.min(dt,160-this.skipMs);
      if (this.auto && this.settings.autoDelay>this.autoMs) dt=Math.min(dt,this.settings.autoDelay-this.autoMs);
      // Fractional frame deadlines can leave a sub-nanosecond remainder.
      dt=Math.min(dtMs,Math.max(1e-6,dt));
      this.tickFrame(dt);
      dtMs-=dt;
    } while (dtMs>0);
  }

  private tickFrame(dt:number,frame?:Frame) {
    this.time+=dt;
    if (this.exitMs>0 && (this.exitMs-=dt)<=0) this.io.exit?.();
    if (this.calendar && (this.calendarMs-=dt)<=0) { this.calendar=null; this.io.changed?.(); }
    const r=this.runner;
    if (!r || this.loading) return;
    const ms=Math.min(100,dt);
    let spent=0;
    let holdClock=false;
    // A queued source can be silent while the output device opens. Do
    // not consume a media cue's wait before the first audio quantum.
    if (frame?.startupPending && !this.skip && this.wait &&
        (this.wait.pendingSe || this.wait.pendingVoice || this.wait.pause || this.wait.step.clockHold)) return;
    // A suspended device may open partway through a voice-timed wait.
    // Let the silent script advance, but if the queued voice actually
    // starts during this wait, count its updates from the first sample.
    if (!this.skip && this.wait?.queuedVoice!==undefined && this.io.voiceStarted?.(this.wait.queuedVoice)) {
      this.wait.queuedVoice=undefined;
      this.wait.elapsed=0;
      r.clockMs=0;
      this.updates=0;
      this.vmClock=new VmClock();
    }
    if (!this.skip && this.wait?.pendingVoice) {
      const w=this.wait;
      if (this.wait.pendingVoice.some(ch=>this.io.voicePending?.(ch))) {
        // The web playback port expires unanswered requests after 30 s.
        if (this.panel || frame?.paused) return;
        w.pendingMs=(w.pendingMs??0)+dt;
        if (w.pendingMs<30000) return;
      }
      if (w.step.updates!==undefined)
        w.queuedVoice=this.wait.pendingVoice.find(ch=>this.io.voiceStarted?.(ch)===false);
      w.pendingVoice=undefined;
      w.pendingMs=undefined;
    }
    if (!this.skip && this.wait?.pendingSe?.length) {
      const active=this.wait.pendingSe.some(ch=>this.io.effectPending?.(ch));
      if (!active) {
        this.wait.pendingSe=undefined;
      } else if (this.panel || frame?.paused) {
        if (this.wait.step.clockHold) { spent=dt; holdClock=true; }
      } else {
        const remaining=MAX_EFFECT_WAIT_MS-(this.wait.pendingMs ?? 0);
        if (remaining>0) {
          spent=Math.min(dt,remaining);
          this.wait.pendingMs=(this.wait.pendingMs ?? 0)+spent;
          holdClock=!!this.wait.step.clockHold;
          if (this.wait.pendingMs>=MAX_EFFECT_WAIT_MS) this.wait.pendingSe=undefined;
        } else {
          this.wait.pendingSe=undefined;
        }
      }
      if (!this.wait.pendingSe) this.wait.pendingMs=undefined;
    }
    if (!frame?.ensemblePending) {
      const clockDt=holdClock ? dt-spent : dt;
      if (clockDt>0) r.tick(clockDt);
    }
    if (this.panel || frame?.paused) { this.autoMs=0; return; }
    this.stageTime+=ms;
    if (r.tickCameraHold(ms)) this.io.changed?.();
    if (!frame && !r.camera.paused) {
      if (this.reduced || this.skip) r.cameraMs=Number.POSITIVE_INFINITY;
      else if (r.camera.pan || r.camera.scale) r.cameraMs+=ms;
    }
    if (!this.reduced && !this.skip && (frame?.animateLayers ?? (Object.keys(r.layers).length>0)))
      r.layerMs+=ms;
    if (this.movie) return;
    const line=this.line;
    const voice=this.sound.voice0;
    const autoSpeaking=this.auto && voice && this.io.voicePlaying?.(voice.url);
    if (line && !this.hidden && !frame?.readingBlocked) {
      const visible=Math.min(120,dt);
      if (this.clock) {
        const next=this.clock.tick(this.reveal,visible/1000,this.settings.textSpeed);
        this.reveal=Math.min(next,line.textLen);
        if (next>=line.textLen && !this.clock.paused) this.clock=null;
      }
      if (r.pacing && this.settings.timedDialogue && !this.reduced && !this.timedPaused && !this.skip && !this.wait) {
        this.shownMs+=visible;
        const busy=!!(this.io.voiceBusy?.(0)??this.io.voicePlaying?.());
        // A streamed voice keeps the native demo caption up for roughly
        // another 0.7–1.1 s after its decoded samples (paced DirectSound).
        // Only apply this tail to actual playback, never absolute timers.
        if (r.pacing==="voice" && this.io.voicePlaying?.()) this.lastVoiceMs=this.shownMs;
        const draining=this.lastVoiceMs>0 && this.shownMs-this.lastVoiceMs<900;
        if ((r.pacing==="clock" || !autoSpeaking) && !frame?.ensemblePending && r.demoReady(this.shownMs,busy || draining) &&
            !this.clock && !this.io.reading?.()?.hasMore()) return this.finishLine(r,true);
      }
    }
    const delay=Math.max(1,this.settings.autoDelay);
    // Only the current line owns the pause. A previous voice can still
    // be audible after manual advance onto an unvoiced line.
    if (this.auto) {
      if (autoSpeaking) this.autoMs=0;
      else this.autoMs+=dt;
    }
    const due=this.autoMs>=delay;
    if (due) this.autoMs%=delay;
    if (this.wait) {
      // A fade up from black must not expose a stale plate. Keep
      // rule wipes on their own clock, including a stalled mask.
      if (!this.wait.pendingSe && frame?.platePending && r.exposing && !this.skip && !this.wait.concert && r.clockMs===undefined) {
        this.wait.pendingMs=(this.wait.pendingMs??0)+dt-spent;
        if(this.wait.pendingMs<30000) return;
      }
      const waitMs=this.wait.pause && !this.skip && frame?.concertPending ? 0 : Math.min(ms,dt-spent);
      return this.tickWait(r,this.wait,waitMs,!!frame);
    }
    if (!line || this.hidden || frame?.readingBlocked) return;
    if (this.skip) {
      this.skipMs+=dt;
      if (this.skipMs<160) return;
      this.skipMs%=160;
      this.reveal=line.textLen;
      if (!this.settings.skipUnread && !this.hasRead(r)) {
        this.skipMode=undefined;
        this.io.changed?.();
        return;
      }
      this.finishLine(r);
    } else if (this.auto && due && !(r.pacing && this.settings.timedDialogue && !this.reduced) &&
        !this.clock && this.reveal>=line.textLen && !this.io.reading?.()?.page()) this.finishLine(r);
  }
}
