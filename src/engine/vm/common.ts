export interface Binding<M, A> {
  read(): Readonly<M>;
  subscribe(listener: () => void): () => void;
  send(action: A): void | boolean;
}

export function snapshot<M>(initial: M) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => value as Readonly<M>,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    update(patch: Partial<M>) {
      value = { ...value, ...patch };
      listeners.forEach((fn) => fn());
    },
  };
}
