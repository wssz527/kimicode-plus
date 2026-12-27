import styles from "../styles/translation.css";
import { createBlockScheduler } from "../state/blocks.js";
import { translationSignature } from "../state/settings.js";

const KCT_DISPOSE_KEY = "__ekdpKctDispose";
const COPY_LABEL = "复制译文";
const COPY_RESET_MS = 2000;
export function decorateThinking(ctx, engine, blocks, popover, scheduler) {
  const { schedule, cancel, requestTranslation } = scheduler;
  return ctx.ui.decorate("thinking", (block, info) => {
    const prevDispose = block[KCT_DISPOSE_KEY];
    if (typeof prevDispose === "function") {
      try {
        prevDispose();
      } catch {}
    }
    const enhanced = block.matches("[data-ekdp-thinking]");
    const head = enhanced ? block.querySelector("summary") : block.querySelector("button.think-head");
    const body = translationBody(block, enhanced);
    if (!head || !body) return;
    const root = block.getRootNode();
    if (enhanced) injectStyles(root);

    const bar = document.createElement("div");
    bar.className = "ekdp-kct-bar";
    bar.dataset.ekdpOwned = "1";

    const status = toolbarButton("", "", "ekdp-kct-status");
    status.setAttribute("aria-live", "polite");
    status.disabled = true;

    const copy = toolbarButton(COPY_LABEL, COPY_LABEL, "ekdp-kct-copy");
    copy.hidden = true;
    const toggle = toolbarButton("翻译", "翻译这段思考");
    toggle.setAttribute("aria-pressed", "false");
    const settings = toolbarButton("设置", "翻译设置");
    settings.setAttribute("aria-haspopup", "dialog");
    settings.setAttribute("aria-expanded", "false");

    const destination = document.createElement("span");
    destination.className = "ekdp-kct-destination";
    destination.hidden = true;
    const copyNote = document.createElement("span");
    copyNote.className = "ekdp-kct-copy-note";
    copyNote.setAttribute("role", "status");
    copyNote.setAttribute("aria-live", "polite");
    copyNote.hidden = true;
    bar.append(status, destination, copy, toggle, settings, copyNote);
    head.after(bar);

    const state = {
      block,
      body,
      bar,
      enhanced,
      root,
      status,
      destination,
      copy,
      copyNote,
      toggle,
      info,
      rawTextWrappers: [],
      source: "",
      translatedSource: "",
      translatedPrefix: "",
      completedSource: "",
      completedPrefix: "",
      // 上次失败的原文与配置签名；相同前缀在同配置下不再自动重试，避免 429 时的重试风暴。
      failedSource: "",
      failedSignature: "",
      view: "original",
      rendered: false,
      running: false,
      done: false,
      requested: false,
      preferOriginal: false,
      skipped: false,
      generation: 0,
      timer: 0,
      timerDue: 0,
      timerForce: false,
      streamSince: 0,
      copyTimer: 0,
      copySeq: 0,
      copyFeedback: "",
      disposed: false,
      // 译文是用哪一组设置产生的；设置变化后与之比较以决定是否重译。
      signature: translationSignature(engine.settings),
    };
    blocks.add(state);
    bar.hidden = !info.open;

    copy.addEventListener("click", () => copyTranslation(state));
    toggle.addEventListener("click", () => {
      if (state.rendered) {
        state.preferOriginal = state.view === "translated";
        setView(state, state.view === "original" ? "translated" : "original");
        return;
      }
      if (state.running) return;
      requestTranslation(state);
    });
    status.addEventListener("click", () => {
      if (status.dataset.state !== "error") return;
      if (state.openCredentialSettings) {
        if (ctx.ui.openSettings) void ctx.ui.openSettings("plugins-ekd").catch(() => popover.toggle(settings, enhanced));
        else popover.toggle(settings, enhanced);
      } else requestTranslation(state);
    });
    settings.addEventListener("click", () => popover.toggle(settings, enhanced));

    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      state.disposed = true;
      resetCopyFeedback(state, true);
      if (block[KCT_DISPOSE_KEY] === dispose) {
        delete block[KCT_DISPOSE_KEY];
      }
      cancel(state);
      blocks.delete(state);
      revealOriginal(state);
      popover.closeFor(settings);
      if (state.enhanced) removeStyles(state.root);
      bar.remove();
      const node = state.body.querySelector(".ekdp-kct-translated");
      node?.remove();
      state.block.removeAttribute("data-ekdp-kct-view");
    };
    Object.defineProperty(block, KCT_DISPOSE_KEY, {
      value: dispose,
      configurable: true,
      writable: true,
    });

    schedule(state, false);

    return {
      update(next) {
        if (disposed) return;
        state.info = next;
        bar.hidden = !next.open;
        if (!next.open) {
          popover.closeFor(settings);
          resetCopyFeedback(state, true);
        }
        syncCopyButton(state);
        schedule(state, false);
      },
      dispose,
    };
  }, { includeEnhanced: true });
}
function revealOriginal(state) {
  for (const node of state.body.querySelectorAll("[data-ekdp-kct-hidden]")) node.removeAttribute("data-ekdp-kct-hidden");
  for (const wrapper of state.rawTextWrappers.splice(0)) wrapper.replaceWith(...wrapper.childNodes);
}

