<script setup lang="ts">
import { computed } from "vue";
import { usePlaySurface, staleMessage, type PlayProps } from "../bridge/usePlaySurface";
import { useInputPrefs } from "../bridge/useInputPrefs";
import ReadingMenu from "./ReadingMenu.vue";
import ReadingToolbar from "./ReadingToolbar.vue";
import ReadingLayer from "./ReadingLayer.vue";
import HistoryPanel from "../../../output/ui/HistoryPanel.vue";
import Calendar from "./Calendar.vue";
import SceneStatus from "./SceneStatus.vue";
import StoryMovie from "./StoryMovie.vue";
import LoadIndicator from "./LoadIndicator.vue";

const props = defineProps<PlayProps>();
const { state, dispatch, canvasRef, readingRef, portrait, field, isFs, menuEntry, reload, DPR } =
  usePlaySurface(props);
const prefs = useInputPrefs();
const keys = computed(() => prefs.value.keys);
const openMenu = (panel: "menu" | "save" | "load" | "history" = "menu") =>
  dispatch({ type: "openPanel", panel });
const closeMenu = () => dispatch({ type: "closePanel" });
const quick = (mode: "save" | "load") => dispatch({ type: mode === "save" ? "quickSave" : "quickLoad" });
// Don't park focus on the button: Space must keep advancing lines.
function tool(e: MouseEvent, type: "quickSave" | "quickLoad" | "toggleAuto" | "toggleSkip" | "toggleHide") {
  (e.currentTarget as HTMLButtonElement).blur();
  dispatch({ type });
}
defineExpose({
  preview() {
    const stage = canvasRef.value?.parentElement;
    const frame = stage?.querySelector<HTMLElement>(".dialogue.revealed:not(.window-only)");
    return {
      canvas: canvasRef.value,
      novel: !!stage?.querySelector(".novel-page"),
      frame,
      scroll: frame?.querySelector(".dialogue-body")?.scrollTop ?? 0,
    };
  },
});
</script>

