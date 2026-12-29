<script setup lang="ts">
import { onUnmounted, ref, shallowRef, watch, watchPostEffect } from "vue";
import StartupMovie from "./StartupMovie.vue";
import { loadStartup, saveStartup } from "../../platforms/web/runtime";
import "./startup.css";
const props = defineProps<{ src: string | null; firstVisit: boolean }>();
const emit = defineEmits<{ active: [open: boolean] }>();
const automatic = ref(loadStartup());
const open = ref(props.firstVisit && automatic.value && !!props.src);
watch(open, (value) => emit("active", value), { immediate: true, flush: "sync" });
onUnmounted(() => emit("active", false));
const manual = ref(false);
const notice = ref(false);
const trigger = shallowRef<HTMLButtonElement>();
function toggle() {
  try {
    saveStartup(!automatic.value);
    automatic.value = !automatic.value;
    notice.value = false;
  } catch {
    notice.value = true;
  }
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
        src="assets/bgs/root/T0010.png"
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