function readTranslatedText(state) {
  // Only the exact string handed to render is eligible. The host owns the rest of the DOM.
  return state.rendered && !state.skipped && state.copyText?.trim() ? state.copyText : "";
}

function copyErrorHint(state) {
  return state.view === "translated" ? "复制失败，请手动选择译文" : "复制失败，请切到译文后手动选择";
}

function resetCopyFeedback(state, cancelPending = false) {
  if (state.copyTimer) {
    clearTimeout(state.copyTimer);
    state.copyTimer = 0;
  }
  if (cancelPending) state.copySeq = (state.copySeq ?? 0) + 1;
  state.copyFeedback = "";
  if (state.copy) {
    state.copy.textContent = COPY_LABEL;
    state.copy.title = COPY_LABEL;
    state.copy.setAttribute("aria-label", COPY_LABEL);
    delete state.copy.dataset.state;
  }
  if (state.copyNote) {
    state.copyNote.textContent = "";
    state.copyNote.hidden = true;
  }
}

function showCopyResult(state, kind, message = "") {
  if (state.disposed || !state.copy) return;
  if (state.copyTimer) {
    clearTimeout(state.copyTimer);
    state.copyTimer = 0;
  }
  state.copyFeedback = kind;
  state.copy.dataset.state = kind;
  if (kind === "copied") {
    state.copy.textContent = "已复制";
    state.copy.title = "已复制译文";
    state.copy.setAttribute("aria-label", "已复制译文");
    if (state.copyNote) {
      state.copyNote.textContent = "";
      state.copyNote.hidden = true;
    }
    state.copyTimer = setTimeout(() => {
      state.copyTimer = 0;
      if (!state.disposed && state.copyFeedback === "copied") resetCopyFeedback(state);
    }, COPY_RESET_MS);
    return;
  }
  const hint = message || copyErrorHint(state);
  state.copy.textContent = "复制失败";
  state.copy.title = hint;
  state.copy.setAttribute("aria-label", hint);
  if (state.copyNote) {
    state.copyNote.textContent = hint;
    state.copyNote.hidden = false;
  }
}

function syncCopyButton(state) {
  if (!state.copy) return;
  const available = Boolean(readTranslatedText(state));
  state.copy.hidden = !available;
  if (!available) resetCopyFeedback(state, true);
}

async function copyTranslation(state) {
  const text = readTranslatedText(state);
  if (state.disposed || !text) return;
  resetCopyFeedback(state, true);
  const seq = state.copySeq;
  let result = "copied";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    result = "error";
  }
  if (!state.disposed && seq === state.copySeq && text === readTranslatedText(state)) showCopyResult(state, result);
}

function setView(state, view) {
  const prevView = state.view;
  state.view = view;
  state.block.setAttribute("data-ekdp-kct-view", view);
  if (view === "original") revealOriginal(state);
  else {
    for (const text of [...(state.body.childNodes ?? [])]) {
      if (text.nodeType !== 3 || !text.textContent?.trim()) continue;
      const wrapper = document.createElement("span");
      text.replaceWith(wrapper);
      wrapper.append(text);
      state.rawTextWrappers.push(wrapper);
    }
    for (const child of state.body.children) {
      if ((child.nodeType == null || child.nodeType === 1) && !owned(child)) child.setAttribute("data-ekdp-kct-hidden", "1");
    }
  }
  state.toggle.textContent = view === "translated" ? "原文" : state.rendered ? "译文" : "翻译";
  state.toggle.title = view === "translated" ? "查看原文" : state.rendered ? "查看译文" : "翻译这段思考";
  state.toggle.setAttribute("aria-label", state.toggle.title);
  state.toggle.setAttribute("aria-pressed", String(view === "translated"));
  state.toggle.hidden = state.skipped;
  if (state.copy) {
    syncCopyButton(state);
    if (prevView !== view && state.copyFeedback === "error") {
      showCopyResult(state, "error", copyErrorHint(state));
    }
  }
}

