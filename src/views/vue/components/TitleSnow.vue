<script setup lang="ts">
import { shallowRef, watchPostEffect } from "vue";
import { useSnow } from "../bridge/images";

const canvas = shallowRef<HTMLCanvasElement>();
watchPostEffect((cleanup) => {
  if (canvas.value) cleanup(useSnow(canvas.value));
});
</script>

<template>
  <canvas ref="canvas" class="title-snow" aria-hidden="true" width="1280" height="720" />
</template>
