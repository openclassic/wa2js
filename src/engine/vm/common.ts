export interface Binding<M, A> {
  read(): Readonly<M>;
  subscribe(listener: () => void): () => void;
  send(action: A): void | boolean;
}