<template>
  <div class="stage">
    <SceneStatus
      v-if="state.request"
      :request="state.request"
      @retry="(id) => dispatch({ type: 'retry', id })"
      :exit="onExit"
    />
    <aside class="notices">
      <div v-if="state.stale" role="alert" class="load-row">
        {{ staleMessage }}<button @click="reload">重新加载</button>
      </div>
      <LoadIndicator
        :hidden="!!state.request || !!menuEntry || !!state.backlog || !!state.endCard || state.skip"
      />
      <div v-for="message in state.errors" :key="message" role="alert" class="load-row">
        {{ message }}<button @click="dispatch({ type: 'dismiss', message })">关闭</button>
      </div>
      <div v-if="state.toast && !state.backlog" role="status" class="toast load-row">{{ state.toast }}</div>
    </aside>
    <canvas
      ref="canvasRef"
      :width="1280 * DPR"
      :height="720 * DPR"
      role="img"
      :aria-label="'游戏画面：点击或按空格继续，↑↓ 选择分支，' + keys.log.toUpperCase() + ' 打开历史'"
    />
    <canvas v-if="portrait" ref="field" width="10" height="6" class="portrait-field" aria-hidden="true" />
    <ReadingLayer
      ref="readingRef"
      :dispatch="dispatch"
      :interruptible="state.auto || state.skip"
      :can-replay="state.canReplay"
      @read-offset="
        (line, offset) => {
          if (line === state.line) dispatch({ type: 'readOffset', lineId: state.lineId, offset });
        }
      "
      :held="state.held"
      :animated="!state.reduced && !state.skip && !state.line?.skipped"
      :line="state.line"
      :choices="state.choices"
      :rows="state.rows"
      :selected="state.selected"
      :typography="state.settings"
      :hidden="state.hidden"
      :blocked="state.blocked"
    />
    <StoryMovie
      v-if="state.movie"
      :key="state.movie.key"
      :film-key="state.movie.key"
      :src="state.movie.id"
      :inactive="!state.movie.active"
    />
    <div
      class="mode-badge"
      v-if="(state.auto || state.skip) && !state.hidden && !menuEntry && !state.backlog"
    >
      {{ state.skip ? "跳过中 · " + (state.settings.skipUnread ? "全部" : "既读") : "自动中" }}
    </div>
    <button v-if="state.replay" class="replay-exit" @click="dispatch({ type: 'exit' })">
      场景回放 · 返回回想
    </button>
    <ReadingToolbar
      v-else
      :hidden="!state.toolbar.visible"
      :dialogue="!!(state.line || state.held) && !state.choices.length"
      :mode="state.auto ? '自动' : state.skip ? '跳过' : undefined"
      v-slot="{ wide }"
    >
      <template v-if="wide">
        <button
          data-tool="qsave"
          aria-label="快速存档"
          :title="'快速存档 (' + keys.quickSave.toUpperCase() + ')'"
          @click="tool($event, 'quickSave')"
        >
          <span>快存</span>
        </button>
        <button
          data-tool="qload"
          aria-label="快速读档"
          :title="'快速读档 (' + keys.quickLoad.toUpperCase() + ')'"
          @click="tool($event, 'quickLoad')"
        >
          <span>快读</span>
        </button>
        <button data-tool="menu" aria-label="菜单" title="菜单 (Esc)" @click="openMenu()">
          <span>菜单</span>
        </button>
        <button data-tool="save" aria-label="存档" title="存档" @click="openMenu('save')">
          <span>存档</span>
        </button>
        <button data-tool="load" aria-label="读档" title="读档" @click="openMenu('load')">
          <span>读档</span>
        </button>
      </template>
      <button
        data-tool="history"
        :title="'历史 (' + keys.log.toUpperCase() + ')'"
        aria-label="阅读历史"
        @click="openMenu('history')"
      >
        <span>历史</span>
      </button>
      <button
        data-tool="auto"
        aria-label="自动"
        :title="'自动 (' + keys.auto.toUpperCase() + ')'"
        :disabled="!!state.choices.length"
        :class="state.auto ? 'on' : undefined"
        :aria-pressed="state.auto"
        @click="tool($event, 'toggleAuto')"
      >
        <span>自动</span>
      </button>
      <button
        data-tool="skip"
        aria-label="跳过"
        :title="'跳过 (' + keys.skip.toUpperCase() + ')'"
        :disabled="!!state.choices.length"
        :class="state.skip ? 'on' : undefined"
        :aria-pressed="state.skip"
        @click="tool($event, 'toggleSkip')"
      >
        <span>跳过</span>
      </button>
      <button
        data-tool="hide"
        :title="'隐藏对话 (' + keys.hide.toUpperCase() + ')'"
        aria-label="隐藏对话"
        :disabled="!state.line"
        @click="tool($event, 'toggleHide')"
      >
        <span>隐藏</span>
      </button>
      <button v-if="!wide" data-tool="menu" aria-label="菜单" title="菜单 (Esc)" @click="openMenu()">
        <span>菜单</span>
      </button>
    </ReadingToolbar>
    <ReadingMenu
      v-if="menuEntry"
      :entry="menuEntry"
      :close="closeMenu"
      :scenes="manifest.scripts.root"
      :current="state.currentStop"
      :save="(slot) => dispatch({ type: 'save', slot }) === true"
      :load="(blob) => dispatch({ type: 'restoreSave', blob })"
      :quick="quick"
      :settings="onSettings"
      :exit="onExit"
      :is-fs="isFs"
      :log="() => openMenu('history')"
    />
    <HistoryPanel
      v-if="state.backlog"
      :lines="state.backlog"
      :current="state.line ? state.backlog[0] : undefined"
      :settings="state.settings"
      :close="closeMenu"
      @rewind="(line) => dispatch({ type: 'rewind', index: line.index })"
    />
    <span v-if="state.stamp" class="sr-only" role="status">{{ state.stamp }}</span>
    <Calendar
      v-if="state.calendar"
      :card="state.calendar"
      :compact="!!state.line || !!state.choices.length"
      :reduced="state.reduced"
    />
    <div class="sr-only" aria-live="polite">{{ state.liveText }}</div>
    <div
      v-if="state.endCard"
      class="endcard"
      role="status"
      @pointerdown="dispatch({ type: 'exit' })"
      title="点击返回标题"
    >
      <b>～ {{ state.endCard }} ～</b>
    </div>
  </div>
</template>

<style scoped>
.replay-exit {
  position: absolute;
  z-index: 12;
  top: max(10px, var(--safe-t));
  right: max(10px, var(--safe-r));
  background: #081932cc;
  color: var(--ink);
  border: 1px solid var(--line);
  backdrop-filter: blur(14px);
}
</style>
