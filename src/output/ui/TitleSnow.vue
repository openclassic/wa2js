<script setup lang="ts">
import { shallowRef, watchPostEffect } from "vue";
import { mountSnow } from "../../platforms/web/renderer/titleSnow";

const canvas = shallowRef<HTMLCanvasElement>();
watchPostEffect((cleanup) => {
  const ctx = canvas.value?.getContext("2d");
  if (ctx) cleanup(mountSnow(ctx));
});
</script>

<template>
  <canvas ref="canvas" class="title-snow" aria-hidden="true" width="1280" height="720" />
</template>
