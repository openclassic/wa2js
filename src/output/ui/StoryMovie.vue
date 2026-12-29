<script setup lang="ts">
import { ref, computed, watchPostEffect } from "vue";
import { beginLoad } from "../../platforms/web/assets/loadStatus";
import { useMovieSurface } from "../../views/vue/useMovieSurface";

type Status = "waiting" | "playing" | "blocked" | "failed";

type MovieProps = {
  src: string;
  filmKey?: number;
  onFinish: () => void;
  inactive?: boolean;
  onBuffered?: (ready: boolean, remainingMs?: number) => void;
};

// The skip button can uncover the menu at exactly the same coordinates,
// or another film. The stage outlives this player. Keep the guard local
// to that stage and retire it on the next distinct contact, without a timer.
function guardSkipRepeat(stage: HTMLElement, x: number, y: number, at: number) {
  const release = new AbortController();
  const options = { capture: true, signal: release.signal };
  let repeat = false;
  stage.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary) return;
      if (
        e.pointerType !== "touch" ||
        e.timeStamp - at >= 260 ||
        Math.hypot(e.clientX - x, e.clientY - y) >= 32
      ) {
        release.abort();
        return;
      }
      repeat = true;
      e.preventDefault();
      e.stopPropagation();
    },
    options,
  );
  // Touch browsers may synthesize a click even after a cancelled down.
  stage.addEventListener(
    "click",
    (e) => {
      if (!repeat || !e.detail) return;
      repeat = false;
      e.preventDefault();
      e.stopPropagation();
    },
    options,
  );
}

const props = defineProps<MovieProps>();
const status = ref<Status>("waiting");
const slow = ref(false);
const visible = ref(!document.hidden);
const { player, finish, command } = useMovieSurface(
  () => ({
    id: props.src,
    key: props.filmKey ?? 1,
    owner: props.filmKey === undefined ? "gallery" : "story",
    active: !props.inactive,
  }),
  () => props.onFinish(),
  ({ type }) => {
    if (type === "playing") {
      status.value = type;
      slow.value = false;
    }
    if (type === "blocked" && status.value !== "failed") status.value = type;
    if (type === "failed" || (type === "waiting" && status.value === "playing")) status.value = type;
  },
  (ready, remaining) => props.onBuffered?.(ready, remaining),
);
watchPostEffect((cleanup) => {
  const change = () => {
    visible.value = !document.hidden;
  };
  document.addEventListener("visibilitychange", change);
  cleanup(() => document.removeEventListener("visibilitychange", change));
});
watchPostEffect((cleanup) => {
  if (props.inactive || !visible.value || status.value !== "waiting" || slow.value) return;
  const timer = setTimeout(() => {
    if (!document.hidden) slow.value = true;
  }, 10000);
  cleanup(() => clearTimeout(timer));
});
const manual = computed(
  () => status.value === "blocked" || status.value === "failed" || (status.value === "waiting" && slow.value),
);
watchPostEffect((cleanup) => {
  const video = player.value;
  if (props.inactive || !visible.value || !video || manual.value || status.value !== "waiting") return;
  const task = beginLoad("movie", props.src);
  const update = () => {
    if (!Number.isFinite(video.duration)) return;
    let buffered = 0;
    for (let i = 0; i < video.buffered.length; i++)
      buffered += video.buffered.end(i) - video.buffered.start(i);
    if (buffered > 0) task.progress(buffered, video.duration);
  };
  update();
  video.addEventListener("progress", update);
  cleanup(() => {
    video.removeEventListener("progress", update);
    task.finish();
  });
});
function activate() {
  if (!manual.value) return finish();
  const op = status.value === "blocked" ? "play" : "retry";
  slow.value = false;
  status.value = "waiting";
  command(op);
}
watchPostEffect((cleanup) => {
  if (props.inactive) return;
  const key = (e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      e.repeat ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      document.querySelector(".overlay, dialog[open]")
    )
      return;
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    } else if (!(e.target instanceof HTMLButtonElement) && (e.key === " " || e.key === "Enter")) {
      e.preventDefault();
      activate();
    }
  };
  window.addEventListener("keydown", key);
  cleanup(() => window.removeEventListener("keydown", key));
});
let touch:
  | {
      id: number;
      x: number;
      y: number;
      at: number;
      button: Element | null;
      width: number;
      height: number;
      cancelled: boolean;
    }
  | undefined;
const track = (e: PointerEvent) => {
  const p = touch;
  if (!p || p.id !== e.pointerId) return;
  if (
    e.type === "pointercancel" ||
    e.timeStamp - p.at >= 600 ||
    Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10
  )
    p.cancelled = true;
};
const skip = (e: MouseEvent) => {
  e.stopPropagation();
  const p = touch,
    stage = (e.currentTarget as HTMLElement).closest<HTMLElement>(".stage");
  if (stage && p && e.detail) guardSkipRepeat(stage, p.x, p.y, e.timeStamp);
  finish();
};

function down(e: PointerEvent) {
  if (!e.isPrimary) {
    if (touch) touch.cancelled = true;
    return;
  }
  touch =
    e.pointerType === "touch"
      ? {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          at: e.timeStamp,
          width: innerWidth,
          height: innerHeight,
          button: (e.target as Element).closest("button"),
          cancelled: false,
        }
      : undefined;
}
function capture(e: MouseEvent) {
  const p = touch;
  if (!p || !e.detail) return;
  // A finger held during a source change, rotation or retry prompt must
  // not be treated as an intentional skip on a different control.
  if (
    p.cancelled ||
    innerWidth !== p.width ||
    innerHeight !== p.height ||
    p.button !== (e.target as Element).closest("button")
  ) {
    e.preventDefault();
    e.stopPropagation();
  }
}
</script>

<template>
  <div
    :hidden="inactive"
    :class="inactive ? undefined : 'videohole'"
    @click="!inactive && (manual ? activate() : skip($event))"
    @pointerdown="down"
    @pointermove="track"
    @pointercancel="track"
    @pointerup="track"
    @click.capture="capture"
  >
    <video ref="player" playsinline preload="auto" />
    <template v-if="!inactive">
      <div v-if="manual" class="movie-actions" @click.stop>
        <p role="status">
          {{
            status === "blocked"
              ? "浏览器暂停了自动播放"
              : status === "failed"
                ? "影片载入失败，请检查网络或视频格式"
                : "影片缓冲时间较长"
          }}
        </p>
        <button @click="activate">{{ status === "blocked" ? "播放影片" : "重试播放" }}</button>
        <button @click="skip">跳过影片</button>
      </div>
      <button v-else class="mvhint" @click="skip">点击跳过影片</button>
    </template>
  </div>
</template>
