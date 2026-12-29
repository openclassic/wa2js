import {
  provide,
  inject,
  shallowRef,
  ref,
  computed,
  onMounted,
  onBeforeUnmount,
  watch,
  type InjectionKey,
} from "vue";
import type ReadingLayer from "../components/ReadingLayer.vue";
import { DPR, type createWebHost, type PlayProps } from "../../../platforms/web/host/createWebHost";
import { usePortrait } from "./portrait";
import { useAutoRead } from "./useAutoRead";
import { useViewModel } from "./useViewModel";
import { readingKey } from "./useReadingLayout";
import { storyKey } from "./useMovieSurface";
export { staleMessage } from "../../../engine/app/sessionProgress";
export type { PlayProps };
export const playHost: InjectionKey<typeof createWebHost> = Symbol("play");
export function usePlaySurface(props: PlayProps) {
  const canvasRef = shallowRef<HTMLCanvasElement | null>(null);
  const readingRef = shallowRef<InstanceType<typeof ReadingLayer> | null>(null);
  const isFs = ref(false);
  const host = inject(playHost)!(props, {
    canvas: () => canvasRef.value,
    reading: () => readingRef.value,
    fullscreen: (v) => (isFs.value = v),
    sample: () => sample(),
  });
  const { state, dispatch } = useViewModel(host.binding);
  provide(readingKey, host.reading);
  provide(storyKey, host);
  const {
    sample,
    field,
    active: portrait,
  } = usePortrait(
    canvasRef,
    () => !state.value.hidden && state.value.scene < "5000" && !state.value.movie?.active,
  );
  useAutoRead(() => state.value.wakeLockWanted);
  watch(() => props.settings, host.settings);
  onMounted(host.mount);
  onBeforeUnmount(host.dispose);
  const menuEntry = computed(() => (state.value.panel === "history" ? null : state.value.panel));
  return {
    state,
    dispatch,
    canvasRef,
    readingRef,
    isFs,
    portrait,
    field,
    menuEntry,
    DPR,
    reload: host.reload,
  };
}
