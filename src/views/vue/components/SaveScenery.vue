<script setup lang="ts">
import { mediaUrl } from "../bridge/media";
import { computed, ref, watchEffect } from "vue";
import {
  loadThumbnail,
  sceneryPreview,
  unavailableThumbnail,
  type SaveBlob,
  type Manifest,
} from "../bridge/images";
const { blob, manifest, slot } = defineProps<{ blob: SaveBlob; manifest?: Manifest; slot?: number }>();
const thumbnail = ref("");
watchEffect((cleanup) => {
  thumbnail.value = "";
  if (slot === undefined) return;
  let live = true,
    url = "";
  cleanup(() => {
    live = false;
    if (url) URL.revokeObjectURL(url);
  });
  void loadThumbnail(slot, blob.at).then((image) => {
    if (live && image) thumbnail.value = url = URL.createObjectURL(image);
  });
});
const preview = computed(() => {
  const name = blob.bg ?? blob.bgStems?.[0];
  return name && manifest && sceneryPreview(manifest, blob.scene, name);
});
function failed(e: Event) {
  if (!preview.value) return;
  const { url, original } = preview.value;
  const img = e.currentTarget as HTMLImageElement;
  if (img.getAttribute("src") === mediaUrl(url) && url !== original) unavailableThumbnail(url);
  if (!navigator.onLine && img.getAttribute("src") !== mediaUrl(original)) img.src = mediaUrl(original);
  else img.hidden = true;
}
</script>

<template>
  <img v-if="thumbnail" :src="thumbnail" alt="" @error="thumbnail = ''" />
  <img
    v-else-if="preview"
    :key="preview.url"
    alt=""
    :src="mediaUrl(preview.url)"
    loading="lazy"
    decoding="async"
    @error="failed"
  />
</template>