function render(state, text, { allowSkip = true } = {}) {
  let node = state.body.querySelector(".ekdp-kct-translated");
  if (text === readSource(state)) {
    state.skipped = allowSkip;
    node?.remove();
    state.rendered = false;
    setView(state, "original");
    return;
  }
  state.skipped = false;
  if (!node) {
    const source = state.enhanced ? null : pickSource(state.body);
    node = source?.cloneNode(false) ?? document.createElement(state.enhanced ? "div" : "pre");
    node.removeAttribute("id");
    node.removeAttribute("data-ekdp-kct-hidden");
    node.classList.add("ekdp-kct-translated");
    node.setAttribute("data-ekdp-owned", "1");
    state.body.appendChild(node);
  }
  if (node.textContent !== text) node.textContent = text;
  if (state.copyText !== text) resetCopyFeedback(state, true);
  state.copyText = text;
  state.rendered = true;
  setView(state, state.preferOriginal ? "original" : "translated");
}

function readSource(state) {
  const raw = state.body.getAttribute("data-ekdp-thinking-source");
  if (raw !== null) return raw;
  const source = pickSource(state.body);
  return source ? source.getAttribute("data-ekdp-thinking-source") ?? source.textContent ?? "" : sourceFromBody(state.body);
}

function translationBody(block, enhanced) {
  return enhanced ? block.querySelector("[data-ekdp-thinking-body]")
    : block.querySelector(".think-body-inner") ?? block.querySelector(".think-body");
}

function toolbarButton(label, title, extra = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = extra ? `ekdp-kct-btn ${extra}` : "ekdp-kct-btn";
  button.textContent = label;
  if (title) {
    button.title = title;
    button.setAttribute("aria-label", title);
  }
  return button;
}

function isContentNode(node) {
  if (!node) return false;
  const type = node.nodeType;
  return type == null || type === 1 || type === 3;
}

function pickSource(body) {
  const semantic = body.querySelector("[data-ekdp-thinking-source]");
  if (semantic && !semantic.closest("[data-ekdp-owned]")) return semantic;
  const children = [...(body.childNodes ?? body.children)].filter(
    node => isContentNode(node) && !owned(node) && node.textContent?.trim(),
  );
  const sole = children.length === 1 ? children[0] : null;
  return sole?.tagName === "PRE" && !sole.children.length ? sole : null;
}

function sourceFromBody(body) {
  function extract(node) {
    if (!isContentNode(node) || owned(node)) return "";
    if (node.tagName === "BR") return "\n";
    const text = node.textContent || "";
    if (node.tagName === "PRE") {
      let ticks = 2;
      for (const match of text.matchAll(/`+/g)) {
        if (match[0].length > ticks) ticks = match[0].length;
      }
      const fence = "`".repeat(ticks + 1);
      return `\n\n${fence}\n${text}\n${fence}\n\n`;
    }
    if (node.tagName === "CODE") {
      let ticks = 0;
      for (const match of text.matchAll(/`+/g)) {
        if (match[0].length > ticks) ticks = match[0].length;
      }
      const fence = "`".repeat(ticks + 1);
      return `${fence}${text}${fence}`;
    }
    const children = node.childNodes ?? node.children;
    const content = children?.length ? [...children].map(extract).join("") : text;
    return /^(P|DIV|LI|BLOCKQUOTE)$/.test(node.tagName) && node !== body ? `\n${content}\n` : content;
  }
  return extract(body);
}

function owned(node) {
  return node.getAttribute?.("data-ekdp-owned") === "1" || node.classList?.contains("ekdp-kct-translated");
}

const injected = new WeakMap();

function injectStyles(root) {
  let entry = injected.get(root);
  if (entry?.node.isConnected) {
    entry.count += 1;
    return entry.node;
  }
  const style = (root.ownerDocument ?? root).createElement("style");
  style.setAttribute("data-ekdp-owned", "1");
  entry = { node: style, count: 1 };
  injected.set(root, entry);
  style.textContent = styles;
  (root.head ?? root).appendChild(style);
  return style;
}

export function removeStyles(root) {
  const entry = injected.get(root);
  if (!entry) return;
  entry.count -= 1;
  if (entry.count === 0) {
    entry.node.remove();
    injected.delete(root);
  }
}

export { KCT_DISPOSE_KEY, injectStyles };

export function createThinkingScheduler(engine) {
  return createBlockScheduler(engine, { translationBody, readSource, render, setView });
}

export { setView };
