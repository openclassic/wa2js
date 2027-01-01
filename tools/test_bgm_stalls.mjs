// Drive the audio clock without waiting for real network stalls.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mediaPath, musicUrls } from "../src/engine/core/media.ts";
import { TitleBgmController } from "../src/engine/media/titleBgm.ts";
import { probeAudioDuration } from "./pack/mediaProbe.ts";
import { AudioManager } from "../src/platforms/web/audio/audio.ts";
const url="intro", tail="loop";
function setup(duration=4) {
  const audio=new AudioManager();
  const gate=Promise.withResolvers();
  const requested=Promise.withResolvers();
  const nodes=[],requests=[];
  const ctx={
    currentTime:0, state:"running",
    createGain:()=>({connect(){},disconnect(){},gain:{
      value:0,cancelScheduledValues(){},setValueAtTime(v){this.value=v},linearRampToValueAtTime(){},
    }}),
    createBufferSource:()=>{
      const src={connect(){},disconnect(){},start(when,offset,length){Object.assign(this,{when,offset,length})},
        stop(when){this.stopped=true;this.stopAt=when}};
      nodes.push(src);
      return src;
    },
  };
  audio.ctx=ctx;
  audio.buses={bgm:{}};
  audio.buffer=async (key,signal)=>{
    requests.push(key);
    if(key===url) return {duration};
    requested.resolve();
    const data=await gate.promise;
    signal.throwIfAborted();
    return data;
  };
  return {audio,gate,requested:requested.promise,nodes,ctx,requests};
}
// Exercise the released tracks on the audio clock, including Music Room singles.
const manifest = JSON.parse(readFileSync("asset-pack/data/manifest.json", "utf8"));
for (const [scope, tracks] of Object.entries(manifest.sound.bgm)) {
  for (const id of Object.keys(tracks).map(Number)) {
    const urls = musicUrls(manifest, scope, id);
    const durations = urls.map(url => {
      const seconds = probeAudioDuration(readFileSync("asset-pack/" + mediaPath(manifest, url)));
      assert(seconds > 0, url);
      return seconds;
    });
    if (id === 31) assert.deepEqual(durations, [38.376375, 38.387]);
    if (id === 14) assert.equal(Math.round(durations[1] * 48000), 5276291);
    if (id === 30) assert.equal(Math.round(durations[1] * 48000), 11650910);

    const {audio, nodes, ctx, requests} = setup();
    audio.buffer = async key => {
      requests.push(key);
      return { duration: durations[urls.indexOf(key)] };
    };
    const menu = { screen: "title", manifest, overlay: null, startupMovie: false, bgmVolume: 1 };
    let title;
    if (scope === "root" && id === 31) {
      let started;
      const play = audio.playBgm.bind(audio);
      audio.playBgm = (...args) => (started = play(...args));
      title = new TitleBgmController(audio);
      title.sync(menu);
      title.unlock();
      await started;
    } else {
      await audio.playBgm(urls[0], 0, urls[1]);
    }
    assert.deepEqual(requests, urls);
    assert.deepEqual(nodes.map(n => [n.when, n.loop]), urls.length === 2
      ? [[0, false], [durations[0], true]] : [[0, true]]);
    if (urls.length === 2) {
      ctx.currentTime = durations[0];
      nodes[0].onended();
    }
    ctx.currentTime += durations.at(-1) + 1;
    title?.sync(menu);
    assert.equal(nodes.length, urls.length);
    const {position} = audio.bgmClock();
    assert.equal(position.part, urls.length - 1);
    assert(Math.abs(position.seconds - 1) < 1e-6);
    audio.stopAll();
  }
}

{
  const {audio,gate,requested,nodes,ctx}=setup();
  const play=audio.playBgm(url,0,tail);
  await requested;
  assert.equal(nodes.length,1);
  ctx.currentTime=4;
  nodes[0].onended();
  ctx.currentTime=8;
  assert.deepEqual(audio.bgmPosition(url,tail),{part:1,seconds:0});
  gate.resolve({duration:12});
  await play;
  assert.equal(nodes[1].when,8);
  assert.equal(nodes[1].offset,0);
  assert(nodes[1].loop);
  ctx.currentTime=21;
  assert.deepEqual(audio.bgmPosition(url,tail),{part:1,seconds:1});
  audio.stopAll();
}
{
  const {audio,gate,requested,nodes}=setup();
  const play=audio.playBgm(url,0,tail);
  await requested;
  audio.stopBgmNow();
  gate.resolve({duration:12});
  await play;
  assert.equal(nodes.length,1);
  assert(nodes[0].stopped);
  assert.equal(audio.state().bgm,null);
}
for (const resume of [false,true]) {
  const {audio,gate,requested,nodes,ctx}=setup();
  const play=audio.playBgm(url,0,tail);
  await requested;
  const warn=console.warn;
  const warnings=[];
  console.warn=message=>warnings.push(message);
  try {
    gate.reject(new Error("offline"));
    await play;
  } finally {console.warn=warn;}
  assert.deepEqual(warnings,["Audio load failed"]);
  assert(!nodes[0].stopped);
  if (!resume) {
    nodes[0].onended();
    assert.equal(audio.state().bgm,null);
    continue;
  }
  // The audio clock can cross the join before the intro's ended callback runs.
  ctx.currentTime=4;
  assert.deepEqual(audio.bgmClock(),{position:{part:1,seconds:0},duration:0});
  ctx.currentTime=4.5;
  const paused=audio.bgmClock();
  assert(Number.isFinite(paused.position.seconds));
  assert.equal(paused.position.seconds,0);
  audio.stopBgmNow();
  assert(nodes[0].stopped);
  assert.equal(audio.state().bgm,null);
  // Resume from the captured cursor once the loop is available again.
  audio.buffer=async()=>({duration:12});
  await audio.playBgm(url,0,tail,true,1,paused.position);
  assert.equal(nodes[1].offset,0);
  ctx.currentTime+=1;
  assert.deepEqual(audio.bgmClock(),{position:{part:1,seconds:1},duration:12});
  audio.stopAll();
}
for (const part of [0,1]) {
  const {audio,gate,requested,nodes,requests}=setup();
  const play=audio.playBgm(url,0,tail,true,1,{part,seconds:3.75});
  await requested;
  assert.equal(nodes.length,0);
  gate.resolve({duration:12});
  await play;
  assert.deepEqual(requests,part?[tail]:[url,tail]);
  assert.equal(nodes[0].offset,3.75);
  assert.equal(nodes.at(-1).when,part?0:.25);
  audio.stopAll();
}
console.log("Music: late join, cancellation, failed-tail clock and resume, near-end and loop-only restore passed");
