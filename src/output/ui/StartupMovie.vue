<script setup lang="ts">
import { ref, watchPostEffect } from "vue";
import { trapTab } from "../../platforms/web/input/focus";
import { audio } from "../../platforms/web/audio/audio";
import { useMovieSurface } from "../../views/vue/bridge/useMovieSurface";
const props = defineProps<{
  src: string;
  automatic: boolean;
  autoOpened?: boolean;
  toggle: () => void;
  notice: boolean;
  close: () => void;
}>();
const muted = ref(false),
  paused = ref(false),
  failed = ref(false),
  credit = ref(false),
  ended = ref(false);
const { player, command } = useMovieSurface(
  () => ({ id: props.src, owner: "startup", key: 1, active: true }),
  () => {
    credit.value = true;
    ended.value = true;
  },
  ({ type }) => {
    if (type === "playing" || type === "blocked") {
      paused.value = type === "blocked";
      muted.value = !!player.value?.muted;
    }
    if (type === "failed") failed.value = true;
    if (type === "unsupported" || (type === "failed" && props.autoOpened && navigator.onLine === false))
      close();
  },
  undefined,
  () => false,
);
let closed = false;
function close() {
  if (closed) return;
  closed = true;
  props.close();
}
watchPostEffect((cleanup) => {
  const video = player.value!;
  let frame = 0;
  const check = () => {
    if (video.currentTime >= 11.5) credit.value = true;
    else frame = requestAnimationFrame(check);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  audio.setBgmDuck(true);
  window.addEventListener("keydown", key, true);
  frame = requestAnimationFrame(check);
  cleanup(() => {
    cancelAnimationFrame(frame);
    audio.setBgmDuck(false);
    window.removeEventListener("keydown", key, true);
  });
});

// The ASS credit finishes at 15.50s, a little after the encoded video.
watchPostEffect((cleanup) => {
  if (!ended.value) return;
  const hold = Math.max(0, 15500 - (player.value?.duration ?? 15.5) * 1000);
  const handle = setTimeout(() => close(), hold);
  cleanup(() => clearTimeout(handle));
});

const playback = () => command(player.value?.paused ? "play" : "pause");
function toggleMute() {
  player.value!.muted = !muted.value;
  muted.value = !muted.value;
}
</script>

<template>
  <div class="overlay startup" role="dialog" aria-modal="true" aria-label="启动影片" @keydown="trapTab">
    <video ref="player" playsinline preload="auto" />
    <div v-if="credit" class="startup-credits" aria-label="澄空学园 CK-GAL 中文化小组">
      <div>SUMISORA</div>
      <strong>澄空学园</strong>
      <div>CK-GAL中文化小组</div>
    </div>
    <span v-if="failed || notice" class="startup-error" role="status">{{
      failed ? "影片载入失败，仍可返回标题。" : "无法保存播放偏好。"
    }}</span>
    <nav aria-label="影片控制">
      <button data-back v-focus @click="close">返回标题</button>
      <template v-if="!failed && !ended">
        <button @click="playback">{{ paused ? "继续播放" : "暂停" }}</button>
        <button @click="toggleMute">{{ muted ? "开启声音" : "静音" }}</button>
      </template>
      <button :aria-pressed="automatic" @click="toggle">下次启动播放</button>
    </nav>
  </div>
</template>
