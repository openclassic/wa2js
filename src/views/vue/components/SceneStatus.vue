<script setup lang="ts">
import { shallowRef, watchPostEffect } from "vue";
import type { SceneRequest } from "../../../engine/vm/play";
const emit = defineEmits<{ retry: [id: string] }>();
const props = defineProps<{ request: SceneRequest; exit: () => void }>();
const dialog = shallowRef<HTMLDialogElement>();
watchPostEffect((cleanup) => {
  const { id, offline } = props.request;
  const retry = props.request.retry ? () => emit("retry", id) : undefined;
  const el = dialog.value!;
  el.showModal();
  if (retry && offline) window.addEventListener("online", retry, { once: true });
  cleanup(() => {
    el.close();
    if (retry) window.removeEventListener("online", retry);
  });
});
</script>

<template>
  <dialog
    ref="dialog"
    class="panel scene-status"
    aria-labelledby="scene-status-title"
    :role="request.retry || request.invalidSave ? 'alertdialog' : 'dialog'"
    @cancel.prevent="exit()"
  >
    <h2 id="scene-status-title">
      {{ request.invalidSave ? "存档不兼容" : request.retry ? "场景载入失败" : "正在载入场景" }} ·
      {{ request.id }}
    </h2>
    <p v-if="request.retry">
      {{
        request.offline
          ? "当前离线，联网后会自动重试。"
          : request.timedOut
            ? "场景加载超时，原有存档已保留。"
            : "请检查网络或资源版本后重试。原有存档已保留。"
      }}
    </p>
    <p v-if="request.invalidSave">存档位置或分支记录无效，原存档已保留。</p>
    <progress v-if="!request.retry && !request.invalidSave" aria-label="场景加载中" />
    <div class="row">
      <button v-if="request.retry" @click="emit('retry', request.id)">重试载入</button
      ><button class="scene-exit" @click="exit()">返回标题</button>
    </div>
  </dialog>
</template>
