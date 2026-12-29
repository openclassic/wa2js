<script setup lang="ts">
import { provide, shallowRef } from "vue";
import { useControls } from "../bridge/useControls";
import "../styles/controls.css";
const { controls, guideChanged } = useControls(open);
const guide = shallowRef<HTMLDialogElement>();
function open() {
  const dialog = guide.value;
  if (!dialog || dialog.open) return;
  dialog.showModal();
  guideChanged(true);
  dialog.querySelector(".panel")?.scrollTo(0, 0);
}
provide("showGuide", open);
</script>

<template>
  <slot />
  <dialog
    class="controls-guide"
    aria-labelledby="controls-heading"
    ref="guide"
    @close="guideChanged(false)"
    @click.self="guide?.close()"
  >
    <div class="panel">
      <h2 id="controls-heading">操作说明<button class="close" @click="guide?.close()">关闭</button></h2>
      <section v-for="[name, rows] in controls.sections" :key="name">
        <h3>{{ name }}</h3>
        <dl>
          <div v-for="[keys, text] in rows" :key="keys">
            <dt>{{ keys }}</dt>
            <dd>{{ text }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </dialog>
</template>
