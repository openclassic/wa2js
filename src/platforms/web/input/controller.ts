import type { PadChoiceState } from "../../../engine/input/gamepadCore";
import type { ControlsAction } from "../../../engine/vm/controls";
import {
  acceptRepeat,
  releasePad,
  routePad,
  routeDirection,
  routeContext,
} from "../../../engine/input/routeInput";
import { wheelGesture } from "../../../engine/input/gesturesCore";
import {
  gridMove,
  isDirection,
  padPrompt,
  promptMode,
  padSampler,
  spatialMove,
  supportsPad,
  type Command,
  type Direction,
  type GameAction,
  type HoldSource,
  type Reader,
} from "../../../engine";
import { dismiss, topLayer } from "./browserBack";
import { controlsIn } from "./focus";
import { getInputPrefs } from "./input";

// The poller outlives keyed game views. Never re-arm a held button on a
// scene change, or retain the previous session after returning to title.
let player: { reader: Reader; pad: PadChoiceState; dispatch: (action: GameAction) => void } | undefined;
let timer: number | undefined;
function release(source?: HoldSource) {
  if (typeof source !== "number") window.clearTimeout(timer);
  if (player?.reader.heldSkip !== undefined) player.dispatch({ type: "stopHeldSkip", source });
}
export function bindController(reader: Reader, dispatch: (action: GameAction) => void) {
  release();
  player = { reader, dispatch, pad: {} };
  return () => {
    if (player?.reader === reader) {
      release();
      player = undefined;
    }
  };
}

function listenForPad(
  noPads: () => void,
  refreshHint: () => void,
  perform: (command: Command, repeat: boolean, index: number) => void,
) {
  if (!navigator.getGamepads) return () => {};
  const samplers = new Map<number, ReturnType<typeof padSampler>>();
  let frame = 0;
  let previous = 0;
  function read(now: number) {
    const dt = Math.min(100, now - previous);
    previous = now;
    frame = 0;
    if (document.hidden || !document.hasFocus()) return;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      if (typeof player?.reader.heldSkip === "number") release();
      noPads();
      return; // Gamepad permission may be disabled in an embedded player.
    }
    let action;
    const owner = player?.reader.heldSkip;
    if (typeof owner === "number") {
      const pad = pads[owner];
      if (releasePad(pad, !!player?.reader.choices.length || !!currentLayer())) release(owner);
    }
    for (const index of samplers.keys()) if (!supportsPad(pads[index])) samplers.delete(index);
    for (const pad of pads) {
      if (!supportsPad(pad)) continue;
      const sample = samplers.get(pad.index) ?? padSampler();
      samplers.set(pad.index, sample);
      // Sample every connection, but never perform two actions in one frame.
      const input = sample(pad, now);
      if (input) action ??= { ...input, index: pad.index };
      const axis = pad.axes[3] ?? 0;
      if (Math.abs(axis) > 0.32 && !input) {
        const pane =
          currentLayer()?.querySelector(
            ".controls-scroll,.settings-scroll,.save-scroll,.album-scroll,.backlog,.panel:not(:has(.controls-scroll,.settings-scroll,.save-scroll,.backlog))",
          ) ?? (!currentLayer() ? document.querySelector(".dialogue-body") : null);
        if (pane) pane.scrollTop += (axis * pane.clientHeight * dt) / 1000;
      }
    }
    if (action) perform(action.command, action.repeat, action.index);
    if (!samplers.size) return noPads();
    refreshHint();
    frame = requestAnimationFrame(read);
  }
  const reset = (event?: Event) => {
    if (event?.type === "gamepaddisconnected") {
      const index = (event as GamepadEvent).gamepad?.index;
      if (index !== undefined) {
        release(index);
        samplers.delete(index);
        if (!samplers.size) noPads();
      }
    } else if (event?.type !== "gamepadconnected") {
      release();
      samplers.clear();
    }
    cancelAnimationFrame(frame);
    frame = 0;
    if (document.hidden || event?.type === "blur" || event?.type === "pagehide") return;
    if (event?.type === "gamepaddisconnected" && !samplers.size) return;
    // Probe synchronously on attach/focus for pads already connected.
    // Only read() with a supported pad may arm the polling loop.
    read(performance.now());
  };
  const events = ["gamepadconnected", "gamepaddisconnected", "blur", "focus", "pagehide", "pageshow"];
  reset();
  for (const name of events) window.addEventListener(name, reset);
  document.addEventListener("visibilitychange", reset);
  return () => {
    cancelAnimationFrame(frame);
    for (const name of events) window.removeEventListener(name, reset);
    document.removeEventListener("visibilitychange", reset);
  };
}

