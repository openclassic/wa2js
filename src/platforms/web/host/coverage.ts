// Dialogs can be owned by the shell outside the play view.
export function watchCoverage(change: (blocked: boolean) => void) {
  let blocked: boolean | undefined;
  let parked = false;
  const sync = () => {
    const next =
      parked || document.hidden || !!document.querySelector(".overlay,dialog[open],.topbar:focus-within");
    if (next !== blocked) change((blocked = next));
  };
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (r) =>
          r.type === "attributes" ||
          [...r.addedNodes, ...r.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(".overlay,dialog,.topbar") || node.querySelector(".overlay,dialog,.topbar")),
          ),
      )
    )
      sync();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["open"] });
  const events = new AbortController();
  const { signal } = events;
  for (const key of ["focusin", "focusout", "visibilitychange"])
    document.addEventListener(key, sync, { signal });
  window.addEventListener(
    "pagehide",
    () => {
      parked = true;
      sync();
    },
    { signal },
  );
  window.addEventListener(
    "pageshow",
    () => {
      parked = false;
      sync();
    },
    { signal },
  );
  sync();
  return () => {
    events.abort();
    observer.disconnect();
  };
}
