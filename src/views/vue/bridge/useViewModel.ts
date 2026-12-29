import { shallowRef, onScopeDispose } from "vue";
import type { Binding } from "../../../engine/vm/common";
export function useViewModel<M, A>(binding: Binding<M, A>) {
  const state = shallowRef<Readonly<M>>(binding.read());
  const refresh = () => {
    state.value = binding.read();
  };
  onScopeDispose(binding.subscribe(refresh));
  refresh();
  return { state, dispatch: binding.send };
}
