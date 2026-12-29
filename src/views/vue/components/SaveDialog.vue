<script setup lang="ts">
import { vModal } from "../bridge/modal";
import SaveLibrary from "./SaveLibrary.vue";
import type { LibraryMode } from "../../../engine/vm/saveLibrary";
defineProps<{ mode: LibraryMode; title: string; back: () => void }>();
</script>

<template>
  <dialog
    v-modal
    @cancel.prevent="back"
    class="overlay save-overlay"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
    @click.stop="back"
  >
    <div class="panel save-panel" @click.stop>
      <SaveLibrary :title="title" :back="back" :mode="mode" />
    </div>
  </dialog>
</template>
