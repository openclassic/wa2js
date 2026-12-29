import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onErrorCaptured,
  shallowRef,
  watch,
  type InjectionKey,
} from "vue";
import type { AppShell, AppVM, OptionsAction, Binding } from "../../../engine";
import type GameView from "../components/GameView.vue";
import { useViewModel } from "./useViewModel";
export const shellKey: InjectionKey<AppShell> = Symbol("app");
export const useShell = () => inject(shellKey)!;
export function useRoot() {
  const shell = useShell();
  const { state, dispatch: send } = useViewModel(shell.root);
  const options = (action: OptionsAction) => send({ type: "options", action });
  return { state, send, options, shell };
}
export function useApp() {
  const { shell, state, send, options } = useRoot();
  const game = shallowRef<InstanceType<typeof GameView>>();
  let trigger: HTMLElement | null = null;
  function openOverlay(name: NonNullable<AppVM["overlay"]>) {
    trigger = document.activeElement as HTMLElement | null;
    send({ type: "open", name });
  }
  function closeOverlay() {
    send({ type: "close" });
    const owner = state.value.start;
    nextTick(() => {
      if (state.value.overlay || state.value.start !== owner) return;
      if (trigger?.isConnected) trigger.focus();
      else document.querySelector<HTMLButtonElement>('.title-item[aria-label="回想"]')?.focus();
    });
  }
  onErrorCaptured((err) => {
    if (!state.value.start || state.value.failed) return;
    console.error(err);
    send({ type: "failed" });
    return false;
  });
  watch(
    () => state.value.bootError,
    (error, _, cleanup) => {
      if (!error) return;
      const timer = setTimeout(() => {
        if (navigator.onLine !== false) shell.onHost({ type: "online" });
      }, 4000);
      cleanup(() => clearTimeout(timer));
    },
  );
  void shell.boot();
  onBeforeUnmount(shell.dispose);
  return {
    state,
    send,
    options,
    game,
    openOverlay,
    closeOverlay,
    begin: (scene: string) => send({ type: "begin", scene }),
    exit: () => send({ type: "exit" }),
    reload: () => window.location.reload(),
  };
}
export function fields<M extends object, A>(binding: Binding<M, A>) {
  const { state, dispatch } = useViewModel(binding);
  function field<K extends keyof M>(key: K, action?: (value: M[K]) => A) {
    return computed<M[K]>({
      get: () => state.value[key],
      set: (value: M[K]) => {
        if (action) dispatch(action(value));
      },
    });
  }
  return { field, dispatch };
}
