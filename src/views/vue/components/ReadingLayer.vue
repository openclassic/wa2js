<script setup lang="ts">
import { usePageCue } from "../bridge/usePageCue";
import { shallowRef } from "vue";
import { readingStyle } from "../bridge/readingStyle";
import { useReadingLayout, moveChoice } from "../bridge/useReadingLayout";
import type { ReadingProps } from "../../../engine/vm/play";
import "../styles/novel.css";
import WindowPlate from "./WindowPlate.vue";
import "../styles/reading-touch.css";
import "../styles/classic-window.css";

const props = withDefaults(defineProps<ReadingProps>(), { animated: true });
const plate = shallowRef<InstanceType<typeof WindowPlate>>();
function replay(e: MouseEvent) {
  (e.currentTarget as HTMLButtonElement).blur();
  props.dispatch({ type: "replayVoice" });
}

const { surface, group, panel, body, textHost, chapter, options, updateCue, exposed } =
  useReadingLayout(props);
const { cue, advanceCue } = usePageCue(props);
defineExpose({
  ...exposed,
  tickPlate: (ms: number) => plate.value?.tick(ms),
  plateActive: () => !!plate.value?.active(),
  tickWindow: (ms: number) => {
    plate.value?.tick(ms);
    advanceCue(ms);
  },
});
</script>

<template>
  <div
    ref="surface"
    class="reading-layer"
    :class="{
      'hidden-dialogue': hidden,
      'novel-page': line?.novel ?? held?.novel,
    }"
    :data-enlarged="typography.textSize > 100 || undefined"
    :style="readingStyle(typography)"
  >
    <div class="reading-gesture" />
    <article
      v-if="line || held"
      class="dialogue"
      :class="{ 'window-only': !line }"
      ref="panel"
      :aria-hidden="!line || hidden || blocked || undefined"
    >
      <WindowPlate
        ref="plate"
        :novel="!!(line?.novel ?? held?.novel)"
        :frames="held?.frames"
        :animated="animated"
        :paused="blocked"
      />
      <template v-if="line">
        <header v-if="chapter" class="novel-heading">
          <span>{{ chapter.series }}</span
          ><small v-if="line.paragraphs > 1">{{ line.paragraph + 1 }} / {{ line.paragraphs }}</small>
        </header>
        <div class="dialogue-speaker" :title="line.speaker || undefined" aria-hidden="true">
          {{ line.speaker }}
        </div>
        <button
          v-if="canReplay && line.speaker"
          type="button"
          class="dialogue-replay"
          title="重听本句"
          aria-label="重听本句"
          :tabindex="hidden || blocked ? -1 : 0"
          @click.stop="replay"
        >
          <svg
            width="24"
            height="20"
            viewBox="0 0 24 20"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <path d="M2 8v4m5-8v12m5-14v16m5-13v10m5-7v4" />
          </svg>
        </button>
        <div class="dialogue-body" ref="body" @scroll="updateCue" aria-hidden="true">
          <div ref="textHost" />
        </div>
        <span v-if="line.read && !line.novel" class="dialogue-read" aria-hidden="true" />
        <span ref="cue" class="dialogue-cue" aria-hidden="true" />
      </template>
    </article>
    <div
      v-if="choices.length"
      class="story-choices"
      ref="group"
      role="group"
      aria-label="剧情分支"
      :aria-hidden="blocked || undefined"
    >
      <button
        v-for="{ choice, index, prefix, seen } in options"
        :key="choice.value"
        type="button"
        :tabindex="blocked ? -1 : 0"
        :disabled="index < 0"
        :aria-label="prefix + choice.text + (index < 0 ? ' 未解锁' : seen ? ' 已选过' : '')"
        :data-seen="seen || undefined"
        :data-highlighted="selected === index"
        @pointermove="moveChoice($event, index, dispatch)"
        @focus="dispatch({ type: 'highlight', index })"
        @click.stop="dispatch({ type: 'choose', value: choice.value })"
      >
        <span :data-prefix="prefix">{{ choice.text }}</span
        ><small v-if="index < 0 || seen">{{ index < 0 ? "🔒 未解锁" : "已选过" }}</small>
      </button>
    </div>
  </div>
</template>