const directions: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

function currentLayer() {
  return (
    topLayer() ??
    document.activeElement?.closest<HTMLElement>(".topbar:not([hidden]),.notices") ??
    document.querySelector<HTMLElement>(".title-wrap .menu")
  );
}

function focus(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function adjust(el: HTMLElement, delta: number) {
  if (el instanceof HTMLSelectElement && el.length) {
    el.selectedIndex = Math.max(0, Math.min(el.length - 1, el.selectedIndex + delta));
  } else if (el instanceof HTMLInputElement && el.type === "range") {
    if (delta < 0) el.stepDown();
    else el.stepUp();
  } else return false;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function switchTab(layer: HTMLElement, delta: number) {
  // The library's chapter selector is nested inside its Journey tab.
  const group =
    layer.querySelector<HTMLElement>("[data-pad-tabs]:focus-within") ??
    layer.querySelector<HTMLElement>("select[data-pad-tabs]") ??
    layer.querySelector<HTMLElement>("[data-pad-tabs]");
  if (!group) return;
  if (group instanceof HTMLSelectElement) {
    focus(group);
    adjust(group, delta);
    return;
  }
  const tabs = controlsIn(group).filter((el) => el.matches("[aria-pressed],[role=tab]"));
  const index = tabs.findIndex((el) => el.matches("[aria-pressed=true],[aria-selected=true]"));
  const next = tabs[index + delta];
  if (index >= 0 && next) {
    focus(next);
    next.click();
  }
}
let column: number | undefined, last: HTMLElement | undefined;
let draft: { el: HTMLSelectElement; index: number } | undefined;
function finishEdit(commit: boolean) {
  if (!draft) return;
  const { el, index } = draft;
  draft = undefined;
  delete el.dataset.editing;
  if (!commit) el.selectedIndex = index;
  else if (index !== el.selectedIndex) el.dispatchEvent(new Event("change", { bubbles: true }));
}
function moveFocus(layer: HTMLElement, dir: Direction, pad = false) {
  const active = document.activeElement;
  const sideways = dir === "left" || dir === "right",
    delta = dir === "left" ? -1 : 1;
  if (pad && active instanceof HTMLSelectElement && draft?.el === active) {
    if (sideways) {
      active.selectedIndex = Math.max(0, Math.min(active.length - 1, active.selectedIndex + delta));
      return true;
    }
    finishEdit(true);
  }
  if (pad && sideways && active instanceof HTMLInputElement && active.type === "range")
    return adjust(active, delta);
  const title = layer.matches(".menu");
  const nodes = controlsIn(title ? layer.parentElement! : layer).filter(
    (el) => !el.matches("iframe,.save-more"),
  );
  const tiles = nodes.map((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return {
      left,
      top,
      width,
      height,
      el,
      group: el.closest("[data-grid],[data-pad-tabs],.title-tools,.album-group,.reading-pair"),
    };
  });
  const origin = tiles.find(
    (t) => t.el === active || (active?.matches(".save-more") && active.parentElement === t.el.parentElement),
  );
  if (!origin) {
    const initial =
      nodes.find((el) => el.matches(".title-item,[autofocus],[aria-selected=true]")) ?? nodes[0];
    if (initial) focus(initial);
    return !!initial;
  }
  const { group, el } = origin;
  if (last !== el || sideways) column = undefined;
  const grid = group?.matches("[data-grid]");
  if (grid && !sideways) column ??= origin.left + origin.width / 2;
  const peers = tiles.filter((t) => t.group === group);
  let target = grid
    ? gridMove(peers, origin, dir, column)
    : group && sideways
      ? spatialMove(peers, origin, dir)
      : undefined;
  if (!target && !(grid && sideways) && !(group?.matches("[role=tablist]") && sideways)) {
    target = spatialMove(
      tiles.filter((t) => !grid || t.group !== group),
      origin,
      dir,
    );
  }
  if (title) {
    const tools = tiles.filter((t) => t.group?.matches(".title-tools"));
    const items = tiles.filter((t) => t.el.matches(".title-item"));
    if (dir === "left" && !group) target = tools[tools.length - 1];
    if (dir === "right" && el === tools[tools.length - 1]?.el) target = items[items.length - 1];
    if (dir === "down" && el === items[items.length - 1]?.el) target = tools[0];
    if (dir === "up" && group) target = items[items.length - 1];
  }
  if (!target) return false;
  if (target.group !== group) column = undefined;
  last = target.el;
  focus(last);
  if (sideways && last.matches("[role=tab]")) last.click();
  return true;
}

function pageLayer(layer: HTMLElement, delta: number) {
  if (layer.querySelector(".save-pages")) {
    layer.querySelector<HTMLElement>(delta < 0 ? "[data-pad-prev]" : "[data-pad-next]")?.click();
    return;
  }
  if (layer.matches(".backlog-overlay")) {
    layer.dispatchEvent(new CustomEvent("pad-page", { detail: delta }));
    return;
  }
  const pane =
    layer.querySelector("iframe")?.contentDocument?.scrollingElement ??
    layer.querySelector(".controls-scroll, .settings-scroll, .input-scroll, .save-scroll, .album-scroll") ??
    layer.querySelector(".panel");
  if (pane) pane.scrollTop += delta * pane.clientHeight * 0.8;
}

function navigate(layer: HTMLElement, command: Command) {
  const el = document.activeElement;
  const title = layer.matches(".menu");
  if (draft && draft.el !== el) finishEdit(false);
  if (command === "cancel" && draft) return finishEdit(false);
  if (layer.matches(".topbar,.notices")) {
    if (command === "menu") {
      release();
      player?.dispatch({ type: "openPanel", panel: "menu" });
      return;
    }
    const rail = layer.dataset.layout === "rail",
      fold = layer.dataset.layout === "fold";
    if (command === "cancel" || command === (rail ? "left" : fold ? "down" : "up")) {
      layer.querySelector<HTMLElement>("[aria-expanded=true]")?.click();
      if (el instanceof HTMLElement) el.blur();
      return;
    }
    if (command === "right" && layer.matches(".notices")) {
      document.querySelector<HTMLElement>(".topbar [data-tool=menu]")?.focus();
      return;
    }
    if (command === "left" && !rail && el === controlsIn(layer)[0]) {
      document.querySelector<HTMLElement>(".notices button")?.focus();
      return;
    }
  }
  if (command === "log") {
    el?.closest(".save-row,.history-line")?.querySelector<HTMLElement>(".save-more,.rewind")?.click();
    layer.querySelector<HTMLElement>("[data-stop]")?.click();
    return;
  }
  if (command === "hide" && layer.matches(".backlog-overlay")) {
    layer.dispatchEvent(new Event("pad-tools"));
    return;
  }
  const delta = ["left", "up", "auto", "pageUp"].includes(command) ? -1 : 1;
  if (command === "cancel" || command === "menu") {
    if (!title) dismiss(layer);
  } else if (command === "confirm") {
    if (
      el instanceof HTMLElement &&
      (layer.contains(el) || (title && el.matches(".startup-link"))) &&
      !el.matches(":disabled,[aria-disabled=true]")
    ) {
      if (el instanceof HTMLSelectElement) {
        if (draft) finishEdit(true);
        else {
          draft = { el, index: el.selectedIndex };
          el.dataset.editing = "true";
        }
      } else el.click();
    } else if (layer.matches(".videohole")) dismiss(layer);
    else {
      moveFocus(layer, "down", true);
    }
  } else if (command === "auto" || command === "skip") {
    switchTab(layer, delta);
  } else if (layer.matches(".album-photo") && ["left", "right", "pageUp", "pageDown"].includes(command)) {
    layer.querySelector<HTMLElement>(delta < 0 ? "[data-pad-prev]" : "[data-pad-next]")?.click();
  } else if (
    command === "pageUp" ||
    command === "pageDown" ||
    (isDirection(command) && layer.matches(".controls-guide"))
  ) {
    pageLayer(layer, delta);
  } else if (isDirection(command)) moveFocus(layer, command, true);
}

// Physical reading arrows retain their original non-selecting semantics.
function readingDirection(direction: Direction) {
  if (!player) return false;
  const action = routeDirection(player.reader, direction);
  if (!action) return false;
  player.dispatch(action);
  return true;
}

export function installControls(openGuide: () => void, send: (action: ControlsAction) => void = () => {}) {
  function guideKey() {
    const layer = currentLayer();
    if (layer?.classList.contains("controls-guide")) {
      (layer as HTMLDialogElement).close();
    } else if (!layer || layer.matches(".menu, .menu-overlay")) {
      openGuide();
    }
  }

  // A direction that opens a panel or advances onto a choice is consumed.
  let repeatTarget: HTMLElement | Reader["choices"] | null = null;
  const hint = document.createElement("div");
  hint.className = "pad-hint";
  document.body.append(hint);
  let hintFrame = 0;
  let previousMode = promptMode(player?.reader);
  const stopPad = listenForPad(
    () => {
      send({ type: "connected", active: false });
      clearPad();
    },
    () => {
      send({ type: "connected", active: true });
      refreshHint();
    },
    (command, repeat, index) => {
      send({ type: "device", device: "gamepad" });
      if (command !== "skip") release();
      showHint();
      document.body.classList.add("using-pad");
      const layer = currentLayer();
      const target = layer ?? (player?.reader.choices.length ? player.reader.choices : null);
      if (!acceptRepeat(repeat, target, repeatTarget)) return;
      repeatTarget = isDirection(command) ? target : null;
      if (command === "help") return guideKey();
      if (layer) {
        if (
          layer.matches(".menu") &&
          !isDirection(command) &&
          !document.activeElement?.matches(".menu button, .startup-link")
        )
          moveFocus(layer, "down", true);
        return navigate(layer, command);
      }
      if (!player) return;
      const actions = player.reader.movie ? document.querySelector<HTMLElement>(".movie-actions") : null;
      const action = routePad(player.reader, command, index, !!actions, player.pad);
      if (action === "toolbar") {
        const bar = document.querySelector<HTMLElement>(".topbar:not([hidden])");
        bar?.querySelector<HTMLElement>("[aria-expanded=false]")?.click();
        queueMicrotask(() => bar?.querySelector<HTMLElement>("[data-tool=menu]")?.focus());
        return;
      }
      if (action === "movieFocus") {
        if (actions && isDirection(command)) moveFocus(actions, command, true);
        return;
      }
      if (action === "movieConfirm") {
        const el = document.activeElement;
        if (el instanceof HTMLButtonElement && actions?.contains(el)) el.click();
        else actions?.querySelector<HTMLButtonElement>("button")?.click();
        return;
      }
      if (action) player.dispatch(action);
    },
  );

  function refreshHint() {
    const mode = promptMode(player?.reader);
    if (mode !== previousMode && document.body.classList.contains("using-pad")) showHint();
    previousMode = mode;
  }
  function clearPad() {
    cancelAnimationFrame(hintFrame);
    document.body.classList.remove("using-pad");
    hint.textContent = "";
    repeatTarget = null;
    finishEdit(false);
  }
  function showHint() {
    cancelAnimationFrame(hintFrame);
    hintFrame = requestAnimationFrame(() => {
      const reader = player?.reader;
      const el = document.activeElement;
      const layer = currentLayer();
      const label =
        el?.getAttribute("aria-label") ||
        (el instanceof HTMLSelectElement
          ? el.labels?.[0]?.firstChild?.textContent?.trim() || "修改"
          : el?.textContent?.trim().slice(0, 10));
      hint.textContent = padPrompt(getInputPrefs().prompts, {
        device: "gamepad",
        mode: promptMode(reader),
        movieAction: reader?.movie
          ? document.querySelector(".movie-actions button")?.textContent?.trim()
          : undefined,
        overlay: layer
          ? {
              title: layer.matches(".menu"),
              editing: !!draft,
              label: el && layer.contains(el) ? label : undefined,
              more: !!el?.closest(".save-row")?.querySelector(".save-more"),
              pages: !!layer.querySelector(".save-pages"),
            }
          : undefined,
      });
      const target = topLayer();
      (target instanceof HTMLDialogElement ? target : document.body).append(hint);
    });
  }
  function keyboard(event: KeyboardEvent) {
    send({ type: "device", device: "keyboard" });
    clearPad();
    if (event.key !== "Control" || event.altKey || event.metaKey || event.shiftKey) release();
    if (
      event.key === "Control" &&
      !event.repeat &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.isComposing &&
      !currentLayer() &&
      player
    ) {
      const original = player;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (player === original && !currentLayer())
          player.dispatch({ type: "startHeldSkip", source: "ctrl" });
      }, 180);
    }
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const el = event.target;
    const layer = currentLayer();
    const arrow = directions[event.key];
    const editable =
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLInputElement && !["checkbox", "range"].includes(el.type));
    if (editable && event.key !== "Escape") return;
    if (layer instanceof HTMLDialogElement && event.key === "Escape") {
      event.stopImmediatePropagation();
      event.preventDefault();
      if (!event.repeat) dismiss(layer);
      return;
    }
    if ((event.key === "Home" || event.key === "End") && el instanceof HTMLElement) {
      const group = el.closest<HTMLElement>("[role=tablist],[data-grid]");
      if (group) {
        event.preventDefault();
        const options = controlsIn(group).filter((n) => !n.matches(".save-more"));
        const target = options[event.key === "Home" ? 0 : options.length - 1];
        target?.focus();
        if (target?.matches("[role=tab]")) target.click();
        return;
      }
    }
    if (event.repeat && (arrow || [" ", "Enter", "Escape", "F1"].includes(event.key))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "F1" || event.key === "?") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) guideKey();
    } else if (layer?.classList.contains("controls-guide")) {
      // Clicking the header or panel padding can leave focus outside the scrollable body.
      if (
        !(el instanceof Element && el.closest(".controls-scroll")) &&
        /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/.test(event.key)
      )
        layer.querySelector<HTMLElement>(".controls-scroll")?.focus({ preventScroll: true });
      if (!["Tab", "Enter", " "].includes(event.key)) event.stopPropagation();
    } else if (layer && arrow && !layer.classList.contains("album-photo")) {
      if (el instanceof HTMLInputElement && el.type === "range" && ["left", "right"].includes(arrow)) return;
      if (moveFocus(layer, arrow)) event.preventDefault();
      event.stopPropagation();
    } else if (
      !layer &&
      arrow &&
      !event.defaultPrevented &&
      !event.shiftKey &&
      el instanceof HTMLElement &&
      !el.isContentEditable &&
      !el.matches("input,textarea,select") &&
      readingDirection(arrow)
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  const down = ({ pointerType }: PointerEvent) => {
    send({
      type: "device",
      device: pointerType === "touch" || pointerType === "pen" ? pointerType : "mouse",
    });
    column = undefined;
    clearPad();
    release();
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === "Control") release("ctrl");
  };
  const cancel = () => release();
  function context(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 2 ||
      !(event.target instanceof Element) ||
      event.target.closest("input,textarea,select,[contenteditable]")
    )
      return;
    const layer = currentLayer();
    if (layer?.matches(".backlog-overlay")) {
      event.preventDefault();
      dismiss(layer);
    } else if (!layer && player && event.target.closest(".reading-layer")) {
      event.preventDefault();
      release();
      player.dispatch(routeContext(player.reader, getInputPrefs().rightClick));
    }
  }
  const gesture = wheelGesture();
  function wheel(event: WheelEvent) {
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    const target = event.target;
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.defaultPrevented ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      !(target instanceof Element) ||
      !target.closest(".reading-layer:not(.hidden-dialogue,[data-zoomed])") ||
      target.closest("button") ||
      currentLayer() ||
      player?.reader.choices.length
    ) {
      gesture(event.timeStamp, delta, true);
      return;
    }
    const scroll = target.closest(".dialogue-body");
    if (
      scroll &&
      (delta < 0 ? scroll.scrollTop > 1 : scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 1)
    ) {
      gesture(event.timeStamp, delta, true);
      return;
    }
    event.preventDefault();
    const action = gesture(event.timeStamp, delta, false);
    if (action) {
      release();
      player?.dispatch(action);
    }
  }
  window.addEventListener("keyup", up, true);
  window.addEventListener("pagehide", cancel);
  window.addEventListener("blur", cancel);
  document.addEventListener("visibilitychange", cancel);
  window.addEventListener("keydown", keyboard, true);
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("contextmenu", context);
  window.addEventListener("wheel", wheel, { passive: false });
  return () => {
    stopPad();
    release();
    hint.remove();
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("pagehide", cancel);
    window.removeEventListener("blur", cancel);
    document.removeEventListener("visibilitychange", cancel);
    clearPad();
    window.removeEventListener("keydown", keyboard, true);
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("contextmenu", context);
    window.removeEventListener("wheel", wheel);
  };
}
