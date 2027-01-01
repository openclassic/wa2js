<script setup lang="ts">
import { mediaUrl } from "../bridge/media";
import { ref, computed, shallowRef, watchPostEffect } from "vue";
import StartupMovie from "./StartupMovie.vue";
import { useRoot } from "../bridge/app";
import "../styles/startup.css";
const { state, send } = useRoot();
const src = computed(() => state.value.title?.startup);
const automatic = computed(() => !!state.value.title?.automatic);
const open = computed({
  get: () => state.value.screen === "startup",
  set: (open: boolean) => send({ type: "startup", open }),
});
const manual = ref(false);
const notice = ref(false);
const trigger = shallowRef<HTMLButtonElement>();
function toggle() {
  notice.value = send({ type: "automatic" }) === false;
}
watchPostEffect(() => {
  if (!open.value && manual.value) trigger.value?.focus({ preventScroll: true });
});
</script>

<template>
  <div class="title-block">
    <button
      ref="trigger"
      class="startup-link"
      aria-label="播放启动影片"
      :disabled="!src"
      @click="
        manual = true;
        open = true;
      "
    >
      <img
        class="title-logo"
        :src="mediaUrl('assets/bgs/root/T0010.png')"
        width="752"
        height="448"
        alt="WHITE ALBUM 2 ～closing chapter～"
      />
    </button>
  </div>
  <StartupMovie
    v-if="open && src"
    :src="src"
    :automatic="automatic"
    :auto-opened="!manual"
    :toggle="toggle"
    :notice="notice"
    :close="() => (open = false)"
  />
</template>
