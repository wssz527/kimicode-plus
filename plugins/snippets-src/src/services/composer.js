const COMPOSER_EXCLUDE_SELECTOR = [
  ".ekdp-snip-root",
  ".ekdp-snip-popover",
  ".ekdp-snip-form",
  ".settings-dialog",
  "[role=\"dialog\"] .settings-tab-list",
  ".ekdp-slot-settings-slot",
  ".ekdp-schema-root",
].join(", ");

function isUsableComposerInput(node) {
  if (!node || node.isConnected === false || typeof node.getBoundingClientRect !== "function") return false;
  if (node.disabled || node.readOnly || node.closest?.("[hidden], [inert], [aria-hidden='true']")) return false;
  if (node.closest?.(".ekdp-snip-root, .ekdp-snip-popover, .ekdp-snip-form")) return false;
  const rect = node.getBoundingClientRect();
  if (rect.width < 80 || rect.height < 18) return false;
  const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node);
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  return true;
}

function isInjectedSlotElement(node) {
  if (!node) return false;
  const cls = typeof node.className === "string" ? node.className : "";
  if (/(?:^|\s)ekdp-slot(?:-[^\s]+)?(?:\s|$)/.test(cls)) return true;
  if (node.dataset?.ekdpPlugin || node.dataset?.ekdpSlot) return true;
  if (typeof node.getAttribute === "function") {
    if (node.getAttribute("data-ekdp-plugin") || node.getAttribute("data-ekdp-slot")) return true;
  }
  return false;
}

function isInsideInjectedSlot(node) {
  if (!node) return false;
  let cur = node;
  while (cur) {
    if (isInjectedSlotElement(cur)) return true;
    cur = cur.parentElement;
  }
  return Boolean(node.closest?.(".ekdp-slot, [class*=\"ekdp-slot\"], [data-ekdp-plugin], [data-ekdp-slot]"));
}

function isHostComposerContainer(node) {
  if (!node || isInjectedSlotElement(node)) return false;
  if (node.closest?.(COMPOSER_EXCLUDE_SELECTOR) || isInsideInjectedSlot(node)) return false;
  const cls = typeof node.className === "string" ? node.className : "";
  if (!cls) return false;
  for (const token of cls.split(/\s+/)) {
    if (!token || token.startsWith("ekdp-")) continue;
    if (token.toLowerCase().includes("composer")) return true;
  }
  return false;
}

function findComposerInputWithin(container) {
  if (!container) return null;
  const nodes = [...container.querySelectorAll(COMPOSER_INPUT_SELECTOR)];
  if (container.matches?.(COMPOSER_INPUT_SELECTOR)) nodes.unshift(container);
  const usable = nodes.filter(node => isUsableComposerInput(node) && !node.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(node));
  const focused = container.ownerDocument?.activeElement;
  if (focused) {
    const active = usable.find(node => node === focused || node.contains(focused));
    if (active) return active;
  }
  usable.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  return usable[0] || null;
}

function findFallbackComposerInput(doc) {
  const candidates = [];
  const hosts = Array.from(doc.querySelectorAll(".composer, .composer-wrap, .composer-box, .composer-shell, .wb-native-composer, [class*=\"composer\"]"));
  for (const host of hosts) {
    if (!isHostComposerContainer(host)) continue;
    const within = findComposerInputWithin(host);
    if (within) candidates.push(within);
  }
  const legacy = doc.querySelector('textarea#chat-message:not([readonly]):not([disabled])');
  if (legacy && isUsableComposerInput(legacy) && !legacy.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(legacy)) {
    candidates.push(legacy);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  return candidates[0];
}

export function findActiveComposerInput(doc, anchorEl = null) {
  if (anchorEl && anchorEl.isConnected) {
    let cur = anchorEl;
    while (cur && cur !== doc && cur !== doc.body) {
      if (isHostComposerContainer(cur)) {
        const within = findComposerInputWithin(cur);
        if (within) return within;
      }
      cur = cur.parentElement;
    }
    const viaClosest = anchorEl.closest?.(".composer, .composer-wrap, .composer-box, .composer-shell, .wb-native-composer");
    if (viaClosest && !isInjectedSlotElement(viaClosest) && !viaClosest.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(viaClosest)) {
      const within = findComposerInputWithin(viaClosest);
      if (within) return within;
    }
  }

  const focusedHost = doc.activeElement?.closest?.("[class*=composer]");
  return (isHostComposerContainer(focusedHost) && findComposerInputWithin(focusedHost)) || findFallbackComposerInput(doc);
}


const COMPOSER_INPUT_SELECTOR = [
  'textarea:not([readonly]):not([disabled])',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]:not([aria-readonly="true"]):not([aria-disabled="true"])',
].join(", ");
const protectedContent = '[contenteditable="false"], [data-mention], [data-mention-id], [data-attachment], [data-attachment-id], [data-type="mention"], [data-type="attachment"], [data-slate-void="true"], img, video, audio';

export function captureComposerSelection(doc, target) {
  const selection = doc.defaultView?.getSelection?.();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return range && target?.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
}

