import { playHost } from "./views/vue/bridge/usePlaySurface";
import { createWebHost } from "./platforms/web/host/createWebHost";
import { createApp } from "vue";
import App from "./views/vue/App.vue";
import { createApp as createEngine } from "./engine";
import { shellKey } from "./views/vue/bridge/app";
import { installBrowserBack } from "./platforms/web/input/browserBack";
import { reloadInputPrefs } from "./platforms/web/input/input";
import { installHostBridge } from "./platforms/web/storage/hostBridge";
import { ensurePackServiceWorker } from "./platforms/web/assets/packReader";
import "./views/vue/styles/styles.css";
import "./views/vue/styles/system.css";

installBrowserBack();

async function boot() {
  if (
    typeof __PACK_MODE__ !== "undefined" &&
    __PACK_MODE__ &&
    !(typeof __EXTERNAL_SW__ !== "undefined" && __EXTERNAL_SW__)
  ) {
    if (!(await ensurePackServiceWorker())) {
      const message = document.createElement("div");
      message.className = "load-row";
      message.setAttribute("role", "alert");
      message.textContent = "资源包初始化失败，请检查网络和浏览器的 Service Worker 支持。";
      const retry = document.createElement("button");
      retry.textContent = "重试";
      retry.onclick = () => location.reload();
      message.append(retry);
      document.getElementById("root")!.replaceChildren(message);
      return;
    }
  }
  installHostBridge();
  if (typeof window.__WA2_BEFORE_BOOT__ === "function") {
    try {
      await window.__WA2_BEFORE_BOOT__();
    } catch (err) {
      console.error("Pre-boot hook failed:", err);
    }
  }
  reloadInputPrefs();
  const app = createApp(App);
  const host = createWebHost();
  const shell = createEngine(host);
  app.provide(shellKey, shell);
  app.provide(playHost, host.surface);
  // Native autofocus only runs on the first document load, not on reopened panels.
  app.directive("focus", {
    mounted(el: HTMLElement, { value }) {
      if (value !== false) el.focus();
    },
  });
  app.mount("#root");
}

void boot();
