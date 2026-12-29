// Compile Vue SFCs with their client render function in the Node test worker.
export default {
  name: "vue-client",
  viteEnvironment: "client",
  setup: () => ({ teardown() {} }),
};