function inputEvent(doc, type, data) {
  const Init = doc.defaultView?.InputEvent || globalThis.InputEvent;
  const options = { data, inputType: "insertText", bubbles: true, composed: true, cancelable: type === "beforeinput" };
  return Init ? new Init(type, options) : new (doc.defaultView?.Event || Event)(type, options);
}

function insertIntoComposerElement(doc, target, text, savedSelection, canInsert) {
  const allowed = () => typeof canInsert !== "function" || Boolean(canInsert());
  if (!target || target.isConnected === false || target.disabled || target.readOnly) return false;
  if (typeof target.getBoundingClientRect === "function" && !isUsableComposerInput(target)) return false;
  if (!allowed()) return false;
  if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") {
    const prev = String(target.value ?? "");
    const start = Number.isFinite(target.selectionStart) ? target.selectionStart : prev.length;
    const end = Number.isFinite(target.selectionEnd) ? target.selectionEnd : prev.length;
    const separator = start > 0 && start === end && !/\s$/.test(prev.slice(0, start)) ? "\n" : "";
    const next = prev.slice(0, start) + separator + text + prev.slice(end);
    target.focus();
    if (!allowed()) return false;
    if (!target.dispatchEvent(inputEvent(doc, "beforeinput", separator + text))) return target.value === next;
    if (!allowed()) return false;
    const prototype = target.tagName === "TEXTAREA"
      ? doc.defaultView?.HTMLTextAreaElement?.prototype : doc.defaultView?.HTMLInputElement?.prototype;
    const setter = prototype && Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) setter.call(target, next);
    else target.value = next;
    target.setSelectionRange?.(start + separator.length + text.length, start + separator.length + text.length);
    target.dispatchEvent(inputEvent(doc, "input", separator + text));
    target.dispatchEvent(new (doc.defaultView?.Event || Event)("change", { bubbles: true }));
    return target.value === next;
  }

  if (!target.isContentEditable) return false;
  const selection = doc.defaultView?.getSelection?.();
  if (!selection || !doc.createRange || !doc.createTextNode) return false;
  let range = captureComposerSelection(doc, target) || savedSelection?.cloneRange();
  if (!range || !target.contains(range.commonAncestorContainer)) {
    range = doc.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
  }
  for (const node of target.querySelectorAll(protectedContent)) {
    if (node.contains(range.startContainer) || node.contains(range.endContainer) || (!range.collapsed && range.intersectsNode(node))) return false;
  }
  const prefix = doc.createRange();
  prefix.selectNodeContents(target);
  prefix.setEnd(range.startContainer, range.startOffset);
  const suffix = doc.createRange();
  suffix.selectNodeContents(target);
  suffix.setStart(range.endContainer, range.endOffset);
  const before = target.textContent;
  const expected = prefix.toString() + text + suffix.toString();
  const normalizeEditable = value => String(value ?? "").replace(/\r\n?/g, "\n").replace(/\n+/g, "\n").trim();
  const insertedMatches = actual => {
    if (actual === expected) return true;
    const normActual = normalizeEditable(actual);
    const normExpected = normalizeEditable(expected);
    if (normActual === normExpected) return true;
    if (normActual.replace(/\n/g, "") === normExpected.replace(/\n/g, "")) return true;
    if (actual !== before && String(text ?? "").trim() && normActual.replace(/\s+/g, "") === normExpected.replace(/\s+/g, "")) return true;
    return false;
  };
  target.focus();
  if (!allowed()) return false;
  selection.removeAllRanges();
  selection.addRange(range);
  const beforeinputAllowed = target.dispatchEvent(inputEvent(doc, "beforeinput", text));
  if (!beforeinputAllowed || target.textContent !== before) {
    if (!beforeinputAllowed && target.textContent === before) return false;
    return insertedMatches(target.textContent);
  }
  if (!allowed()) return false;
  const inserted = doc.createTextNode(text);
  range.deleteContents();
  range.insertNode(inserted);
  range.setStartAfter(inserted);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  target.dispatchEvent(inputEvent(doc, "input", text));
  return insertedMatches(target.textContent);
}

export async function insertIntoComposer(doc, text, { composer, anchorEl, target, selection, canInsert } = {}) {
  const value = String(text ?? "");
  if (!value) return false;
  const allowed = () => typeof canInsert !== "function" || Boolean(canInsert());
  if (!allowed()) return false;
  try {
    target ??= findActiveComposerInput(doc, anchorEl);
    if (typeof composer?.insertText === "function") {
      const before = target?.value ?? target?.textContent;
      try {
        const result = await composer.insertText(value);
        if (result === true || result?.inserted === true) return true;
      } catch {
        // Fallback check below.
      }
      if (!allowed()) return false;
      const after = target?.value ?? target?.textContent;
      if (after !== before && target?.isConnected !== false) return typeof after === "string" && after.includes(value);
    }
    if (!allowed()) return false;
    return insertIntoComposerElement(doc, target, value, selection, allowed);
  } catch {
    return false;
  }
}
