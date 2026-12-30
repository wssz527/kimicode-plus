/* 由 plugins/planner-src/build/bundle.mjs 生成 */

// plugins/planner-src/src/services/site-adapters.js
var MAX_SITES = 12;
var MAX_MESSAGES = 80;
var MAX_MESSAGE_CHARS = 6e3;
var MAX_EXTRACT_TOTAL = 6e4;
var DEFAULT_SITES = [
  { id: "kimi", label: "Kimi", url: "https://www.kimi.com" },
  { id: "deepseek", label: "DeepSeek", url: "https://chat.deepseek.com" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com" }
];
var CHROME_EXCLUDE = [
  "nav",
  "aside",
  "header",
  "footer",
  "dialog",
  '[role="navigation"]',
  '[role="complementary"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[aria-hidden="true"]',
  '[contenteditable="true"]',
  "textarea"
];
var COMMON_STRIP = [
  "button",
  '[role="button"]',
  '[role="toolbar"]',
  '[role="menu"]',
  "svg",
  "style",
  "script",
  "noscript",
  '[aria-hidden="true"]',
  "details:not([open]) > :not(summary)"
];
var SITE_SPECS = {
  kimi: {
    selectors: ["[data-message-author-role]", "[data-role]", ".chat-content-item", ".segment-user", ".segment-assistant", ".chat-item"],
    exclude: [".sidebar", ".sider", ".history-list", ".session-list", ".chat-input", ".editor-container", ".recommend-prompts", ".welcome-page"],
    strip: [".segment-actions", ".message-actions", ".copy-btn", ".think-header", ".tool-bar"],
    inputs: ["#chat-input", 'div[contenteditable="true"]', "textarea"]
  },
  deepseek: {
    selectors: ["[data-message-author-role]", ".ds-message", ".ds-markdown", "[data-role]", ".chat-message"],
    exclude: [".ds-sidebar", ".chat-sidebar", "#chat-input", ".ds-input", ".welcome-container"],
    strip: [".ds-flex-actions", ".md-code-block-action", ".ds-think-header", ".ds-icon-button"],
    inputs: ["#chat-input", 'div[contenteditable="true"]', "textarea"]
  },
  gemini: {
    selectors: ["user-query", "model-response", "message-content", "[data-message-author-role]"],
    exclude: ["bard-sidenav", "side-navigation", "input-area-v2", "rich-textarea", "hallucination-disclaimer"],
    strip: ["message-actions", "tts-control", "thumb-up-button", "thumb-down-button", ".response-footer"],
    inputs: ['div[contenteditable="true"]', "rich-textarea", "textarea"]
  },
  claude: {
    selectors: ['[data-testid="user-message"]', '[data-testid="assistant-message"]', ".font-claude-message", ".font-claude-response", "[data-message-author-role]", ".chat-message"],
    exclude: ['[data-testid="chat-menu"]', '[data-testid="sidebar"]', "fieldset", ".composer"],
    strip: ['[data-testid="action-bar"]', ".message-actions"],
    inputs: ['div[contenteditable="true"]', "textarea"]
  },
  chatgpt: {
    selectors: ["[data-message-author-role]", '[data-testid="conversation-turn"]', '[data-testid^="conversation-turn-"]', "article"],
    exclude: ["#stage-slideover-sidebar", '[data-testid="composer-background"]', "#prompt-textarea", "form"],
    strip: [".sr-only", '[data-testid="copy-turn-action-button"]'],
    inputs: ["#prompt-textarea", 'div[contenteditable="true"]', "textarea"]
  },
  doubao: {
    selectors: ['[data-testid="receive_message"]', '[data-testid="send_message"]', "[data-message-id]", '[class*="message-block"]', '[class*="chat-message"]'],
    exclude: ['[data-testid="sider"]', '[class*="sidebar"]', '[class*="sider"]', '[data-testid="chat_input"]', '[class*="chat-input"]'],
    strip: ['[data-testid*="message_action"]', '[class*="action-bar"]', '[class*="suggest"]'],
    inputs: ['[data-testid="chat_input_input"]', "textarea", 'div[contenteditable="true"]']
  },
  qwen: {
    selectors: ["[data-message-author-role]", '[class*="answerItem"]', '[class*="questionItem"]', '[class*="chatItem"]', ".chat-message"],
    exclude: ['[class*="sidebar"]', '[class*="sessionList"]', '[class*="inputWrap"]', '[class*="chatInput"]'],
    strip: ['[class*="operateBar"]', '[class*="actionBar"]', '[class*="recommend"]'],
    inputs: ["textarea", 'div[contenteditable="true"]']
  },
  yuanbao: {
    selectors: ["[data-conv-speaker]", ".agent-chat__list__item", '[class*="hyc-content"]', "[data-message-author-role]", ".chat-message"],
    exclude: [".yb-nav", '[class*="sidebar"]', ".agent-dialogue__tool", '[class*="input-box"]'],
    strip: ['[class*="toolbar"]', '[class*="action"]', '[class*="think-header"]'],
    inputs: [".ql-editor", 'div[contenteditable="true"]', "textarea"]
  }
};
var NOISE_LINE_PATTERNS = [
  /^(复制|复制代码|复制全文|Copy|Copy code|Copied|重试|重新生成|Regenerate|编辑|Edit|分享|Share|朗读|Read aloud|好|不好|点赞|点踩)$/i,
  /^(已深度思考|思考完成|Thought for \d+|Thinking process)(?:[（(].*[)）])?$/i,
  /^(AI\s*生成的内容可能不准确.*|内容由\s*AI\s*大模型生成.*|ChatGPT\s*也可能会犯错.*|ChatGPT can make mistakes.*|Claude can make mistakes.*|Gemini\s*可能会显示不准确的信息.*|Kimi\s*可能会犯错.*|请核实重要信息.*)$/i
];
function stripWebNoise(raw, _site = "") {
  const source = String(raw ?? "").replace(/\r\n/g, "\n");
  if (!source.trim()) return "";
  const lines = source.split("\n");
  const out = [];
  let fenceLength = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    const marker = trimmed.match(/^`{3,}/)?.[0].length || 0;
    if (marker) {
      if (!fenceLength) fenceLength = marker;
      else if (marker >= fenceLength) fenceLength = 0;
      out.push(line);
      continue;
    }
    if (!fenceLength && !trimmed && out.at(-1) === "") continue;
    if (!fenceLength && trimmed) {
      if (NOISE_LINE_PATTERNS.some((pattern) => pattern.test(trimmed))) continue;
    }
    out.push(line);
  }
  return out.join("\n").trim();
}
var PAGE_BLOCK_TAGS = [
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL"
];
function serializePageText(root, blockTags) {
  const parts = [];
  let afterListPrefix = false;
  const line = () => {
    while (parts.length && /^\s+$/.test(parts.at(-1)) && !parts.at(-1).includes("\n")) parts.pop();
    if (parts.length && !parts.at(-1).endsWith("\n")) parts.push("\n");
    afterListPrefix = false;
  };
  function walk(node, list = null, prefix = "") {
    if (!node) return;
    if (node.nodeType === 3) {
      const normalized = String(node.nodeValue ?? node.textContent ?? "").replace(/[ \t\r\n]+/g, " ");
      if (afterListPrefix && !normalized.trim()) return;
      if (normalized.trim()) afterListPrefix = false;
      parts.push(normalized);
      return;
    }
    if (node.nodeType !== void 0 && node.nodeType !== 1) return;
    const tag = String(node.tagName || "").toUpperCase();
    if (tag === "BR") {
      parts.push("\n");
      afterListPrefix = false;
      return;
    }
    const block = blockTags.has(tag);
    if (block && !(afterListPrefix && (tag === "P" || tag === "DIV"))) line();
    const children = Array.from(node.childNodes ?? node.children ?? []);
    const heading = /^H([1-6])$/.exec(tag);
    if (heading) {
      parts.push("#".repeat(Number(heading[1])) + " ");
      afterListPrefix = false;
    }
    if (prefix) {
      parts.push(prefix);
      afterListPrefix = true;
    }
    if (tag === "PRE") {
      const code = String(node.textContent || "").replace(/\r\n/g, "\n");
      const language = /(?:^|\s)language-([\w-]+)/.exec(String(node.querySelector?.("code")?.className || ""))?.[1] || "";
      const ticks = Math.max(3, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length + 1));
      const fence = "`".repeat(ticks);
      parts.push(fence + language + "\n" + code + (code.endsWith("\n") ? "" : "\n") + fence + "\n");
      afterListPrefix = false;
    } else if (tag === "UL" || tag === "OL") {
      const items = children.filter((item) => item.tagName?.toUpperCase() === "LI");
      const depth = (list?.depth ?? -1) + 1;
      let number = Number(node.getAttribute?.("start") || 1);
      for (const child of children) {
        if (child.tagName?.toUpperCase() !== "LI") {
          walk(child, list);
          continue;
        }
        const marker = tag === "OL" ? number++ + ". " : items.length > 1 || child.parentElement || depth ? "- " : "";
        walk(child, { depth }, "  ".repeat(depth) + marker);
      }
    } else if (children.length) {
      for (const child of children) walk(child, list);
    } else {
      const leaf = String(node.innerText || node.textContent || "");
      if (leaf.trim()) afterListPrefix = false;
      parts.push(leaf);
    }
    if (block) line();
  }
  walk(root);
  return parts.join("");
}
function adapterText(node, strip, serialize, clean) {
  let target = node;
  if (typeof node.cloneNode === "function") {
    try {
      const clone = node.cloneNode(true);
      for (const junk of clone.querySelectorAll?.(strip) || []) junk.remove?.();
      target = clone;
    } catch {
      target = node;
    }
  }
  return clean(serialize(target));
}
function leafNodesInDocumentOrder(nodes) {
  const found = new Set(nodes);
  const parents = /* @__PURE__ */ new Set();
  for (const node of nodes) {
    if (!("parentElement" in node)) {
      if (node.contains && nodes.some((other) => other !== node && node.contains(other))) parents.add(node);
      continue;
    }
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (parents.has(parent)) break;
      if (found.has(parent)) parents.add(parent);
    }
  }
  return nodes.filter((node) => !parents.has(node)).sort((a, b) => {
    const position = a.compareDocumentPosition?.(b) || 0;
    return position & 4 ? -1 : position & 2 ? 1 : 0;
  });
}
var PAGE_ADAPTER_HELPERS = [
  `const blockTags = new Set(${JSON.stringify(PAGE_BLOCK_TAGS)});`,
  ...[serializePageText, adapterText, leafNodesInDocumentOrder].map((fn) => fn.toString())
].join("\n");
function adapterSource(site, spec) {
  const config = JSON.stringify({
    site,
    selectors: spec.selectors,
    exclude: [...CHROME_EXCLUDE, ...spec.exclude || []].join(", "),
    strip: [...COMMON_STRIP, ...spec.strip || []].join(", "),
    limit: 60,
    maxLen: MAX_MESSAGE_CHARS,
    totalMax: MAX_EXTRACT_TOTAL
  });
  return `(args) => {
  ${PAGE_ADAPTER_HELPERS}
  const spec = ${config};
  const clamp = (value, min, max, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.trunc(number))) : fallback;
  };
  const limit = clamp(args && args.limit, 1, 120, spec.limit);
  const maxLen = clamp(args && args.maxLen, 200, 20000, spec.maxLen);
  const totalMax = clamp(args && args.totalMax, 1000, 120000, spec.totalMax);
  const attr = (node, name) => {
    try { return node && node.getAttribute ? String(node.getAttribute(name) || '') : ''; } catch (error) { return ''; }
  };
  const widgetRoles = new Set(['button', 'menuitem', 'tab', 'tabpanel', 'tooltip', 'dialog', 'toolbar', 'navigation', 'sidebar', 'banner', 'input', 'composer', 'listbox', 'option', 'switch', 'checkbox', 'link', 'icon', 'status']);
  const isExcluded = (node) => {
    if (!node) return true;
    const dr = attr(node, 'data-role').trim().toLowerCase();
    if (dr && widgetRoles.has(dr)) return true;
    if (spec.exclude && typeof node.closest === 'function') {
      try { if (node.closest(spec.exclude)) return true; } catch (error) {}
    }
    if (String(node.tagName || '').toUpperCase() === 'ARTICLE' && !attr(node, 'data-testid') && !attr(node, 'data-message-author-role')) {
      if (typeof node.querySelector === 'function') {
        try { if (node.querySelector('nav, header, footer')) return true; } catch (error) {}
      }
    }
    return false;
  };
  const cleanLines = (raw) => {
    const text = String(raw || '').replace(/\\r\\n/g, '\\n');
    const noise = [
      /^(复制|复制代码|复制全文|Copy|Copy code|Copied|重试|重新生成|Regenerate|编辑|Edit|分享|Share|朗读|Read aloud|好|不好|点赞|点踩)$/i,
      /^(已深度思考|思考完成|Thought for \\d+|Thinking process)(?:[（(].*[)）])?$/i,
      /^(AI\\s*生成的内容可能不准确.*|内容由\\s*AI\\s*大模型生成.*|ChatGPT\\s*也可能会犯错.*|ChatGPT can make mistakes.*|Claude can make mistakes.*|Gemini\\s*可能会显示不准确的信息.*|Kimi\\s*可能会犯错.*|请核实重要信息.*)$/i
    ];
    let fenceLength = 0;
    const keptLines = [];
    for (const line of text.split('\\n')) {
      const trimmed = line.trim();
      const marker = trimmed.match(/^\`{3,}/)?.[0].length || 0;
      if (marker) {
        if (!fenceLength) fenceLength = marker;
        else if (marker >= fenceLength) fenceLength = 0;
        keptLines.push(line);
        continue;
      }
      if (!fenceLength && !trimmed && keptLines.at(-1) === '') continue;
      if (!fenceLength && trimmed && noise.some(re => re.test(trimmed))) continue;
      keptLines.push(line);
    }
    return keptLines.join('\\n').trim();
  };
  const bodyText = node => adapterText(node, spec.strip, root => serializePageText(root, blockTags), cleanLines);
  const nodes = [];
  const seen = new Set();
  for (const selector of spec.selectors) {
    let list = [];
    try { list = Array.from(document.querySelectorAll(selector)); } catch (error) { list = []; }
    for (const node of list) {
      if (!node || seen.has(node) || isExcluded(node)) continue;
      seen.add(node);
      nodes.push(node);
    }
  }
  const kept = leafNodesInDocumentOrder(nodes);
  const roleOf = (node) => {
    const hints = [];
    const push = (value) => { if (value) hints.push(String(value).toLowerCase()); };
    push(attr(node, 'data-message-author-role'));
    push(attr(node, 'data-role'));
    push(attr(node, 'data-author'));
    push(attr(node, 'data-testid'));
    // 元宝 marks the speaker on the turn itself.
    push(attr(node, 'data-conv-speaker'));
    for (const selector of ['user-query', 'model-response', '[data-message-author-role]', '[data-role]', '[data-testid]', '[data-conv-speaker]']) {
      try {
        const found = node.closest ? node.closest(selector) : null;
        if (found) {
          push(attr(found, 'data-message-author-role'));
          push(attr(found, 'data-role'));
          push(attr(found, 'data-testid'));
          push(attr(found, 'data-conv-speaker'));
          if (found.tagName) push(String(found.tagName));
          if (typeof found.className === 'string') push(found.className);
        }
      } catch (error) {}
    }
    if (node.tagName) push(String(node.tagName));
    if (typeof node.className === 'string') push(node.className);
    const joined = hints.join(' ');
    // 豆包 testids and 千问 camelCase class names are explicit role markers.
    if (/(^|[^a-z])send_message([^a-z]|$)/.test(joined)) return 'user';
    if (/(^|[^a-z])receive_message([^a-z]|$)/.test(joined)) return 'assistant';
    if (/(^|[^a-z])questionitem([^a-z]|$)/.test(joined)) return 'user';
    if (/(^|[^a-z])answeritem([^a-z]|$)/.test(joined)) return 'assistant';
    if (/(^|[^a-z])(user|human|query)([^a-z]|$)/.test(joined)) return 'user';
    if (/(assistant|model|bot|claude|gpt|ai|assistant)([^a-z]|$)/.test(joined)) return 'assistant';
    return 'unknown';
  };
  const messages = [];
  let total = 0;
  let truncated = false;
  for (const node of kept) {
    if (messages.length >= limit) { truncated = true; break; }
    let text = bodyText(node);
    if (!text) continue;
    if (text.length > maxLen) { text = text.slice(0, maxLen) + '…'; truncated = true; }
    if (total + text.length > totalMax) {
      const room = totalMax - total;
      if (room < 80) { truncated = true; break; }
      text = text.slice(0, room) + '…';
      truncated = true;
    }
    total += text.length;
    const rawId = attr(node, 'data-message-id') || attr(node, 'data-id') || attr(node, 'id');
    messages.push({ id: rawId || spec.site + '-' + (messages.length + 1), role: roleOf(node), text });
    if (total >= totalMax) { truncated = true; break; }
  }
  return { site: spec.site, messages, truncated, total, selectorMatches: nodes.length };
}`;
}
var SITE_ADAPTERS = Object.fromEntries(
  Object.entries(SITE_SPECS).map(([site, spec]) => [site, adapterSource(site, spec)])
);
var GENERIC_PAGE_ADAPTER_SOURCE = `(args) => {
  ${PAGE_ADAPTER_HELPERS}
  const clamp = (value, min, max, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.trunc(number))) : fallback;
  };
  const limit = clamp(args && args.limit, 1, 80, 60);
  const maxLen = clamp(args && args.maxLen, 200, 20000, ${MAX_MESSAGE_CHARS});
  const totalMax = clamp(args && args.totalMax, 1000, 120000, ${MAX_EXTRACT_TOTAL});
  const chromeSelector = [
    'nav', 'aside', 'header', 'footer', 'dialog', 'form', 'textarea',
    '[contenteditable="true"]', '[role="navigation"]', '[role="complementary"]',
    '[role="banner"]', '[role="contentinfo"]', '[aria-hidden="true"]',
    '[class*="sidebar"]', '[class*="sider"]', '[class*="sidenav"]',
    '[class*="navbar"]', '[class*="topbar"]', '[class*="cookie"]',
    '[class*="composer"]', '[class*="input-box"]', '[class*="chat-input"]',
    '[class*="history-list"]', '[class*="session-list"]'
  ].join(', ');
  const stripSelector = [
    'button', '[role="button"]', '[role="toolbar"]', '[role="menu"]',
    'svg', 'style', 'script', 'noscript', '[aria-hidden="true"]',
    'details:not([open]) > :not(summary)'
  ].join(', ');
  const cleanText = (raw) => {
    const text = String(raw || '').replace(/\\r\\n/g, '\\n');
    const noise = [
      /^(复制|复制代码|复制全文|Copy|Copy code|Copied|重试|重新生成|Regenerate|编辑|Edit|分享|Share|好|不好|点赞|点踩)$/i,
      /^(已深度思考|思考完成|Thought for \\d+|Thinking process)(?:[（(].*[)）])?$/i,
      /^(AI\\s*生成的内容可能不准确.*|内容由\\s*AI\\s*大模型生成.*|.*can make mistakes.*)$/i
    ];
    let fenceLength = 0;
    const kept = [];
    for (const line of text.split('\\n')) {
      const trimmed = line.trim();
      const marker = trimmed.match(/^\`{3,}/)?.[0].length || 0;
      if (marker) {
        if (!fenceLength) fenceLength = marker;
        else if (marker >= fenceLength) fenceLength = 0;
        kept.push(line);
        continue;
      }
      if (!fenceLength && !trimmed && kept.at(-1) === '') continue;
      if (!fenceLength && trimmed && noise.some(re => re.test(trimmed))) continue;
      kept.push(line);
    }
    return kept.join('\\n').trim();
  };
  try {
    const selected = typeof window !== 'undefined' && window.getSelection ? String(window.getSelection() || '').trim() : '';
    if (selected.length >= 12) {
      const clipped = selected.length > totalMax ? selected.slice(0, totalMax) + '…' : selected;
      return { kind: 'selection', messages: [{ id: 'sel-1', role: 'page', text: clipped }], truncated: selected.length > totalMax };
    }
  } catch (error) {}

  const readNode = node => adapterText(node, chromeSelector + ', ' + stripSelector, root => serializePageText(root, blockTags), cleanText);

  const turnSelectors = [
    '[data-message-author-role]',
    '[data-message-id]',
    '[data-testid*="message"]',
    '[class*="chat-message"]',
    '[class*="message-item"]',
    '[class*="conversation-turn"]'
  ];
  const candidates = [];
  const seen = new Set();
  for (const selector of turnSelectors) {
    let list = [];
    try { list = Array.from(document.querySelectorAll(selector)); } catch (error) { list = []; }
    for (const node of list) {
      if (!node || seen.has(node)) continue;
      try { if (node.closest && node.closest(chromeSelector)) continue; } catch (error) {}
      seen.add(node);
      candidates.push(node);
    }
  }
  const innerTurns = leafNodesInDocumentOrder(candidates);
  if (innerTurns.length > 0) {
    const messages = [];
    let total = 0;
    let truncated = false;
    for (const node of innerTurns) {
      if (messages.length >= limit) { truncated = true; break; }
      let text = readNode(node);
      if (!text) continue;
      if (text.length > maxLen) { text = text.slice(0, maxLen) + '…'; truncated = true; }
      if (total + text.length > totalMax) { truncated = true; break; }
      total += text.length;
      const hint = [
        node.getAttribute ? (node.getAttribute('data-message-author-role') || '') : '',
        node.getAttribute ? (node.getAttribute('data-role') || '') : '',
        typeof node.className === 'string' ? node.className : ''
      ].join(' ').toLowerCase();
      const role = /(^|[^a-z])(user|human|query)([^a-z]|$)/.test(hint)
        ? 'user'
        : /(assistant|model|bot|ai|answer|response)([^a-z]|$)/.test(hint)
          ? 'assistant'
          : 'unknown';
      messages.push({ id: 'gen-' + (messages.length + 1), role, text });
    }
    if (messages.length > 0) {
      return { kind: 'chat', messages, truncated, total };
    }
  }

  let root = null;
  for (const sel of ['article', '[role="main"]', 'main', '.markdown-body', 'body']) {
    try {
      const found = document.querySelector(sel);
      if (found) { root = found; break; }
    } catch (error) {}
  }
  if (!root) return { kind: 'empty', messages: [], truncated: false };
  const cleaned = readNode(root);
  if (!cleaned) return { kind: 'empty', messages: [], truncated: false };
  const clipped = cleaned.length > totalMax ? cleaned.slice(0, totalMax) + '…' : cleaned;
  return {
    kind: 'main',
    messages: [{ id: 'main-1', role: 'page', text: clipped }],
    truncated: cleaned.length > totalMax,
    total: clipped.length,
  };
}`;
var COMPOSER_SOURCE = `async (args) => {
  const selectors = Array.isArray(args && args.selectors) ? args.selectors : [];
  const mode = args && args.mode === 'write' ? 'write' : 'read';
  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const find = () => {
    for (const selector of selectors) {
      try { const found = document.querySelector(selector); if (found) return found; } catch (error) {}
    }
    return null;
  };
  const read = (node) => {
    if (!node) return '';
    if (typeof node.value === 'string') return node.value;
    const raw = typeof node.innerText === 'string' ? node.innerText : (typeof node.textContent === 'string' ? node.textContent : '');
    return raw;
  };
  const node = find();
  if (!node) return { ok: false, reason: 'no-input', text: '' };
  const before = read(node);
  const url = String(location.href);
  const key = Symbol.for('kimicode-plus.planner.composer');
  if (mode === 'read') {
    const ticket = crypto.randomUUID();
    globalThis[key] = { ticket, node, url, before };
    return { ok: true, text: before, url, ticket, tag: String(node.tagName || '') };
  }
  const snapshot = globalThis[key];
  if (!snapshot || snapshot.ticket !== args.ticket || snapshot.node !== node || snapshot.url !== url || snapshot.before !== before) {
    return { ok: false, reason: 'composer-changed' };
  }
  delete globalThis[key];
  const text = typeof args.text === 'string' ? args.text : '';
  const doc = node.ownerDocument || document;
  const win = doc.defaultView || globalThis;
  const emit = (type) => {
    try {
      const event = type === 'input' && typeof win.InputEvent === 'function'
        ? new win.InputEvent(type, { bubbles: true, composed: true, inputType: 'insertReplacementText', data: text })
        : new win.Event(type, { bubbles: true, composed: true });
      node.dispatchEvent(event);
    } catch (error) {}
  };
  let method = 'value';
  if (typeof node.value === 'string') {
    const prototype = node.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
    const setValue = prototype && Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setValue) setValue.call(node, text);
    else node.value = text;
    emit('input');
    emit('change');
  } else {
    method = 'text';
    let inserted = false;
    try {
      node.focus();
      const selection = doc.getSelection ? doc.getSelection() : null;
      const range = doc.createRange ? doc.createRange() : null;
      if (selection && range) { range.selectNodeContents(node); selection.removeAllRanges(); selection.addRange(range); }
      inserted = Boolean(doc.execCommand && doc.execCommand('insertText', false, text));
      if (inserted) method = 'execCommand';
    } catch (error) { inserted = false; }
    if (!inserted) {
      node.textContent = text;
      emit('input');
    }
  }
  await wait(60);
  if (find() !== node || String(location.href) !== url) return { ok: false, reason: 'composer-changed' };
  const actual = read(node);
  return { ok: actual.replace(/\\r\\n/g, '\\n').trim() === text.replace(/\\r\\n/g, '\\n').trim(), before, text: actual, tag: String(node.tagName || ''), method };
}`;
var CURRENT_URL_SOURCE = `(args) => {
  try { return String(location.href); } catch (error) { return ''; }
}`;
var SITE_ALIASES = {
  kimi: ["kimi.com"],
  deepseek: ["deepseek.com"],
  gemini: ["gemini.google.com"],
  claude: ["claude.ai"],
  chatgpt: ["chatgpt.com"],
  doubao: ["doubao.com"],
  qwen: ["qianwen.com", "tongyi.aliyun.com", "chat.qwen.ai"],
  yuanbao: ["yuanbao.tencent.com"]
};
function normalizeUrl(raw) {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value || value.length > 2048) return "";
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
  if (!parsed.hostname || parsed.username || parsed["password"]) return "";
  return parsed.toString();
}
function matchSite(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  let host;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return "";
  }
  for (const [site, hosts] of Object.entries(SITE_ALIASES)) {
    for (const allowed of hosts) {
      if (host === allowed || host.endsWith("." + allowed)) return site;
    }
  }
  return "";
}
function adapterFor(raw) {
  const site = matchSite(raw);
  return site ? { site, source: SITE_ADAPTERS[site] } : null;
}
function composerFor(raw) {
  const site = matchSite(raw);
  return site ? { site, inputs: SITE_SPECS[site].inputs, source: COMPOSER_SOURCE } : null;
}
function normalizeSites(raw) {
  if (!Array.isArray(raw)) return DEFAULT_SITES.map((site) => ({ ...site }));
  const out = [];
  const urls = /* @__PURE__ */ new Set();
  for (const item of raw) {
    if (out.length >= MAX_SITES) break;
    if (!item || typeof item !== "object") continue;
    const url = normalizeUrl(item.url);
    if (!url || urls.has(url)) continue;
    const label = typeof item.label === "string" ? item.label.trim().slice(0, 24) : "";
    urls.add(url);
    const builtin = DEFAULT_SITES.find((site) => site.url === url);
    out.push({ id: typeof item.id === "string" && item.id ? item.id.slice(0, 40) : builtin ? builtin.id : "site-" + (out.length + 1), label: label || builtin?.label || new URL(url).hostname.slice(0, 24), url });
  }
  return out;
}
function addSite(list, entry) {
  const current = Array.isArray(list) ? list : [];
  if (current.length >= MAX_SITES) return { ok: false, error: `最多保存 ${MAX_SITES} 个常用站点`, sites: current };
  const url = normalizeUrl(entry?.url);
  if (!url) return { ok: false, error: "站点地址只能是完整的 http 或 https 地址", sites: current };
  if (current.some((site) => site.url === url)) return { ok: false, error: "这个站点已经在列表里", sites: current };
  const label = String(entry?.label || "").trim().slice(0, 24) || new URL(url).hostname.slice(0, 24);
  const base = matchSite(url) || "site-" + (current.length + 1) + "-" + url.length;
  let id = base;
  let suffix = 2;
  while (current.some((site) => site.id === id)) {
    id = base + "-" + suffix;
    suffix += 1;
  }
  return { ok: true, sites: [...current, { id, label, url }] };
}
function removeSite(list, idOrUrl) {
  const current = Array.isArray(list) ? list : [];
  return current.filter((site) => site.id !== idOrUrl && site.url !== idOrUrl);
}
function roleLabel(role) {
  if (role === "user") return "用户";
  if (role === "assistant") return "助手";
  if (role === "tool") return "工具";
  if (role === "page") return "网页正文";
  return "未知";
}
function normalizeMessages(raw, options = {}) {
  const limit = Math.min(MAX_MESSAGES, Math.max(1, Number(options.limit) || MAX_MESSAGES));
  const maxChars = Math.min(MAX_MESSAGE_CHARS, Math.max(200, Number(options.maxChars) || MAX_MESSAGE_CHARS));
  const rawList = Array.isArray(raw) ? raw : Array.isArray(raw?.messages) ? raw.messages : [];
  const messages = [];
  let total = 0;
  let truncated = Boolean(raw?.truncated);
  const ids = /* @__PURE__ */ new Set();
  for (const item of rawList) {
    if (messages.length >= limit) {
      truncated = true;
      break;
    }
    if (!item || typeof item !== "object") continue;
    const text = String(item.text ?? "").replace(/\r\n/g, "\n").trim();
    if (!text) continue;
    let clipped = text;
    if (clipped.length > maxChars) {
      clipped = clipped.slice(0, maxChars) + "…";
      truncated = true;
    }
    if (total + clipped.length > MAX_EXTRACT_TOTAL) {
      truncated = true;
      break;
    }
    total += clipped.length;
    let id = typeof item.id === "string" && item.id ? item.id.slice(0, 80) : "m" + (messages.length + 1);
    while (ids.has(id)) id = id + "-" + messages.length;
    ids.add(id);
    const role = ["user", "assistant", "tool", "page"].includes(item.role) ? item.role : "unknown";
    messages.push({ id, role, text: clipped, label: roleLabel(role) });
  }
  return { messages, truncated, total };
}
function chooseExtraction({ site = "", adapter = null, genericAdapter = null, adapterError = "", pageText = "" } = {}) {
  const parsed = adapter ? normalizeMessages(adapter) : { messages: [], truncated: false, total: 0 };
  if (parsed.messages.length) {
    return {
      mode: "adapter",
      site,
      messages: parsed.messages,
      truncated: parsed.truncated || Boolean(adapter?.truncated),
      notice: site ? `已按 ${site} 站点规则去噪解析 ${parsed.messages.length} 条对话（已剔除侧边栏与常驻控件）；默认已聚焦规划内容。` : `已解析 ${parsed.messages.length} 条消息。`
    };
  }
  const genericParsed = genericAdapter ? normalizeMessages(genericAdapter) : { messages: [], truncated: false, total: 0 };
  if (genericParsed.messages.length) {
    const kind = genericAdapter?.kind || "main";
    const notice = kind === "selection" ? "已提取当前鼠标选中的文本。" : kind === "chat" ? `已按通用对话结构去噪解析 ${genericParsed.messages.length} 条消息（已剔除导航栏与侧边栏）。` : "已提取页面主内容区并剔除导航栏、侧边栏与常驻控件；可自由编辑或使用模型归纳提炼规划。";
    return {
      mode: kind === "chat" ? "adapter" : "generic",
      site,
      messages: genericParsed.messages,
      truncated: genericParsed.truncated || Boolean(genericAdapter?.truncated),
      notice
    };
  }
  const text = stripWebNoise(pageText, site);
  if (text) {
    const clipped = text.length > MAX_EXTRACT_TOTAL ? text.slice(0, MAX_EXTRACT_TOTAL) + "…" : text;
    const reason = site ? `${site} 站点适配器没有解析到消息` : "当前站点没有消息适配器";
    const detail = adapterError ? `（${String(adapterError).slice(0, 160)}）` : "";
    return {
      mode: "fallback",
      site,
      messages: [{ id: "page-1", role: "page", text: clipped, label: "网页正文" }],
      truncated: text.length > MAX_EXTRACT_TOTAL,
      notice: `${reason}${detail}，已回退为去噪后的选区/正文。`
    };
  }
  return { mode: "empty", site, messages: [], truncated: false, notice: "当前页面没有可提取的选区或正文。" };
}
function isPlanningMessage(message) {
  if (!message || typeof message !== "object") return false;
  const text = String(message.text || "").trim();
  if (!text) return false;
  if (/(^|\n)#{1,6}\s+\S/.test(text)) return true;
  if (/(^|\n)\s*\d+[.)、]\s+\S/.test(text) && text.length >= 40) return true;
  if (/(^|\n)\s*[-*•]\s+\S/.test(text) && text.length >= 60) return true;
  if (/(目标|方案|步骤|阶段|架构|接口|实施|验证|约束|模块|重构|迁移|规划|plan|step|phase|architecture|implementation)/i.test(text) && text.length >= 50) {
    return true;
  }
  return message.role === "assistant" && text.length >= 160;
}
function selectPlanningIds(messages) {
  const list = Array.isArray(messages) ? messages.filter((item) => item && item.id) : [];
  const assistants = list.filter((item) => item.role === "assistant");
  const planning = assistants.filter(isPlanningMessage);
  const selected = planning.length ? planning : assistants;
  if (!selected.length) return new Set(list.map((item) => item.id));
  const ids = new Set(selected.map((item) => item.id));
  return new Set(list.filter((item) => item.role === "user" || ids.has(item.id)).map((item) => item.id));
}

// plugins/planner-src/src/model/plan.js
var PRESETS = [
  { id: "pure", label: "纯净规划", hint: "不注入上下文、不加载 Skill、不开放工具" },
  { id: "review", label: "项目审查", hint: "注入上下文，仅项目内只读工具" },
  { id: "full", label: "全功能", hint: "注入上下文与 Skill，写文件需审批" },
  { id: "custom", label: "自定义", hint: "三项分别开关；关闭工具即只读" }
];
function effortSelectionState(local) {
  const effort = local.effort || "";
  const supported = local.models.find((item) => item.id === local.model)?.support_efforts || [];
  const invalid = Boolean(effort && local.modelsLoaded && !supported.includes(effort));
  const message = invalid ? `当前模型不支持思考程度「${effort}」，请重新选择或跟随模型默认。` : "";
  return { effort, supported, invalid, message };
}
function planOptions(preset, custom = {}, effort = "") {
  const options = presetOptions(preset, custom);
  if (typeof effort === "string" && effort.trim()) options.effort = effort.trim();
  return options;
}
function presetOptions(preset, custom) {
  if (preset === "pure") return { context: false, skills: false, tools: false, readOnly: true };
  if (preset === "review") return { context: true, skills: false, tools: true, readOnly: true };
  if (preset === "full") return { context: true, skills: true, tools: true, readOnly: false };
  const tools = custom?.tools === true;
  return { context: custom?.context === true, skills: custom?.skills === true, tools, readOnly: !tools || custom?.readOnly === true };
}
function plannerSettings(thread) {
  const opts = thread?.options || {};
  const custom = planOptions("custom", opts);
  const matches = (preset2) => Object.keys(custom).every((key) => planOptions(preset2)[key] === custom[key]);
  const preset = thread?.preset === "custom" || PRESETS.some((item) => item.id === thread?.preset && matches(item.id)) ? thread.preset : PRESETS.find((item) => item.id !== "custom" && matches(item.id))?.id || "custom";
  const effort = typeof opts.effort === "string" ? opts.effort.trim() : "";
  return { model: String(thread?.model || ""), preset, custom, effort };
}
function threadActions(thread, pluginId) {
  const owned = Boolean(thread) && Boolean(pluginId) && thread.pluginOwner === pluginId;
  return {
    owned,
    canOpen: Boolean(thread),
    canDelete: owned,
    canRename: owned
  };
}

// plugins/planner-src/src/services/planner-api.js
function normalizeModelItems(result) {
  return (Array.isArray(result) ? result : []).map((item) => {
    const id = String(item?.id || "");
    const name = String(item?.name || item?.id || "");
    const raw = item?.support_efforts ?? item?.supportEfforts;
    const efforts = Array.isArray(raw) ? [...new Set(raw.filter((v) => typeof v === "string").map((v) => v.trim()).filter(Boolean))] : [];
    return efforts.length ? { id, name, support_efforts: efforts } : { id, name };
  }).filter((item) => item.id);
}
async function loadPlannerModels({ planner, models } = {}) {
  if (models && typeof models.list === "function") {
    return normalizeModelItems(await models.list());
  }
  if (planner && typeof planner.models === "function") {
    return normalizeModelItems(await planner.models());
  }
  return [];
}
function pickHandoffModel(localModel, handoffModels = []) {
  const target = String(localModel || "").trim();
  if (!target) return "";
  return Array.isArray(handoffModels) && handoffModels.some((model) => model?.id === target) ? target : "";
}
function openTarget(commands, sessionId) {
  const list = Array.isArray(commands) ? commands : [];
  const match = list.find((item) => item?.name === "multiSession.open");
  if (match && sessionId) return { mode: "same-screen", action: "multiSession.open", args: { sessionId } };
  return { mode: "same-window", action: "sessions.open", args: { sessionId } };
}
function openButtonState(target, apis) {
  const sameScreen = target?.mode === "same-screen";
  const usable = sameScreen ? Boolean(apis?.commands) : Boolean(apis?.sessions);
  return {
    mode: target?.mode || "same-window",
    label: sameScreen ? "在同屏打开" : "打开会话",
    disabled: !usable,
    title: sameScreen ? "经 multiSession.open 在同屏会话中打开" : usable ? "在 Code 里打开这个会话" : "当前宿主没有开放打开会话的接口（sessions:read）"
  };
}
async function openSessionTarget(apis, target) {
  if (!target?.args?.sessionId) throw new Error("没有可打开的会话");
  if (target.mode === "same-screen") {
    if (!apis?.commands) throw new Error("当前宿主没有开放命令接口");
    await apis.commands.invoke(target.action, target.args);
    return { via: "command" };
  }
  if (!apis?.sessions) throw new Error("当前宿主没有开放打开会话的接口（sessions:read）");
  await apis.sessions.open(target.args.sessionId);
  return { via: "sessions" };
}
async function renamePlannerThread(apis, threadId, title) {
  const value = String(title ?? "").trim();
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1) throw new Error("标题不能为空");
  if (bytes > 200) throw new Error("标题最多 200 字节（中文约 66 个字）");
  if (!apis?.planner?.rename) throw new Error("当前宿主没有开放重命名接口（planner:run）");
  const thread = await apis.planner.rename(threadId, value);
  const threads = typeof apis.planner.threads === "function" ? await apis.planner.threads() : [];
  return { thread, threads: Array.isArray(threads) ? threads : [] };
}
async function sendPlanMessage(api, input) {
  const options = planOptions(input.preset, input.custom, input.effort);
  let thread = input.thread || null;
  if (!thread) {
    thread = await api.create({ model: input.model, options });
  } else {
    thread = await api.configure(thread.id, { model: input.model, options });
  }
  if (!options.effort) return api.send(thread.id, input.text);
  const id = input.thread ? input.thread.id : thread?.id;
  const unconfirmed = new Error("核心未确认规划思考程度，草稿已保留");
  if (typeof id !== "string" || !id.trim() || thread?.id !== id) throw unconfirmed;
  const confirmed = () => thread?.id === id && thread.model === input.model && thread.options?.effort === options.effort && Number.isSafeInteger(thread.revision) && thread.revision > 0;
  if (!confirmed() && api.get) thread = await api.get(id);
  if (!confirmed()) throw unconfirmed;
  return api.send(id, input.text, input.sourceSessionId, thread.revision);
}
async function approvePlan(api, threadId, approvalId, allow) {
  return api.approve(threadId, approvalId, Boolean(allow));
}
async function stopPlan(api, threadId) {
  return api.stop(threadId);
}
function errorText(error) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "操作没有完成，请稍后重试。";
}

// plugins/planner-src/src/model/markdown.js
function splitCodeBlocks(text) {
  const source = String(text || "");
  const out = [];
  const pattern = /```([\w-]*)\n([\s\S]*?)```/g;
  let index = 0;
  let match;
  while (match = pattern.exec(source)) {
    if (match.index > index) out.push({ type: "text", text: source.slice(index, match.index) });
    out.push({ type: "code", lang: match[1] || "", code: match[2].replace(/\n$/, "") });
    index = pattern.lastIndex;
  }
  if (index < source.length) out.push({ type: "text", text: source.slice(index) });
  return out.length ? out : [{ type: "text", text: source }];
}
var planListItem = /^(\s*)(?:(\d+)[.)、]|[-*+•])\s+(.+)$/;
var planHeading = /^(#{1,6})\s+(.+)$/;
var planTableRule = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
function planTableCells(line) {
  return line.trim().replace(/^\||\|$/g, "").split(new RegExp("(?<!\\\\)\\|")).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}
function parseTail(text, streaming) {
  let offset = 0;
  const lines = (text.match(/[^\n]*\n|[^\n]+$/g) || []).map((raw) => {
    offset += raw.length;
    const complete = raw.endsWith("\n");
    return { text: complete ? raw.slice(0, -1) : raw, end: offset, complete };
  });
  const blocks = [];
  let stableCount = 0;
  let stableEnd = 0;
  let prefixClosed = true;
  const lineAt = (index) => lines[index]?.text || "";
  const tableAt = (index) => lineAt(index).includes("|") && planTableRule.test(lineAt(index + 1));
  const fence = /^\s*(`{3,}|~{3,})([\w-]*)\s*$/;
  for (let i = 0; i < lines.length; ) {
    const line = lineAt(i).trim();
    const opening = line.match(fence);
    const heading = line.match(planHeading);
    const item = lineAt(i).match(planListItem);
    let block;
    let closed;
    if (!line) {
      closed = lines[i++].complete;
    } else if (opening) {
      const code = [];
      const closing = new RegExp("^\\s*" + opening[1][0] + "{" + opening[1].length + ",}\\s*$");
      i++;
      while (i < lines.length && !closing.test(lineAt(i))) code.push(lineAt(i++));
      closed = Boolean(lines[i]?.complete);
      if (i < lines.length) i++;
      block = { type: "code", lang: opening[2], code: code.join("\n") };
    } else if (heading) {
      block = { type: "heading", level: heading[1].length, text: heading[2] };
      closed = lines[i++].complete;
    } else if (tableAt(i)) {
      const header = planTableCells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lineAt(i).includes("|")) rows.push(planTableCells(lineAt(i++)));
      block = { type: "table", header, rows };
      closed = Boolean(lines[i]?.complete);
    } else if (item) {
      const items = [];
      for (let match = item; match; match = lineAt(++i).match(planListItem)) {
        items.push({ indent: match[1].replace(/\t/g, "    ").length, order: Number(match[2]) || 0, text: match[3] });
      }
      block = { type: "list", items };
      closed = Boolean(lines[i]?.complete);
    } else {
      const paragraph = [line];
      i++;
      while (i < lines.length && lineAt(i).trim() && !planHeading.test(lineAt(i).trim()) && !planListItem.test(lineAt(i)) && !fence.test(lineAt(i)) && !tableAt(i)) {
        paragraph.push(lineAt(i++).trim());
      }
      block = { type: "paragraph", text: paragraph.join("\n") };
      closed = Boolean(lines[i]?.complete && (!tableAt(i) || lines[i + 1]?.complete));
    }
    if (block) blocks.push(block);
    prefixClosed = prefixClosed && (!streaming || closed);
    if (prefixClosed) {
      stableCount = blocks.length;
      stableEnd = lines[i - 1].end;
    }
  }
  return { blocks, stableCount, stableEnd };
}
function parsePlanMarkdown(text) {
  return parseTail(String(text || "").replace(/\r\n/g, "\n"), false).blocks;
}
function createPlanMarkdownCache() {
  let previous = "";
  let offset = 0;
  let stable = [];
  return {
    update(text) {
      const source = String(text || "").replace(/\r\n/g, "\n");
      if (!source.startsWith(previous) || offset === previous.length && source !== previous && previous && !previous.endsWith("\n")) {
        offset = 0;
        stable = [];
      }
      const retained = stable.length;
      const next = parseTail(source.slice(offset), true);
      const blocks = stable.concat(next.blocks);
      if (next.stableCount) stable = stable.concat(next.blocks.slice(0, next.stableCount));
      offset += next.stableEnd;
      previous = source;
      return { blocks, retained };
    }
  };
}
function planHandoffSummary(text) {
  const sections = [];
  let section = null;
  for (const block of parsePlanMarkdown(text)) {
    if (block.type === "heading") {
      if (section && block.level > section.level && !/(决策|取舍|验证|验收|测试|decision|validation|verification|test)/i.test(block.text)) {
        section.lines.push(block.text);
        continue;
      }
      const heading = /(决策|取舍|decision|trade.off)/i.test(block.text) ? "关键决策" : /(验证|验收|测试|validation|verification|test)/i.test(block.text) ? "验证步骤" : "";
      section = heading ? { title: heading, level: block.level, lines: [] } : null;
      if (section) sections.push(section);
    } else if (section && block.type === "list") {
      section.lines.push(...block.items.map((item) => item.text));
    } else if (section && block.type === "paragraph") {
      section.lines.push(...block.text.split("\n"));
    } else if (section && block.type === "code") {
      section.lines.push("```" + block.lang + "\n" + block.code + "\n```");
    } else if (section && block.type === "table") {
      section.lines.push(...block.rows.map((row) => row.join(" · ")));
    }
  }
  return sections.filter((item) => item.lines.length).map((item) => {
    const summary = item.lines.slice(0, 5).map((line) => line.startsWith("```") ? line.slice(0, 1200).replace(/\n```$/, "") + "\n```" : "- " + line.slice(0, 300)).join("\n");
    return "### " + item.title + "\n" + summary;
  }).join("\n\n");
}

// plugins/planner-src/src/model/handoff.js
function sessionDirectoryLabel(cwd) {
  const raw = String(cwd ?? "");
  if (!raw) return "";
  const trimmed = raw.replace(/[\\/]+$/, "");
  if (!trimmed) return raw.includes("\\") && !raw.includes("/") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]+/);
  return parts[parts.length - 1] || "";
}
function buildHandoffText(messages, selectedIds, meta = {}) {
  const wanted = selectedIds instanceof Set ? selectedIds : new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const chosen = (Array.isArray(messages) ? messages : []).filter((message) => wanted.has(message.id));
  if (!chosen.length) return "";
  const source = meta.site ? `来自 ${meta.site} 的网页对话` : meta.sessionTitle ? `来自 Code 会话《${meta.sessionTitle}》` : "规划交接";
  const lines = [`${source}（${chosen.length} 条消息，原文摘录）`, ""];
  for (const message of chosen) {
    lines.push(`【${message.label || roleLabel(message.role)}】`);
    lines.push(message.text);
    lines.push("");
  }
  const summary = meta.sessionTitle ? planHandoffSummary(chosen.filter((message) => message.role === "assistant").map((message) => message.text).join("\n\n")) : "";
  if (summary) lines.splice(2, 0, "## 决策与验证摘要", "", summary, "", "## 所选规划原文", "");
  return lines.join("\n").trim();
}
function defaultHandoffMode(targetId) {
  return targetId ? "inherit" : "plan";
}
function handoffInput({ text = "", targetId = "", target = "", mode = "", cwd = "", model = "", title = "" } = {}) {
  const lines = String(text || "").trim();
  const resolvedTarget = String(targetId || target || "").trim();
  const allowed = ["normal", "plan", "tower", ...resolvedTarget ? ["inherit"] : []];
  const payload = { text: lines, mode: allowed.includes(mode) ? mode : defaultHandoffMode(resolvedTarget) };
  if (resolvedTarget) {
    payload.targetId = resolvedTarget;
    return payload;
  }
  for (const key of ["cwd", "model", "title"]) {
    const value = { cwd, model, title }[key];
    if (typeof value === "string" && value.trim()) payload[key] = value.trim();
  }
  return payload;
}
function sameHandoffPayload(a, b) {
  if (!a || !b) return false;
  return a.text === b.text && (a.targetId || "") === (b.targetId || "") && (a.mode || defaultHandoffMode(a.targetId)) === (b.mode || defaultHandoffMode(b.targetId)) && (a.cwd || "") === (b.cwd || "") && (a.model || "") === (b.model || "") && (a.title || "") === (b.title || "");
}
function fillPlan({ before = "", text = "", choice = "" } = {}) {
  const existing = String(before || "");
  const incoming = String(text || "");
  if (!incoming.trim()) return { ok: false, error: "没有可填入的内容" };
  if (!existing.trim()) return { ok: true, text: incoming, append: false, mode: "write" };
  if (choice === "append") {
    const separator = existing.endsWith("\n") ? "\n" : "\n\n";
    return { ok: true, text: existing.replace(/[ \t]+$/g, "") + separator + incoming, append: true, mode: "append" };
  }
  if (choice === "replace") return { ok: true, text: incoming, append: false, mode: "replace" };
  return { ok: false, needsChoice: true, error: "网页输入框已有内容，请选择追加或覆盖" };
}
function verifyDraftFill(expected, readBack) {
  const normalize = (value) => String(value ?? "").replace(/\r\n/g, "\n").trim();
  const wanted = normalize(expected);
  const got = normalize(readBack);
  return { ok: Boolean(wanted) && wanted === got, wanted, got };
}
function sessionSummary(view, options = {}) {
  const maxMessages = Math.min(40, Math.max(1, Number(options.maxMessages) || 16));
  const maxChars = Math.min(12e3, Math.max(500, Number(options.maxChars) || 4e3));
  const session = view?.session || {};
  const title = String(session.title || "未命名会话");
  const raw = (Array.isArray(view?.messages) ? view.messages : []).filter((m) => m?.origin?.kind !== "keepalive_probe");
  const lines = [`Code 会话《${title}》摘要（最近 ${Math.min(raw.length, maxMessages)} 条消息，原文摘录）`, ""];
  const chosen = raw.slice(-maxMessages);
  let total = lines.join("\n").length;
  let truncated = raw.length > chosen.length;
  for (const message of chosen) {
    const text = String(message?.text || "").trim();
    if (!text) continue;
    const role = roleLabel(message?.role || "unknown");
    const head = message?.tool ? `【工具 · ${String(message.tool).slice(0, 60)}】` : `【${role}】`;
    let body = text;
    if (total + body.length > maxChars) {
      body = body.slice(0, Math.max(0, maxChars - total)) + "…";
      truncated = true;
    }
    lines.push(head, body, "");
    total += head.length + body.length;
    if (total >= maxChars) {
      truncated = true;
      break;
    }
  }
  return { title, text: lines.join("\n").trim(), truncated };
}
function extractMessageDiffs(view, maxChars = 8e3) {
  const raw = (Array.isArray(view?.messages) ? view.messages : []).filter((m) => m?.origin?.kind !== "keepalive_probe");
  const blocks = [];
  const fencePattern = /```diff\r?\n([\s\S]*?)```/g;
  for (const message of raw) {
    const text = String(message?.text || "");
    if (!text.trim()) continue;
    let foundFence = false;
    fencePattern.lastIndex = 0;
    let match;
    while (match = fencePattern.exec(text)) {
      const body = String(match[1] || "").trim();
      if (body) {
        blocks.push(body);
        foundFence = true;
      }
    }
    if (!foundFence && /(?:^|\n)diff --git /.test(text)) {
      const start = text.indexOf("diff --git ");
      const snippet = text.slice(start).trim();
      if (snippet) blocks.push(snippet);
    }
  }
  if (!blocks.length) return { text: "", truncated: false };
  const combined = blocks.join("\n\n");
  if (combined.length <= maxChars) return { text: combined, truncated: false };
  return { text: combined.slice(0, maxChars) + "\n…（Diff 已按长度上限截断）", truncated: true };
}
function sessionDiff(diffAnswer, view, options = {}) {
  const maxChars = Math.min(16e3, Math.max(500, Number(options.maxChars) || 8e3));
  const title = String(diffAnswer?.title || view?.session?.title || "未命名会话");
  const status = String(diffAnswer?.status || "").trim();
  const diff = String(diffAnswer?.diff || "").trim();
  if (diffAnswer?.available && !diffAnswer?.clean && (diff || status)) {
    const location = String(diffAnswer.cwd || "").trim() || "工作区";
    const lines = [`Code 会话《${title}》工作区 Diff（${location}）`, ""];
    if (status) {
      lines.push("变更文件：", status, "");
    }
    let truncated = Boolean(diffAnswer.truncated);
    if (diff) {
      const used = lines.join("\n").length + 16;
      const room = Math.max(200, maxChars - used);
      let body = diff;
      if (body.length > room) {
        body = body.slice(0, room) + "\n…（Diff 已按长度上限截断）";
        truncated = true;
      }
      lines.push("```diff", body, "```");
    }
    return { ok: true, title, text: lines.join("\n").trim(), source: "git", truncated };
  }
  const fromMessages = extractMessageDiffs(view, maxChars - 120);
  if (fromMessages.text) {
    return {
      ok: true,
      title,
      text: `Code 会话《${title}》消息中的 Diff 片段

\`\`\`diff
${fromMessages.text}
\`\`\``,
      source: "messages",
      truncated: fromMessages.truncated
    };
  }
  return {
    ok: false,
    title,
    text: "",
    truncated: false,
    error: String(diffAnswer?.reason || "").trim() || "该会话工作区没有未提交的 Git 变更，也没有可提取的 Diff 片段，请改选“会话摘要”。"
  };
}

// plugins/planner-src/src/state/thread.js
function localRunLocked(local) {
  return Boolean(local.operation || local.stopping || local.thread?.status === "running");
}
function threadCanContinue(thread) {
  return Boolean(thread && thread.status !== "running" && !thread.approval && (thread.canContinue || ["quota", "error", "truncated"].includes(thread.status)));
}
function sameSettings(a, b) {
  return Boolean(a && b && a.model === b.model && a.preset === b.preset && (a.options?.effort ?? "") === (b.options?.effort ?? "") && Object.keys(b.options).every((key) => key === "effort" || a.options?.[key] === b.options[key]));
}
function confirmsSettings(thread, input) {
  return (!input.options?.effort || Number.isSafeInteger(thread?.revision) && thread.revision > 0) && sameSettings(thread && { ...thread, preset: thread.preset || plannerSettings(thread).preset }, input);
}
function createPlannerConfigQueue(apply, accept) {
  let epoch = 0;
  let latest = null;
  let tail = Promise.resolve();
  function submit(id, input) {
    const ticket = { id, input, epoch: ++epoch, failed: false };
    latest = ticket;
    ticket.done = tail.then(async () => {
      if (ticket.epoch !== epoch) return;
      const snapshot = await apply(id, input);
      if (ticket.epoch === epoch) accept(snapshot);
    }).catch((error) => {
      ticket.failed = true;
      if (ticket.epoch === epoch) throw error;
    });
    tail = ticket.done.catch(() => {
    });
    return ticket;
  }
  async function confirm(id, input) {
    if (latest?.id !== id || latest.failed || !sameSettings(latest.input, input)) submit(id, input);
    while (latest?.id === id) {
      const ticket = latest;
      try {
        await ticket.done;
      } catch (error) {
        if (ticket === latest) throw error;
      }
      if (ticket === latest) return;
    }
    throw new Error("规划线程已切换，请重新发送");
  }
  return { submit, confirm, isCurrent: (ticket) => latest === ticket, reset() {
    epoch++;
    latest = null;
  } };
}
function createThreadState(app) {
  const { ctx, planner, modelsApi, state, el, mount, STORAGE_KEYS: STORAGE_KEYS2 } = app;
  const { actions } = app;
  const local = state.local;
  let configurationSnapshot = null;
  let configurationUncertain = false;
  const configuration = createPlannerConfigQueue(async (id, input) => {
    if (mount.disposed || local.thread?.id !== id) throw new Error("规划线程已切换");
    const known = configurationSnapshot?.id === id && configurationSnapshot.revision >= local.thread.revision ? configurationSnapshot : local.thread;
    if (!configurationUncertain && confirmsSettings(known, input)) return known;
    configurationUncertain = true;
    let result = await planner.configure(id, input);
    if (result?.id !== id || !confirmsSettings(result, input)) result = await planner.get(id);
    if (mount.disposed || local.thread?.id !== id) throw new Error("规划线程已切换");
    if (result?.id !== id || !confirmsSettings(result, input)) throw new Error("核心未确认最新规划配置，草稿已保留");
    configurationSnapshot = result;
    configurationUncertain = false;
    return result;
  }, acceptThread);
  let loadingModels;
  function invalidateModels() {
    loadingModels = null;
    local.models = [];
    local.modelsLoaded = false;
  }
  async function loadModels({ force = false } = {}) {
    if (force) invalidateModels();
    if (loadingModels) return loadingModels;
    if (local.models.length) return local.models;
    const request = loadPlannerModels({ planner, models: modelsApi }).then((list) => {
      if (mount.disposed || loadingModels !== request) return local.models;
      local.models = list;
      local.modelsLoaded = true;
      if (!local.model) local.model = list[0]?.id || "";
      return list;
    }).finally(() => {
      if (loadingModels === request) loadingModels = null;
    });
    loadingModels = request;
    return request;
  }
  async function loadHandoffModels() {
    if (state.handoffModels.length) return state.handoffModels;
    if (!modelsApi || typeof modelsApi.list !== "function") return [];
    try {
      const list = normalizeModelItems(await modelsApi.list());
      state.handoffModels = list;
      return list;
    } catch {
      return [];
    }
  }
  function acceptThread(snapshot) {
    const { window } = app;
    const { renderThread } = actions;
    const current = state.local.thread;
    if (mount.disposed || !snapshot || snapshot.id !== current?.id || (snapshot.revision ?? 0) < (current.revision ?? 0)) return;
    state.local.thread = snapshot;
    if (mount.mountHost && window && mount.threadFrame === null) {
      mount.threadFrame = -1;
      const frame = window.requestAnimationFrame(() => {
        mount.threadFrame = null;
        if (!mount.disposed) renderThread();
      });
      if (mount.threadFrame !== null) mount.threadFrame = frame;
    }
  }
  function subscribeThread(threadId) {
    mount.threadSubscription?.dispose();
    mount.threadSubscription = null;
    if (!threadId) return;
    mount.threadSubscription = ctx.events?.on("planner:" + threadId, acceptThread);
    void planner.get(threadId).then(acceptThread).catch(() => {
    });
  }
  async function changePlannerSettings() {
    const { persist, renderThread, setStatus } = actions;
    const { model, preset, custom, thread, effort } = local;
    void persist(STORAGE_KEYS2.settings, { model, preset, custom: { ...custom }, ...effort ? { effort } : {} });
    renderThread();
    if (effortSelectionState(local).invalid) {
      configuration.reset();
      return;
    }
    if (!thread) return;
    const ticket = configuration.submit(thread.id, currentPlannerInput());
    try {
      await ticket.done;
    } catch (error) {
      if (!mount.disposed && configuration.isCurrent(ticket)) setStatus("保存规划配置失败：" + errorText(error), true);
    }
  }
  function currentPlannerInput() {
    const { model, preset, custom } = local;
    return { model, preset, options: planOptions(preset, custom, local.effort) };
  }
  function checkEffort() {
    if (local.effort && !local.modelsLoaded) throw new Error("模型列表待核对，请稍后重试");
    const check = effortSelectionState(local);
    if (check.invalid) throw new Error(check.message);
  }
  async function confirmCurrentSettings() {
    const id = local.thread.id;
    const input = currentPlannerInput();
    checkEffort();
    await configuration.confirm(id, input);
    checkEffort();
    if (local.thread?.id !== id || !confirmsSettings(local.thread, currentPlannerInput())) {
      throw new Error("核心未确认最新规划配置，草稿已保留");
    }
  }
  async function sendLocal() {
    const { setStatus, renderThread, setDraft, flushDrafts } = actions;
    if (localRunLocked(local)) return;
    const text = String(el.draft.value || "").trim();
    if (!text) {
      setStatus("请输入规划内容。", true);
      return;
    }
    if (local.thread?.status === "quota") {
      setStatus("额度等待中，请从当前进度继续。", true);
      return;
    }
    const draftRevision = local.draftRevision;
    local.selectionGeneration++;
    local.operation = "send";
    renderThread();
    try {
      await loadModels();
      if (mount.disposed) return;
      checkEffort();
      if (!local.model) {
        setStatus("没有可用模型。请先配置模型，草稿已保留。", true);
        return;
      }
      if (!local.thread) {
        const input = currentPlannerInput();
        const thread = await planner.create({ ...input, sourceSessionId: local.sourceSessionId });
        if (mount.disposed) return;
        if (!thread?.id) throw new Error("核心没有返回已创建的规划线程");
        local.thread = thread;
        subscribeThread(thread.id);
        if (input.options.effort || thread.options || !sameSettings(input, currentPlannerInput())) {
          await confirmCurrentSettings();
        }
      } else {
        await confirmCurrentSettings();
      }
      if (mount.disposed) return;
      const { id, revision } = local.thread;
      if (local.effort && (!Number.isSafeInteger(revision) || revision < 1 || !confirmsSettings(local.thread, currentPlannerInput()))) {
        throw new Error("核心未确认规划配置版本，草稿已保留");
      }
      const sent = local.effort ? await planner.send(id, text, local.sourceSessionId, revision) : await planner.send(id, text, local.sourceSessionId);
      acceptThread(sent);
      if (mount.disposed) return;
      if (local.draftRevision === draftRevision) {
        setDraft("local", "");
        if (el.draft) el.draft.value = "";
        flushDrafts();
      }
      setStatus("");
    } catch (error) {
      setStatus(errorText(error), true);
    } finally {
      local.operation = "";
      if (!mount.disposed) renderThread();
    }
  }
  async function stopLocal() {
    const { renderThread, setStatus } = actions;
    const thread = local.thread;
    if (local.stopping || !["running", "quota"].includes(thread?.status) || thread.status === "quota" && local.operation) return;
    local.stopping = true;
    renderThread();
    try {
      acceptThread(await planner.stop(thread.id));
    } catch (error) {
      setStatus("停止失败：" + errorText(error), true);
    } finally {
      local.stopping = false;
      if (!mount.disposed) renderThread();
    }
  }
  async function retryLocal() {
    const { renderThread, setStatus } = actions;
    const thread = local.thread;
    if (localRunLocked(local) || !threadCanContinue(thread)) return;
    local.operation = "retry";
    renderThread();
    try {
      if (local.effort) await loadModels();
      await confirmCurrentSettings();
      if (mount.disposed) return;
      acceptThread(await planner.retry(thread.id, local.thread.revision));
      setStatus("");
    } catch (error) {
      setStatus("继续失败：" + errorText(error), true);
    } finally {
      local.operation = "";
      if (!mount.disposed) renderThread();
    }
  }
  function resetThread() {
    configuration.reset();
    configurationSnapshot = null;
    configurationUncertain = false;
    local.selectionGeneration++;
    local.thread = null;
    local.sourceSessionId = ctx.activeSessionId?.() || "";
    subscribeThread(null);
  }
  async function approveLocal(approvalId, allow) {
    const { setStatus, renderThread } = actions;
    const thread = state.local.thread;
    if (!thread) return;
    try {
      acceptThread(await planner.approve(thread.id, approvalId, allow));
    } catch (error) {
      setStatus("审批失败：" + errorText(error), true);
    }
    renderThread();
  }
  async function loadThreads() {
    const { setStatus, renderHistory } = actions;
    try {
      state.local.threads = await planner.threads();
    } catch (error) {
      setStatus("读取规划历史失败：" + errorText(error), true);
      return;
    }
    renderHistory();
  }
  async function openThread(id) {
    const { setMenuOpen, setSource, renderThread, setStatus } = actions;
    if (localRunLocked(local)) return;
    const generation = ++state.local.selectionGeneration;
    const sourceSessionId = ctx.activeSessionId?.() || "";
    try {
      const thread = await planner.get(id);
      if (localRunLocked(local) || mount.disposed || generation !== local.selectionGeneration) return;
      configuration.reset();
      configurationSnapshot = null;
      configurationUncertain = false;
      state.local.thread = thread;
      Object.assign(state.local, plannerSettings(thread));
      state.local.sourceSessionId = sourceSessionId;
      state.local.confirmingDelete = "";
      setMenuOpen(false);
      subscribeThread(thread.id);
      setSource("local");
      renderThread();
      setStatus("已打开规划线程《" + (thread.title || "未命名规划") + "》");
    } catch (error) {
      setStatus("打开规划线程失败：" + errorText(error), true);
    }
  }
  async function deleteThread(id) {
    const { renderThread, setStatus } = actions;
    try {
      await planner.remove(id);
      if (state.local.thread?.id === id) {
        resetThread();
      }
      state.local.confirmingDelete = "";
      await loadThreads();
      renderThread();
      setStatus("规划线程已删除");
    } catch (error) {
      setStatus("删除失败：" + errorText(error), true);
    }
  }
  async function renameThread(id, title) {
    const { setStatus, renderHistory, renderThread } = actions;
    const value = String(title ?? "").trim();
    if (!value) {
      setStatus("标题不能为空", true);
      return;
    }
    state.local.renameBusy = true;
    renderHistory();
    try {
      const stored = await renamePlannerThread({ planner }, id, value);
      if (state.local.thread?.id === id) acceptThread(stored.thread);
      state.local.threads = stored.threads;
      state.local.renamingId = "";
      state.local.renameDraft = "";
      renderThread();
      setStatus("标题已改为《" + (stored.thread?.title || value) + "》");
    } catch (error) {
      setStatus("重命名失败：" + errorText(error), true);
    } finally {
      state.local.renameBusy = false;
      renderHistory();
    }
  }
  return { loadModels, invalidateModels, loadHandoffModels, acceptThread, subscribeThread, changePlannerSettings, resetThread, sendLocal, stopLocal, retryLocal, approveLocal, loadThreads, openThread, deleteThread, renameThread };
}

// plugins/planner-src/src/ui/web-pane.js
function createWebPane(app) {
  const { ctx, sessions, state, el, node, button, webAvailable, iconButton, windowHost, surface, STORAGE_KEYS: STORAGE_KEYS2, GAPS: GAPS2 } = app;
  const { actions } = app;
  async function extract(options = {}) {
    const { setStatus, refreshCurrentUrl, setMenuOpen, loadModels, applyChrome, summarizeToPreview } = actions;
    const wantSummarize = Boolean(options && options.summarize);
    if (!state.view) {
      setStatus("先打开网页再提取。", true);
      return;
    }
    if (state.summarize.busy) {
      setStatus("正在进行模型归纳，可先取消归纳或等待完成。", true);
      return;
    }
    state.busy = "extract";
    renderToolbar();
    setStatus("正在按站点规则去噪读取当前页面…");
    await refreshCurrentUrl();
    const adapter = adapterFor(state.viewUrl);
    let answer = null;
    let genericAdapter = null;
    let adapterError = "";
    if (adapter) {
      try {
        answer = await state.view.adapter(adapter.source, { limit: 60 });
      } catch (error) {
        adapterError = errorText(error);
      }
    }
    if (!answer || !Array.isArray(answer.messages) || answer.messages.length === 0) {
      try {
        genericAdapter = await state.view.adapter(GENERIC_PAGE_ADAPTER_SOURCE, { limit: 60 });
      } catch (error) {
        if (!adapterError) adapterError = errorText(error);
      }
    }
    let pageText = "";
    let pageError = "";
    const hasStructured = Array.isArray(answer?.messages) && answer.messages.length > 0 || Array.isArray(genericAdapter?.messages) && genericAdapter.messages.length > 0;
    if (!hasStructured) {
      try {
        pageText = await state.view.extract();
      } catch (error) {
        pageError = errorText(error);
      }
    }
    const result = chooseExtraction({
      site: adapter?.site || "",
      adapter: answer,
      genericAdapter,
      adapterError,
      pageText
    });
    state.busy = "";
    renderToolbar();
    if (!result.messages.length) {
      setStatus(result.notice + (pageError ? " 读取正文失败：" + pageError : "") + "。现有草稿已保留。", true, true);
      return;
    }
    state.extraction = result;
    state.selected = selectPlanningIds(result.messages);
    setMenuOpen(false);
    await loadModels().catch(() => []);
    if (!state.summarize.model && state.local.model) {
      state.summarize.model = state.local.model;
    }
    if (wantSummarize) {
      const chosen = selectedMessages();
      const rawText = buildHandoffText(chosen.length ? chosen : result.messages, new Set((chosen.length ? chosen : result.messages).map((item) => item.id)), { site: result.site || "" });
      if (!state.summarize.model) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
        setStatus("当前尚未配置可用归纳模型，已打开去噪提取结果；可直接勾选后点「直接交接所选」。", true);
        return;
      }
      await summarizeToPreview(rawText, { site: result.site || "", fallbackToPicker: true });
      return;
    }
    state.pickOpen = true;
    renderPicker();
    applyChrome();
    setStatus(result.notice, result.mode === "fallback");
  }
  function selectedMessages() {
    return (state.extraction?.messages || []).filter((message) => state.selected.has(message.id));
  }
  function selectedHandoffText() {
    return buildHandoffText(selectedMessages(), state.selected, { site: state.extraction?.site || "" });
  }
  async function loadSessions(force = false) {
    if (state.sessions && !force) return state.sessions;
    const page = await ctx.core.request("sessions.list", {});
    state.sessions = Array.isArray(page?.items) ? page.items : [];
    return state.sessions;
  }
  function resetFillUi() {
    const { scheduleSync } = actions;
    state.fillGeneration++;
    state.pendingFill = null;
    if (el.fillChoice) {
      el.fillChoice.hidden = true;
      el.fillChoice.replaceChildren();
    }
    if (el.sessionPicker) {
      el.sessionPicker.hidden = true;
      el.sessionPickerList.replaceChildren();
    }
    scheduleSync();
  }
  async function pickSessionForFill(mode = state.fillMode) {
    const { setMenuOpen, setStatus, panelVisible, scheduleSync } = actions;
    if (state.fillInFlight) return;
    resetFillUi();
    const generation = state.fillGeneration;
    state.fillMode = mode === "diff" ? "diff" : "summary";
    setMenuOpen(false);
    setStatus("正在读取 Code 会话列表…");
    try {
      const sessions2 = await loadSessions(true);
      if (generation !== state.fillGeneration || state.source !== "web" || !panelVisible()) return;
      if (!sessions2.length) {
        setStatus("还没有可用的 Code 会话。", true);
        return;
      }
      renderSessionPicker(sessions2);
      el.sessionPicker.hidden = false;
      scheduleSync();
      setStatus("");
    } catch (error) {
      setStatus("读取会话失败：" + errorText(error), true);
    }
  }
  function renderSessionPicker(sessions2) {
    const { setStatus } = actions;
    el.sessionPickerList.replaceChildren();
    const modeNote = state.fillMode === "diff" ? "选择要填入网页输入框的 Code 会话 Diff（只读工作区变更与消息片段，经核心脱敏后填入）：" : "选择要填入网页输入框的 Code 会话（只读摘要，不会改动会话）：";
    const modeRow = node("div", "ekd-row");
    const summaryTab = button("会话摘要", state.fillMode === "summary" ? "ekd-primary" : "");
    summaryTab.setAttribute("aria-pressed", String(state.fillMode === "summary"));
    summaryTab.addEventListener("click", () => {
      state.fillMode = "summary";
      renderSessionPicker(sessions2);
    });
    const diffTab = button("工作区 Diff", state.fillMode === "diff" ? "ekd-primary" : "");
    diffTab.setAttribute("aria-pressed", String(state.fillMode === "diff"));
    diffTab.addEventListener("click", () => {
      state.fillMode = "diff";
      renderSessionPicker(sessions2);
    });
    modeRow.append(summaryTab, diffTab);
    el.sessionPicker.replaceChildren(modeRow, node("p", "ekd-note", modeNote), el.sessionPickerList);
    for (const session of sessions2) {
      const item = button("", "ekd-item");
      item.dataset.sessionId = String(session.id);
      const grow = node("span", "ekd-grow", String(session.title || session.id));
      item.append(grow, node("small", "", sessionDirectoryLabel(session.cwd)));
      item.addEventListener("click", () => void prepareFill(session, state.fillMode));
      el.sessionPickerList.append(item);
    }
    const cancel = button("取消");
    cancel.addEventListener("click", () => {
      resetFillUi();
      setStatus("");
    });
    el.sessionPicker.append(cancel);
  }
  async function prepareFill(session, mode = state.fillMode) {
    const { setStatus, panelVisible, scheduleSync } = actions;
    if (state.fillInFlight) return;
    const kind = mode === "diff" ? "diff" : "summary";
    el.sessionPicker.hidden = true;
    state.fillInFlight = true;
    setStatus(kind === "diff" ? "正在读取会话 Diff 与网页输入框…" : "正在读取会话内容与网页输入框…");
    const generation = state.fillGeneration;
    const view = state.view;
    try {
      if (!view) {
        setStatus("先打开网页再填入内容", true);
        return;
      }
      const composer = composerFor(state.viewUrl);
      if (!composer) {
        setStatus("当前网站没有输入框适配器，无法安全填入。可以复制后手动粘贴。", true);
        return;
      }
      const reading = await view.adapter(COMPOSER_SOURCE, { mode: "read", selectors: composer.inputs });
      if (generation !== state.fillGeneration) return;
      if (!reading?.ok || !reading.ticket || normalizeUrl(reading.url) !== normalizeUrl(state.viewUrl)) {
        setStatus("未能确认当前网页的输入框。请打开对话页，再选择要填入的会话。", true);
        return;
      }
      let fill = null;
      if (kind === "diff") {
        let diffAnswer = null;
        try {
          diffAnswer = await ctx.core.request("sessions.diff", { id: session.id });
        } catch {
          diffAnswer = null;
        }
        if (diffAnswer?.available && !diffAnswer?.clean && (diffAnswer.diff || diffAnswer.status)) {
          fill = sessionDiff(diffAnswer, { session });
        } else {
          const view2 = await ctx.core.request("sessions.view", { id: session.id });
          fill = sessionDiff(diffAnswer, { ...view2, session: view2?.session || session });
        }
        if (!fill.ok) {
          setStatus(fill.error, true);
          return;
        }
      } else {
        const view2 = await ctx.core.request("sessions.view", { id: session.id });
        fill = sessionSummary({ ...view2, session: view2?.session || session });
      }
      if (generation !== state.fillGeneration || state.source !== "web" || !panelVisible()) return;
      state.pendingFill = { mode: kind, summary: fill, before: String(reading.text || ""), inputs: composer.inputs, ticket: reading.ticket, view };
      if (!state.pendingFill.before.trim()) {
        await writeFill("write", true);
        return;
      }
      renderFillChoice();
    } catch (error) {
      if (generation === state.fillGeneration) setStatus("填入失败：" + errorText(error), true);
    } finally {
      state.fillInFlight = false;
      scheduleSync();
    }
  }
  function renderFillChoice() {
    const { setStatus, scheduleSync } = actions;
    const pending = state.pendingFill;
    if (!pending || !el.fillChoice) return;
    el.fillChoice.replaceChildren();
    el.fillChoice.hidden = false;
    el.fillChoice.append(node("p", "ekd-note", "网页输入框已有 " + pending.before.length + " 个字符。选择如何处理："));
    const row = node("div", "ekd-row");
    const append = button(pending.mode === "diff" ? "追加 Diff" : "追加摘要", "ekd-primary");
    append.addEventListener("click", () => void writeFill("append"));
    const replace = button("覆盖输入框");
    replace.addEventListener("click", () => void writeFill("replace"));
    const cancel = button("取消");
    cancel.addEventListener("click", () => {
      resetFillUi();
      setStatus("未改动网页输入框。");
    });
    row.append(append, replace, cancel);
    el.fillChoice.append(row);
    el.fillChoice.append(node("p", "ekd-note", "填入后只读回校验，不会发送。"));
    scheduleSync();
  }
  async function writeFill(choice, automatic = false) {
    const { panelVisible, setStatus } = actions;
    const pending = state.pendingFill;
    if (!pending || state.fillInFlight && !automatic || pending.view !== state.view || state.source !== "web" || !panelVisible()) return;
    const plan = fillPlan({ before: pending.before, text: pending.summary.text, choice });
    if (!plan.ok) {
      if (plan.needsChoice) renderFillChoice();
      else setStatus(plan.error, true);
      return;
    }
    state.fillInFlight = true;
    try {
      const written = await pending.view.adapter(COMPOSER_SOURCE, { mode: "write", selectors: pending.inputs, text: plan.text, ticket: pending.ticket });
      if (state.pendingFill !== pending) return;
      if (!written?.ok) {
        if (!written?.reason && typeof written?.text === "string") {
          const check2 = verifyDraftFill(plan.text, written.text);
          if (!check2.ok) {
            resetFillUi();
            setStatus("写入后读回的内容与预期不一致（预期 " + check2.wanted.length + " 字符，实际 " + check2.got.length + " 字符）。没有发送任何内容，请手动核对。", true);
            return;
          }
        } else {
          resetFillUi();
          setStatus(written?.reason === "composer-changed" || written?.reason === "no-input" ? "网页或草稿已变化，未写入。请重新发起回填。" : "未收到网页写入确认，请先检查输入框。", true);
          return;
        }
      }
      const check = verifyDraftFill(plan.text, written.text);
      if (!check.ok) {
        resetFillUi();
        setStatus("写入后读回的内容与预期不一致（预期 " + check.wanted.length + " 字符，实际 " + check.got.length + " 字符）。没有发送任何内容，请手动核对。", true);
        return;
      }
      resetFillUi();
      const label = pending.mode === "diff" ? "Diff " : "摘要";
      setStatus("已填入 " + pending.summary.text.length + " 个字符并读回校验通过；本插件不会自动发送。" + (pending.summary.truncated ? label + "已按上限截断。" : ""));
    } catch (error) {
      if (state.pendingFill === pending) {
        resetFillUi();
        setStatus("未能确认网页写入结果，请先检查输入框。" + errorText(error), true);
      }
    } finally {
      state.fillInFlight = false;
    }
  }
  async function pasteImport() {
    const { setMenuOpen, openPreview, setStatus } = actions;
    setMenuOpen(false);
    if (state.drafts.web.trim()) {
      openPreview(state.drafts.web, "web");
      return;
    }
    setStatus("请在交接预览里粘贴网页内容；也可以先从网页勾选消息再进入。");
    openPreview("", "web");
  }
  function renderToolbar() {
    const { navigate } = actions;
    if (!el.siteChips) return;
    el.siteChips.replaceChildren();
    for (const site of state.sites) {
      const chip = button(site.label);
      chip.className = "ekd-site";
      const current = normalizeUrl(site.url) === normalizeUrl(state.viewUrl);
      chip.setAttribute("aria-pressed", String(current));
      chip.title = site.url;
      chip.addEventListener("click", () => void navigate(site.url));
      el.siteChips.append(chip);
    }
    if (!state.sites.length) el.siteChips.append(node("span", "ekd-note", "没有常用站点"));
    if (el.address) el.address.value = state.viewUrl || state.lastWebUrl || "";
    if (el.backBtn) el.backBtn.disabled = !state.view;
    if (el.reloadBtn) el.reloadBtn.disabled = !state.view;
    if (el.extractBtn) {
      el.extractBtn.disabled = !state.view || state.busy === "extract" || state.summarize.busy;
      el.extractBtn.textContent = state.busy === "extract" ? "读取中…" : "直接提取";
    }
    if (el.summarizeExtractBtn) {
      el.summarizeExtractBtn.hidden = state.summarize.busy;
      el.summarizeExtractBtn.disabled = !state.view || state.busy === "extract" || state.summarize.busy;
      el.summarizeExtractBtn.textContent = "模型归纳";
    }
    if (el.cancelSummarizeBtn) {
      el.cancelSummarizeBtn.hidden = !state.summarize.busy;
    }
    if (el.webStatus) {
      el.webStatus.textContent = state.view ? "" : "选择上方站点，或从「更多」粘贴内容导入";
      el.webStatus.hidden = Boolean(state.view);
    }
    renderSiteEditors();
  }
  function renderSiteEditors() {
    const { persist } = actions;
    if (!el.siteEditorList) return;
    el.siteEditorList.replaceChildren();
    for (const site of state.sites) {
      const row = node("div", "ekd-item");
      const name = node("span", "ekd-grow", site.label);
      name.title = site.url;
      const remove = button("移除", "ekd-danger");
      remove.addEventListener("click", () => {
        const duplicated = state.sites.filter((item) => item.id === site.id).length > 1;
        state.sites = removeSite(state.sites, duplicated ? site.url : site.id);
        void persist(STORAGE_KEYS2.sites, state.sites);
        renderToolbar();
        renderSiteEditors();
      });
      row.append(name, remove);
      el.siteEditorList.append(row);
    }
    if (!state.sites.length) el.siteEditorList.append(node("p", "ekd-note", "站点列表为空；默认站点只在首次运行时写入。"));
  }
  function renderSummarizeSelect(selectNode) {
    const { document } = app;
    if (!selectNode) return;
    selectNode.replaceChildren();
    const list = state.local.models;
    if (!list.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "无可用归纳模型";
      selectNode.append(opt);
      selectNode.disabled = true;
      return;
    }
    for (const model of list) {
      const opt = document.createElement("option");
      opt.value = model.id;
      opt.textContent = model.name;
      selectNode.append(opt);
    }
    const wanted = state.summarize.model || state.local.model || list[0]?.id || "";
    state.summarize.model = wanted;
    selectNode.value = wanted;
    selectNode.disabled = state.summarize.busy;
  }
  function renderPicker() {
    const { document } = app;
    const extraction = state.extraction;
    if (!el.pickList) return;
    el.pickList.replaceChildren();
    el.pickNotice.textContent = extraction?.notice || "";
    renderSummarizeSelect(el.pickSummarizeModel);
    if (!extraction) {
      updatePickCount();
      return;
    }
    for (const message of extraction.messages) {
      const label = document.createElement("label");
      label.className = "ekd-check";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = state.selected.has(message.id);
      box.addEventListener("change", () => {
        if (box.checked) state.selected.add(message.id);
        else state.selected.delete(message.id);
        updatePickCount();
      });
      const body = node("span", "");
      const roleTag = isPlanningMessage(message) && message.role === "assistant" ? (message.label || "助手") + " · 规划内容" : message.label || "";
      body.append(node("strong", "", roleTag), document.createTextNode("\n"), node("span", "", message.text.slice(0, 300)));
      label.append(box, body);
      el.pickList.append(label);
    }
    if (extraction.truncated) el.pickList.append(node("p", "ekd-note", "内容过长，已按上限截断。"));
    updatePickCount();
  }
  function updatePickCount() {
    if (!el.pickCount) return;
    const total = state.extraction?.messages.length || 0;
    const empty = state.selected.size === 0;
    el.pickCount.textContent = "已选 " + state.selected.size + " / " + total;
    if (el.pickGo) el.pickGo.disabled = empty || state.summarize.busy;
    if (el.pickSummarizeBtn) {
      el.pickSummarizeBtn.hidden = state.summarize.busy;
      el.pickSummarizeBtn.disabled = empty || !state.local.models.length;
    }
    if (el.pickCancelSummarizeBtn) {
      el.pickCancelSummarizeBtn.hidden = !state.summarize.busy;
    }
  }
  function siteChips() {
    const wrap = node("div", "ekd-sites");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "站点快切");
    return wrap;
  }
  function buildBar() {
    const { document } = app;
    const { setSource, pageAction, cancelSummarize, resetThread, renderThread, setStatus, setMenuOpen, renderHistory, loadThreads, refreshCurrentUrl, scheduleSync, navigate, persist, openExternal, closePopout, popOut } = actions;
    const bar = node("div", "ekd-bar");
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "规划工具条");
    const sourceGroup = node("div", "ekd-src");
    sourceGroup.setAttribute("role", "group");
    sourceGroup.setAttribute("aria-label", "规划来源");
    el.sourceButtons = {};
    for (const [id, label] of [["web", "网页"], ["local", "本地"]]) {
      if (id === "web" && !webAvailable) continue;
      const item = button(label);
      item.setAttribute("aria-pressed", String(state.source === id));
      item.addEventListener("click", () => setSource(id));
      el.sourceButtons[id] = item;
      sourceGroup.append(item);
    }
    bar.append(sourceGroup);
    const webTools = node("div", "ekd-tools");
    el.webTools = webTools;
    el.backBtn = iconButton("back", "后退");
    el.backBtn.addEventListener("click", () => void pageAction("back", "后退"));
    el.reloadBtn = iconButton("reload", "刷新");
    el.reloadBtn.addEventListener("click", () => void pageAction("reload", "刷新"));
    el.siteChips = siteChips();
    el.extractBtn = button("直接提取", "ekd-outline", "按站点去噪提取页面对话，勾选后直接交接（不经模型归纳）");
    el.extractBtn.addEventListener("click", () => void extract({ summarize: false }));
    el.summarizeExtractBtn = button("模型归纳", "ekd-primary", "提取页面对话并由模型归纳提炼规划方案（可选项）");
    el.summarizeExtractBtn.addEventListener("click", () => void extract({ summarize: true }));
    el.cancelSummarizeBtn = button("取消归纳", "ekd-danger", "取消正在进行的模型归纳");
    el.cancelSummarizeBtn.hidden = true;
    el.cancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    webTools.append(el.backBtn, el.reloadBtn, el.siteChips, el.extractBtn, el.summarizeExtractBtn, el.cancelSummarizeBtn);
    bar.append(webTools);
    const localTools = node("div", "ekd-tools");
    el.localTools = localTools;
    el.threadTitle = node("span", "ekd-chip", "新规划");
    const newThread = button("新建规划");
    el.newThread = newThread;
    newThread.addEventListener("click", () => {
      if (localRunLocked(state.local)) return;
      resetThread();
      renderThread();
      setStatus("");
      el.draft.focus();
    });
    localTools.append(el.threadTitle, newThread);
    bar.append(localTools);
    const more = node("div", "ekd-more");
    el.moreBtn = iconButton("more", "更多");
    el.moreBtn.setAttribute("aria-haspopup", "true");
    el.moreBtn.setAttribute("aria-expanded", "false");
    el.menu = node("div", "ekd-menu");
    el.menu.hidden = true;
    el.menu.setAttribute("role", "menu");
    el.moreBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = el.menu.hidden;
      setMenuOpen(open);
      if (open) {
        renderHistory();
        void loadThreads();
        if (webAvailable) {
          renderSiteEditors();
          el.address.value = state.viewUrl || state.lastWebUrl || "";
          el.address.focus();
          void refreshCurrentUrl();
        }
      }
      scheduleSync();
    });
    el.menu.addEventListener("click", (event) => event.stopPropagation());
    const addressLabel = document.createElement("label");
    addressLabel.append(node("span", "", "地址（仅 http/https）"));
    el.address = document.createElement("input");
    el.address.type = "url";
    el.address.placeholder = "https://";
    el.address.setAttribute("inputmode", "url");
    el.address.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      setMenuOpen(false);
      void navigate(el.address.value);
    });
    const go = button("打开");
    go.addEventListener("click", () => {
      setMenuOpen(false);
      void navigate(el.address.value);
    });
    const addressRow = node("div", "ekd-row");
    addressRow.append(el.address, go);
    addressLabel.append(addressRow);
    if (webAvailable) el.menu.append(addressLabel, node("div", "ekd-sep"), node("p", "ekd-note", "常用站点"));
    el.siteEditorList = node("div", "ekd-list");
    if (webAvailable) el.menu.append(el.siteEditorList);
    const addRow = node("div", "ekd-row");
    el.newSiteLabel = document.createElement("input");
    el.newSiteLabel.placeholder = "名称";
    el.newSiteLabel.setAttribute("aria-label", "站点名称");
    el.newSiteUrl = document.createElement("input");
    el.newSiteUrl.placeholder = "https://";
    el.newSiteUrl.setAttribute("aria-label", "站点地址");
    el.newSiteUrl.setAttribute("inputmode", "url");
    const add = iconButton("plus", "添加站点");
    add.addEventListener("click", () => {
      const result = addSite(state.sites, { label: el.newSiteLabel.value, url: el.newSiteUrl.value });
      if (!result.ok) {
        setStatus(result.error, true);
        return;
      }
      state.sites = result.sites;
      el.newSiteLabel.value = "";
      el.newSiteUrl.value = "";
      void persist(STORAGE_KEYS2.sites, state.sites);
      renderToolbar();
      renderSiteEditors();
      setStatus("站点已添加");
    });
    addRow.append(el.newSiteLabel, el.newSiteUrl, add);
    if (webAvailable) el.menu.append(addRow, node("div", "ekd-sep"));
    const paste = button("粘贴内容导入");
    paste.addEventListener("click", () => void pasteImport());
    const fillSummary = button("把会话摘要填入网页");
    fillSummary.addEventListener("click", () => void pickSessionForFill("summary"));
    const fillDiff = button("把会话 Diff 填入网页");
    fillDiff.addEventListener("click", () => void pickSessionForFill("diff"));
    el.menu.append(paste);
    if (webAvailable) el.menu.append(fillSummary, fillDiff, node("p", "ekd-note", "只填入输入框并读回校验，不发送、不读取网页回复。"));
    if (webAvailable || windowHost) el.menu.append(node("div", "ekd-sep"), node("p", "ekd-note", "窗口"));
    const external = button("在系统浏览器打开");
    external.addEventListener("click", () => {
      setMenuOpen(false);
      void openExternal();
    });
    if (webAvailable) el.menu.append(external);
    if (surface === "popout") {
      const closeWindow = button("关闭窗口");
      closeWindow.addEventListener("click", () => void closePopout());
      el.menu.append(closeWindow);
    } else if (windowHost) {
      const popout = button("弹出独立窗口");
      popout.title = "在独立窗口里继续这个规划面板；原右侧面板会关闭，插件不会被停用";
      popout.addEventListener("click", () => void popOut());
      el.menu.append(popout);
    }
    el.menu.append(node("div", "ekd-sep"), node("p", "ekd-note", "规划线程"));
    el.historyList = node("div", "ekd-list");
    el.menu.append(el.historyList);
    el.menu.append(node("p", "ekd-note", GAPS2.directory));
    more.append(el.moreBtn, el.menu);
    bar.append(more);
    return bar;
  }
  function buildWebPane() {
    const { openPreview, setDraft, flushDrafts, applyChrome } = actions;
    const pane = node("div", "ekd-view");
    el.webPane = pane;
    el.viewport = node("div", "ekd-view");
    el.viewport.setAttribute("aria-label", "网页内容");
    el.fallback = node("div", "ekd-fallback");
    el.fallbackText = node("p", "");
    const switchToLocal = button("换来源", "ekd-outline");
    switchToLocal.addEventListener("click", () => actions.setSource("local"));
    el.fallback.append(node("strong", "", "网页视图不可用"), el.fallbackText, switchToLocal);
    el.fallback.hidden = true;
    el.webStatus = node("div", "ekd-status ekd-web-status");
    el.fillChoice = node("div", "ekd-menu ekd-inline-picker");
    el.fillChoice.hidden = true;
    el.fillChoice.dataset.ekdPicker = "fill-choice";
    el.fillChoice.setAttribute("aria-label", "选择填入方式");
    el.sessionPicker = node("div", "ekd-menu ekd-inline-picker");
    el.sessionPicker.hidden = true;
    el.sessionPicker.dataset.ekdPicker = "session";
    el.sessionPicker.setAttribute("aria-label", "选择代码会话");
    el.sessionPickerList = node("div", "ekd-list");
    el.webDraft = node("div", "ekd-draftbar");
    el.webDraft.hidden = true;
    el.webDraftText = node("span", "ekd-grow", "");
    const resume = button("继续编辑");
    el.webDraftResume = resume;
    resume.addEventListener("click", () => openPreview(state.drafts.web, "web"));
    const clear = button("清空草稿", "ekd-danger");
    el.webDraftClear = clear;
    clear.addEventListener("click", () => {
      setDraft("web", "");
      flushDrafts();
      applyChrome();
    });
    el.webDraft.append(el.webDraftText, resume, clear);
    pane.append(el.viewport, el.webStatus, el.fallback, el.webDraft, el.fillChoice, el.sessionPicker);
    return pane;
  }
  function buildPickPane() {
    const { document } = app;
    const { applyChrome, openPreview, summarizeToPreview, cancelSummarize } = actions;
    const pane = node("div", "ekd-view");
    el.pickPane = pane;
    const head = node("div", "ekd-bar");
    head.append(node("strong", "", "提取结果"));
    el.pickCount = node("span", "ekd-chip", "已选 0 / 0");
    const spacer = node("span", "ekd-spacer");
    spacer.style.flex = "1 1 auto";
    const back = button("返回");
    back.addEventListener("click", () => {
      state.pickOpen = false;
      applyChrome();
    });
    head.append(el.pickCount, spacer, back);
    const filterBar = node("div", "ekd-subbar");
    const onlyPlan = button("仅选规划内容", "ekd-filter-btn", "只勾选助手回复中的规划正文，跳过提问与寒暄");
    onlyPlan.addEventListener("click", () => {
      if (!state.extraction) return;
      state.selected = selectPlanningIds(state.extraction.messages);
      renderPicker();
    });
    const onlyLatest = button("仅选最新回复", "ekd-filter-btn", "只勾选最后一条助手回复");
    onlyLatest.addEventListener("click", () => {
      const list = state.extraction?.messages || [];
      const lastAssistant = [...list].reverse().find((item) => item.role === "assistant") || list[list.length - 1];
      state.selected = lastAssistant ? /* @__PURE__ */ new Set([lastAssistant.id]) : /* @__PURE__ */ new Set();
      renderPicker();
    });
    const selectAll = button("全选", "ekd-filter-btn");
    selectAll.addEventListener("click", () => {
      state.selected = new Set((state.extraction?.messages || []).map((item) => item.id));
      renderPicker();
    });
    const clearAll = button("清空", "ekd-filter-btn");
    clearAll.addEventListener("click", () => {
      state.selected = /* @__PURE__ */ new Set();
      renderPicker();
    });
    filterBar.append(onlyPlan, onlyLatest, selectAll, clearAll);
    const actionBar = node("div", "ekd-subbar");
    el.pickSummarizeModel = document.createElement("select");
    el.pickSummarizeModel.setAttribute("aria-label", "归纳模型");
    el.pickSummarizeModel.title = "选择用于归纳提炼规划内容的模型（可选功能）";
    el.pickSummarizeModel.addEventListener("change", () => {
      state.summarize.model = el.pickSummarizeModel.value;
    });
    const actionSpacer = node("span", "ekd-spacer");
    actionSpacer.style.flex = "1 1 auto";
    el.pickGo = button("直接交接所选", "ekd-outline", "不经过模型归纳，直接将所选去噪内容带入交接预览");
    el.pickGo.addEventListener("click", () => {
      const rawText = selectedHandoffText();
      if (!rawText) return;
      openPreview(rawText, "web", { rawText, variant: "raw", site: state.extraction?.site || "" });
    });
    el.pickSummarizeBtn = button("模型归纳后交接", "ekd-primary", "用所选模型把勾选内容提炼为结构化规划后再进入交接预览");
    el.pickSummarizeBtn.addEventListener("click", () => {
      const rawText = selectedHandoffText();
      if (!rawText) return;
      void summarizeToPreview(rawText, { site: state.extraction?.site || "", fallbackToPicker: false });
    });
    el.pickCancelSummarizeBtn = button("取消归纳", "ekd-danger");
    el.pickCancelSummarizeBtn.hidden = true;
    el.pickCancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    actionBar.append(el.pickSummarizeModel, actionSpacer, el.pickGo, el.pickSummarizeBtn, el.pickCancelSummarizeBtn);
    const scroll = node("div", "ekd-scroll");
    el.pickNotice = node("p", "ekd-note");
    el.pickList = node("div", "ekd-list");
    scroll.append(el.pickNotice, el.pickList);
    pane.append(head, filterBar, actionBar, scroll);
    return pane;
  }
  return { extract, selectedMessages, selectedHandoffText, loadSessions, resetFillUi, pickSessionForFill, renderSessionPicker, prepareFill, renderFillChoice, writeFill, pasteImport, renderToolbar, renderSiteEditors, renderSummarizeSelect, renderPicker, updatePickCount, siteChips, buildBar, buildWebPane, buildPickPane };
}

// plugins/planner-src/src/ui/dom.js
function nearBottom(element) {
  if (!element) return true;
  return element.scrollHeight - element.scrollTop - element.clientHeight < 48;
}
function clockText(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}
function createDom(getDocument) {
  function node(tag, className = "", text = "") {
    const element = getDocument().createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  function icon(name) {
    const paths = {
      back: "M10 5l-5 5 5 5M5 10h9",
      reload: "M4 8a6 6 0 1 1 2 4.4M4 4v4h4",
      more: "M4 4h8M4 8h8M4 12h8",
      extract: "M7 3h4l3 3v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M8 3v3h3",
      close: "M4 4l8 8M12 4l-8 8",
      send: "M3 8h9M8 4l4 4-4 4",
      stop: "M5 5h6v6H5z",
      check: "M3 8l3 3 5-6",
      plus: "M8 4v8M4 8h8",
      copy: "M5 5h6v7H5zM3 3h6v2"
    };
    const svg = getDocument().createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = getDocument().createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", paths[name] || paths.more);
    svg.append(path);
    return svg;
  }
  function button(label, className = "", title = "") {
    const element = node("button", className);
    element.type = "button";
    element.textContent = label;
    if (title) element.title = title;
    return element;
  }
  function iconButton(name, label) {
    const element = button("", "ekd-icon");
    element.setAttribute("aria-label", label);
    element.title = label;
    element.append(icon(name));
    return element;
  }
  function field(label, control) {
    const wrapper = node("label", "ekd-field");
    wrapper.append(node("span", "", label), control);
    return wrapper;
  }
  function appendPlanInline(element, text) {
    const inline = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let index = 0;
    for (const match of text.matchAll(inline)) {
      element.append(getDocument().createTextNode(text.slice(index, match.index)));
      const code = match[0][0] === "`";
      element.append(node(code ? "code" : "strong", "", match[0].slice(code ? 1 : 2, code ? -1 : -2)));
      index = match.index + match[0].length;
    }
    element.append(getDocument().createTextNode(text.slice(index)));
  }
  function planBlockView(block, onCode) {
    if (block.type === "code") {
      const pre = node("pre", "ekd-code");
      pre.append(node("code", "", block.code));
      const send = button("交接此段");
      send.addEventListener("click", () => onCode(block.code));
      pre.append(send);
      return pre;
    }
    if (block.type === "table") {
      const frame = node("div", "ekd-plan-table");
      frame.tabIndex = 0;
      frame.setAttribute("aria-label", "规划表格");
      const table = node("table");
      const header = node("thead");
      const body = node("tbody");
      const appendRow = (parent, tag, cells) => {
        const row = node("tr");
        for (const text of cells) {
          const cell = node(tag);
          if (tag === "th") cell.scope = "col";
          appendPlanInline(cell, text);
          row.append(cell);
        }
        parent.append(row);
      };
      appendRow(header, "th", block.header);
      for (const row of block.rows) appendRow(body, "td", row);
      table.append(header, body);
      frame.append(table);
      return frame;
    }
    if (block.type === "list") {
      const lists = node("div", "ekd-plan-lists");
      const stack = [];
      for (const item of block.items) {
        while (stack.length && stack.at(-1).indent > item.indent) stack.pop();
        let level = stack.at(-1);
        if (level?.indent === item.indent && level.ordered !== Boolean(item.order)) {
          stack.pop();
          level = stack.at(-1);
        }
        if (!level || level.indent < item.indent) {
          const list = node(item.order ? "ol" : "ul");
          if (item.order) list.start = item.order;
          (level?.last || lists).append(list);
          level = { indent: item.indent, ordered: Boolean(item.order), list, last: null };
          stack.push(level);
        }
        const entry = node("li");
        if (item.order) entry.value = item.order;
        appendPlanInline(entry, item.text);
        level.list.append(entry);
        level.last = entry;
      }
      return lists;
    }
    const element = node(block.type === "heading" ? "h" + Math.min(6, block.level + 1) : "p");
    appendPlanInline(element, block.text);
    return element;
  }
  return { node, button, iconButton, field, planBlockView };
}
function shouldCloseMenuOnInteraction(event, menu, moreBtn) {
  if (!menu || menu.hidden) return false;
  if (event?.type === "keydown") return event.key === "Escape";
  if (event?.type !== "pointerdown" && event?.type !== "focusin") return false;
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  if (path.length) return !path.includes(menu) && !(moreBtn && path.includes(moreBtn));
  const target = event.target;
  if (!target) return false;
  if (typeof menu.contains === "function" && menu.contains(target)) return false;
  if (moreBtn && typeof moreBtn.contains === "function" && moreBtn.contains(target)) return false;
  return true;
}

// plugins/planner-src/src/ui/local-pane.js
function createLocalPane(app) {
  const { el, state, node, button, surface, planBlockView, pluginId, iconButton } = app;
  const { actions: panelActions } = app;
  let renderedThread = null;
  let modelChoices = null;
  let effortChoicesKey = null;
  let threadFooter = null;
  const messageViews = /* @__PURE__ */ new Map();
  function renderThread() {
    const { document } = app;
    const { retryLocal, renderScope } = panelActions;
    renderScope();
    if (!el.threadList) return;
    const stickToBottom = el.threadScroll && nearBottom(el.threadScroll);
    const thread = state.local.thread;
    const effortState = effortSelectionState(state.local);
    if (renderedThread !== (thread?.id || "")) {
      renderedThread = thread?.id || "";
      messageViews.clear();
      el.threadList.replaceChildren();
      threadFooter = node("div", "ekd-list");
      el.threadList.append(threadFooter);
      if (!thread) {
        const empty = node("div", "ekd-empty");
        empty.append(node("strong", "", "从一个目标开始"), node("span", "", "在下方写下想解决的问题和希望达成的结果。"));
        threadFooter.append(empty);
      }
    }
    if (thread) {
      const messages = thread.messages || [];
      const ids = new Set(messages.map((item) => item.id));
      for (const [id, view] of messageViews) {
        if (ids.has(id)) continue;
        view.wrapper.remove();
        messageViews.delete(id);
      }
      let cursor = el.threadList.firstElementChild;
      for (const message of messages) {
        let view = messageViews.get(message.id);
        if (!view) {
          view = messageView(message);
          messageViews.set(message.id, view);
        }
        view.update(message, thread.status === "running" && message === messages.at(-1));
        if (view.wrapper !== cursor) el.threadList.insertBefore(view.wrapper, cursor || threadFooter);
        cursor = view.wrapper.nextElementSibling;
      }
      const approval = thread.approval;
      const error = thread.error || "";
      const canContinue = threadCanContinue(thread);
      const footerKey = JSON.stringify([approval?.id, error, canContinue, thread.status]);
      if (threadFooter.dataset.revisionKey !== footerKey) {
        threadFooter.dataset.revisionKey = footerKey;
        threadFooter.replaceChildren();
        if (approval) threadFooter.append(approvalCard(approval));
        if (error) {
          const banner = node("div", thread.status === "truncated" ? "ekd-status" : "ekd-status is-error", error);
          banner.setAttribute("role", "status");
          threadFooter.append(banner);
        }
        if (canContinue) {
          const retry2 = button(thread.status === "truncated" ? "从截断处继续" : thread.status === "quota" ? "解除等待后继续" : "继续生成");
          retry2.classList.add("ekd-retry");
          retry2.addEventListener("click", () => void retryLocal());
          const row = node("div", "ekd-row");
          row.append(retry2);
          if (thread.status === "quota") {
            const stop2 = button("解除额度等待");
            stop2.classList.add("ekd-release-quota");
            stop2.addEventListener("click", () => void panelActions.stopLocal());
            row.append(stop2);
          }
          threadFooter.append(row);
        }
      }
      const retry = threadFooter.querySelector(".ekd-retry");
      if (retry) retry.disabled = localRunLocked(state.local) || effortState.invalid;
      const stop = threadFooter.querySelector(".ekd-release-quota");
      if (stop) stop.disabled = localRunLocked(state.local);
    }
    const status = thread?.status || "";
    if (el.runStatus) {
      el.runStatus.textContent = status === "running" ? "生成中…" : status === "quota" ? "等待额度恢复" : status === "truncated" ? "输出已截断" : status === "error" ? "上次未完成" : status === "stopped" ? "已停止" : state.local.operation === "send" ? "准备生成…" : "";
      el.runStatus.hidden = !el.runStatus.textContent;
    }
    if (el.stopBtn) {
      el.stopBtn.hidden = status !== "running";
      el.stopBtn.disabled = state.local.stopping;
    }
    if (el.sendBtn) {
      el.sendBtn.disabled = localRunLocked(state.local) || status === "quota" || effortState.invalid;
      el.sendBtn.textContent = state.local.operation === "send" ? "发送中…" : "发送";
    }
    if (el.threadTitle) el.threadTitle.textContent = thread?.title || "新规划";
    if (el.newThread) el.newThread.disabled = localRunLocked(state.local);
    if (el.workspace) {
      const workspace = thread?.workspace || "";
      el.workspace.textContent = workspace || (surface === "popout" ? "首轮使用弹出时的项目目录" : "首轮使用当前项目目录");
      el.workspace.title = workspace;
    }
    const locked = localRunLocked(state.local) || status === "quota";
    if (el.modelSelect) {
      const models = state.local.models;
      const saved = state.local.model;
      const missing = saved && !models.some((model) => model.id === saved) ? saved : "";
      if (!modelChoices || modelChoices.list !== models || modelChoices.missing !== missing) {
        modelChoices = { list: models, missing };
        const choices = missing ? [...models, { id: saved, name: saved + "（目录未列出）" }] : models;
        el.modelSelect.replaceChildren();
        for (const model of choices.length ? choices : [{ id: "", name: "没有可用模型" }]) {
          const option = document.createElement("option");
          option.value = model.id;
          option.textContent = model.name;
          el.modelSelect.append(option);
        }
      }
      el.modelSelect.value = saved;
      el.modelSelect.disabled = locked || !models.length;
    }
    if (el.effortSelect) {
      const nextKey = JSON.stringify([effortState.supported, effortState.effort, effortState.invalid]);
      if (effortChoicesKey !== nextKey) {
        effortChoicesKey = nextKey;
        el.effortSelect.replaceChildren();
        const add = (value, label, disabled = false) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          option.disabled = disabled;
          el.effortSelect.append(option);
        };
        add("", "思考：跟随模型默认");
        for (const level of effortState.supported) add(level, "思考：" + level);
        if (effortState.effort && !effortState.supported.includes(effortState.effort)) {
          add(effortState.effort, effortState.effort + (effortState.invalid ? "（不支持）" : "（待核对）"), true);
        }
      }
      el.effortSelect.hidden = !effortState.supported.length && !effortState.effort;
      el.effortSelect.value = effortState.effort;
      el.effortSelect.disabled = locked || !state.local.models.length && !effortState.invalid;
      el.effortSelect.classList.toggle("is-invalid", effortState.invalid);
      el.effortSelect.setAttribute("aria-invalid", String(effortState.invalid));
      el.effortSelect.title = effortState.invalid ? effortState.message : "本地规划思考程度";
    }
    if (el.effortNotice) {
      el.effortNotice.hidden = !effortState.invalid;
      el.effortNotice.textContent = effortState.message;
    }
    if (el.presetSelect) {
      el.presetSelect.value = state.local.preset;
      el.presetSelect.disabled = locked;
    }
    if (el.customRow) el.customRow.hidden = state.local.preset !== "custom";
    for (const [key, control] of Object.entries({ context: el.customContext, skills: el.customSkills, tools: el.customTools, readOnly: el.customReadOnly })) {
      if (!control) continue;
      control.checked = key === "readOnly" && !state.local.custom.tools || state.local.custom[key];
      control.disabled = locked || key === "readOnly" && !state.local.custom.tools;
    }
    if (stickToBottom && state.local.thread) {
      el.threadScroll.scrollTop = el.threadScroll.scrollHeight;
    }
  }
  function messageView(message) {
    const { document, navigator, window } = app;
    const { openPreview } = panelActions;
    const mine = message.role === "user";
    const wrapper = node("article", "ekd-msg" + (mine ? " is-mine" : ""));
    wrapper.dataset.messageId = message.id;
    const head = node("div", "ekd-msg-head");
    head.append(node("span", "ekd-who", mine ? "你" : message.role === "assistant" ? "规划" : message.role === "tool" ? "工具" : String(message.role || "")));
    if (message.at) {
      const time = document.createElement("time");
      time.dateTime = message.at;
      time.textContent = clockText(message.at);
      head.append(time);
    }
    wrapper.append(head);
    const details = node("details", "ekd-tool ekd-reasoning");
    const reasoning = node("div");
    const text = node("div");
    reasoning.append(text);
    details.append(node("summary", "", "思考过程"), reasoning);
    const content = node("div", mine ? "ekd-msg-text" : "ekd-plan-text");
    wrapper.append(details, content);
    const actions = node("div", "ekd-msg-actions");
    const copy = button("复制");
    const pick = button("选择交接");
    let current = null;
    let rendered = [];
    const markdown = createPlanMarkdownCache();
    const handoffMessage = (item) => openPreview(buildHandoffText([item], /* @__PURE__ */ new Set([item.id]), { sessionTitle: state.local.thread?.title }), "local");
    copy.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard) throw new Error("当前宿主没有剪贴板接口");
        await navigator.clipboard.writeText(current.text || "");
        copy.textContent = "已复制";
      } catch {
        copy.textContent = "复制失败";
      }
      window.setTimeout(() => {
        copy.textContent = "复制";
      }, 1600);
    });
    pick.addEventListener("click", () => handoffMessage(current));
    actions.append(copy, pick);
    wrapper.append(actions);
    return {
      wrapper,
      update(next, streaming) {
        const previous = current;
        current = next;
        const thinking = Boolean(next.reasoning && !next.tool);
        details.toggleAttribute("data-streaming", thinking && streaming);
        if (!previous || previous.reasoning !== next.reasoning || previous.tool !== next.tool || next.tool && previous.text !== next.text) {
          details.hidden = !next.reasoning && !next.tool;
          details.toggleAttribute("data-ekdp-thinking", thinking);
          reasoning.toggleAttribute("data-ekdp-thinking-body", thinking);
          if (thinking) reasoning.setAttribute("data-ekdp-thinking-source", next.reasoning);
          else reasoning.removeAttribute("data-ekdp-thinking-source");
          details.firstElementChild.textContent = next.tool ? "工具 · " + next.tool : "思考过程";
          text.textContent = next.tool ? next.text || "" : next.reasoning || "";
        }
        actions.hidden = !next.text?.trim();
        const hideEmpty = !next.text?.trim() && !next.reasoning && !next.tool;
        wrapper.hidden = hideEmpty;
        if (next.tool || previous?.text === next.text) return;
        if (mine) {
          content.textContent = next.text || "";
          return;
        }
        const { blocks, retained } = markdown.update(next.text || "");
        const updated = rendered.slice(0, retained);
        for (let index = retained; index < blocks.length; index++) {
          const block = blocks[index];
          const key = JSON.stringify(block);
          const cached = rendered[index];
          if (key === cached?.key) {
            updated.push(cached);
            continue;
          }
          const view = planBlockView(block, (code) => handoffMessage({ ...current, text: code, label: "代码段" }));
          content.insertBefore(view, cached?.view || null);
          cached?.view.remove();
          updated.push({ key, view });
        }
        for (const entry of rendered.slice(updated.length)) entry.view.remove();
        rendered = updated;
      }
    };
  }
  function approvalCard(approval) {
    const { approveLocal } = panelActions;
    const card = node("div", "ekd-msg");
    card.append(node("strong", "", "需要审批：" + (approval.title || "工具写入")));
    if (state.local.thread?.workspace) card.append(node("div", "ekd-workspace", "工作目录 · " + state.local.thread.workspace));
    if (approval.detail) card.append(node("div", "ekd-msg-text", approval.detail));
    const row = node("div", "ekd-row");
    const allow = button("允许", "ekd-primary");
    allow.addEventListener("click", () => void approveLocal(approval.id, true));
    const deny = button("拒绝", "ekd-danger");
    deny.addEventListener("click", () => void approveLocal(approval.id, false));
    row.append(allow, deny);
    card.append(row);
    return card;
  }
  function renderHistory() {
    const { document } = app;
    const { renameThread, openThread, deleteThread } = panelActions;
    if (!el.historyList) return;
    el.historyList.replaceChildren();
    if (!state.local.threads.length) {
      el.historyList.append(node("p", "ekd-note", "还没有本插件创建的规划线程。"));
      return;
    }
    const totalThreads = state.local.threads.length;
    const visibleThreads = state.local.showAllThreads ? state.local.threads : state.local.threads.slice(0, 12);
    for (const thread of visibleThreads) {
      const row = node("div", "ekd-item");
      const actions = threadActions(thread, pluginId);
      if (state.local.renamingId === thread.id) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "ekd-grow";
        input.value = state.local.renameDraft;
        input.setAttribute("aria-label", "规划标题");
        input.maxLength = 200;
        input.title = "最多 200 字节，中文约 66 个字";
        input.addEventListener("input", () => {
          state.local.renameDraft = input.value;
        });
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void renameThread(thread.id, input.value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            cancelRename();
          }
        });
        const save = button("保存", "ekd-primary");
        save.disabled = state.local.renameBusy;
        save.addEventListener("click", () => void renameThread(thread.id, input.value));
        const cancel = button("取消");
        cancel.addEventListener("click", () => cancelRename());
        row.append(input, save, cancel);
        el.historyList.append(row);
        queueMicrotask(() => input.focus());
        continue;
      }
      const open = button("", "ekd-grow");
      open.textContent = String(thread.title || "未命名规划");
      open.title = thread.title || "";
      open.addEventListener("click", () => void openThread(thread.id));
      row.append(open, node("small", "", String(thread.status || "")));
      if (state.local.confirmingDelete === thread.id) {
        const yes = button("确认删除", "ekd-danger");
        yes.addEventListener("click", () => void deleteThread(thread.id));
        const no = button("取消");
        no.addEventListener("click", () => {
          state.local.confirmingDelete = "";
          renderHistory();
        });
        row.append(yes, no);
      } else {
        const rename = button("重命名");
        rename.disabled = !actions.canRename || state.local.renameBusy;
        rename.title = actions.canRename ? "修改这个规划线程的标题" : "只能重命名本插件创建的规划线程";
        rename.addEventListener("click", () => startRename(thread));
        const remove = button("删除");
        remove.disabled = !actions.canDelete;
        remove.title = actions.canDelete ? "删除这个规划线程" : "只能删除本插件创建的规划线程";
        remove.addEventListener("click", () => {
          state.local.confirmingDelete = thread.id;
          renderHistory();
        });
        row.append(rename, remove);
      }
      el.historyList.append(row);
    }
    if (totalThreads > 12) {
      const toggle = button(
        state.local.showAllThreads ? "收起多余记录（仅显示前 12 条）" : `显示全部 ${totalThreads} 条`,
        "ekd-grow"
      );
      toggle.addEventListener("click", () => {
        state.local.showAllThreads = !state.local.showAllThreads;
        renderHistory();
      });
      const moreRow = node("div", "ekd-row");
      moreRow.append(toggle);
      el.historyList.append(moreRow);
    }
  }
  function startRename(thread) {
    state.local.renamingId = thread.id;
    state.local.renameDraft = String(thread.title || "");
    state.local.confirmingDelete = "";
    renderHistory();
  }
  function cancelRename() {
    state.local.renamingId = "";
    state.local.renameDraft = "";
    renderHistory();
  }
  function buildLocalPane() {
    const pane = node("div", "ekd-view");
    el.localPane = pane;
    el.threadScroll = node("div", "ekd-scroll");
    el.threadList = node("div", "ekd-list");
    renderedThread = null;
    modelChoices = null;
    effortChoicesKey = null;
    el.threadScroll.append(el.threadList);
    pane.append(el.threadScroll);
    return pane;
  }
  function buildComposer() {
    const { document } = app;
    const { setDraft, queueDrafts, sendLocal, changePlannerSettings, stopLocal } = panelActions;
    const composer = node("div", "ekd-composer");
    el.composer = composer;
    el.draft = document.createElement("textarea");
    el.draft.placeholder = "描述要规划的问题；Ctrl/Cmd+Enter 发送";
    el.draft.setAttribute("aria-label", "规划内容");
    el.draft.value = state.drafts.local;
    el.draft.addEventListener("input", () => {
      state.local.draftRevision++;
      setDraft("local", el.draft.value);
      queueDrafts();
    });
    el.draft.addEventListener("keydown", (event) => {
      if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void sendLocal();
      }
    });
    el.workspace = node("div", "ekd-workspace");
    composer.append(el.workspace, el.draft);
    const foot = node("div", "ekd-foot");
    el.runStatus = node("span", "ekd-status");
    el.runStatus.setAttribute("role", "status");
    el.runStatus.hidden = true;
    el.modelSelect = document.createElement("select");
    el.modelSelect.setAttribute("aria-label", "规划模型");
    el.modelSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.model = el.modelSelect.value;
      void changePlannerSettings();
    });
    effortChoicesKey = null;
    el.effortSelect = document.createElement("select");
    el.effortSelect.setAttribute("aria-label", "思考程度");
    el.effortSelect.hidden = true;
    el.effortSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.effort = el.effortSelect.value;
      void changePlannerSettings();
    });
    el.presetSelect = document.createElement("select");
    el.presetSelect.setAttribute("aria-label", "规划预设");
    for (const preset of PRESETS) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      option.title = preset.hint;
      el.presetSelect.append(option);
    }
    el.presetSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.preset = el.presetSelect.value;
      void changePlannerSettings();
    });
    el.stopBtn = iconButton("stop", "停止生成");
    el.stopBtn.hidden = true;
    el.stopBtn.addEventListener("click", () => void stopLocal());
    el.sendBtn = button("发送", "ekd-primary");
    el.sendBtn.addEventListener("click", () => void sendLocal());
    foot.append(el.modelSelect, el.effortSelect, el.presetSelect, el.runStatus, node("span", "ekd-spacer"), el.stopBtn, el.sendBtn);
    composer.append(foot);
    el.customRow = node("div", "ekd-foot");
    el.customRow.hidden = true;
    const toggle = (label, key) => {
      const wrap = document.createElement("label");
      wrap.className = "ekd-chip";
      wrap.style.display = "inline-flex";
      wrap.style.alignItems = "center";
      wrap.style.gap = "4px";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", () => {
        if (localRunLocked(state.local)) return;
        state.local.custom[key] = box.checked;
        void changePlannerSettings();
      });
      wrap.append(box, document.createTextNode(label));
      return { wrap, box };
    };
    const context = toggle("注入上下文", "context");
    const skills = toggle("加载 Skill", "skills");
    const tools = toggle("开放工具", "tools");
    el.customContext = context.box;
    el.customSkills = skills.box;
    el.customTools = tools.box;
    const readOnly = toggle("只读工具", "readOnly");
    el.customReadOnly = readOnly.box;
    el.customRow.append(context.wrap, skills.wrap, tools.wrap, readOnly.wrap);
    composer.append(el.customRow);
    el.effortNotice = node("div", "ekd-status is-error");
    el.effortNotice.setAttribute("role", "status");
    el.effortNotice.hidden = true;
    composer.append(el.effortNotice);
    return composer;
  }
  return { renderThread, messageView, approvalCard, renderHistory, startRename, cancelRename, buildLocalPane, buildComposer };
}

// plugins/planner-src/src/ui/preview.js
function createPreviewPane(app) {
  const { ctx, commands, sessions, handoff, state, el, node, button, field } = app;
  const { actions: panelActions } = app;
  function returnToPicker() {
    const { renderPicker } = panelActions;
    if (!state.extraction?.messages?.length) return;
    state.pickOpen = true;
    renderPicker();
  }
  function openPreview(text, from, extra = {}) {
    const { applyChrome, loadModels, setDraft, queueDrafts } = panelActions;
    const preserved = extra.preserveFields && state.preview ? state.preview : null;
    state.pickOpen = false;
    state.committed = null;
    state.previewSeq = (Number(state.previewSeq) || 0) + 1;
    state.previewDraftSeq = (Number(state.previewDraftSeq) || 0) + 1;
    const draftId = state.previewDraftSeq;
    const initialText = String(text || "");
    state.preview = {
      draftId,
      seq: state.previewSeq,
      text: initialText,
      rawText: typeof extra.rawText === "string" ? extra.rawText : from === "web" ? initialText : "",
      summarizedText: typeof extra.summarizedText === "string" ? extra.summarizedText : "",
      variant: extra.variant === "summary" ? "summary" : "raw",
      site: String(extra.site || state.extraction?.site || ""),
      from,
      target: preserved ? preserved.target : "",
      mode: preserved ? preserved.mode : defaultHandoffMode(""),
      cwd: preserved ? preserved.cwd : "",
      model: preserved ? preserved.model : pickHandoffModel(state.local.model, state.handoffModels),
      title: preserved ? preserved.title : "",
      confirmed: null,
      confirmedPayload: null
    };
    if (from === "web" && initialText) {
      setDraft("web", initialText);
      queueDrafts();
    }
    renderPreview();
    applyChrome();
    if (from === "example") return;
    void loadModels().then(() => {
      if (!state.preview || state.preview.draftId !== draftId) return;
      renderPreviewStructure(state.preview, { keepText: true });
      syncPreviewControls(state.preview);
    }).catch(() => {
    });
    void populatePreviewTargets(draftId);
    void populatePreviewModels(draftId);
  }
  async function populatePreviewModels(draftId = state.preview?.draftId) {
    const { loadHandoffModels } = panelActions;
    if (!el.previewModel) return;
    const list = await loadHandoffModels();
    if (!state.preview || draftId && state.preview.draftId !== draftId) return;
    if (!state.preview.model && !state.preview.confirmed && !state.preview.busy && !state.preview.committing) {
      state.preview.model = pickHandoffModel(state.local.model, list);
    }
    renderPreviewModels(state.preview.model, list);
    syncPreviewControls(state.preview);
  }
  async function populatePreviewTargets(draftId = state.preview?.draftId) {
    const { document } = app;
    const { loadSessions, setStatus: setStatus2 } = panelActions;
    if (!el.previewTarget) return;
    try {
      const sessions2 = await loadSessions(true);
      if (!state.preview || draftId && state.preview.draftId !== draftId) return;
      const fragment = document.createDocumentFragment();
      const fresh = document.createElement("option");
      fresh.value = "";
      fresh.textContent = "新会话";
      fragment.append(fresh);
      for (const session of sessions2) {
        const option = document.createElement("option");
        option.value = String(session.id);
        option.textContent = String(session.title || session.id);
        fragment.append(option);
      }
      el.previewTarget.replaceChildren(fragment);
      el.previewTarget.value = state.preview?.target || "";
    } catch (error) {
      setStatus2("读取会话列表失败：" + errorText(error), true);
    }
  }
  function previewValues() {
    if (!state.preview) return null;
    return {
      text: String(el.previewText?.value ?? state.preview.text),
      target: String(el.previewTarget?.value ?? state.preview.target),
      mode: String(el.previewMode?.value ?? state.preview.mode),
      cwd: String(el.previewCwd?.value ?? state.preview.cwd),
      model: String(el.previewModel?.value ?? state.preview.model),
      title: String(el.previewTitle?.value ?? state.preview.title)
    };
  }
  async function previewHandoff() {
    const current = previewValues();
    if (!current || state.preview?.from === "example") return;
    const payload = handoffInput(current);
    const nextSeq = Math.max(Number(state.previewSeq) || 0, Number(state.preview?.seq) || 0) + 1;
    state.previewSeq = nextSeq;
    if (!payload.text) {
      state.committed = null;
      state.preview = { ...state.preview, ...current, seq: nextSeq, confirmed: null, confirmedPayload: null, busy: false, error: "交接内容不能为空" };
      renderPreview();
      return;
    }
    state.committed = null;
    state.preview = { ...state.preview, ...current, seq: nextSeq, error: "", confirmed: null, confirmedPayload: null, busy: true };
    renderPreview();
    try {
      const confirmed = await handoff.preview(payload);
      if (!state.preview || state.preview.seq !== nextSeq) return;
      const latest = previewValues();
      if (!latest || !sameHandoffPayload(handoffInput(latest), payload)) {
        state.preview = { ...state.preview, ...latest, confirmed: null, confirmedPayload: null, busy: false };
        renderPreview();
        return;
      }
      state.preview = { ...state.preview, confirmed, confirmedPayload: payload, busy: false };
    } catch (error) {
      if (!state.preview || state.preview.seq !== nextSeq) return;
      state.preview = { ...state.preview, confirmed: null, confirmedPayload: null, busy: false, error: errorText(error) };
    }
    renderPreview();
  }
  const { setStatus } = panelActions;
  function exportMarkdown(event) {
    const preview = state.preview;
    const text = String(el.previewText?.value ?? preview?.text ?? "");
    if (!text.trim() || preview?.from !== "local" && preview?.from !== "web") {
      event.preventDefault();
      return;
    }
    const link = event.currentTarget;
    const win = app.document?.defaultView || globalThis;
    try {
      if (!("download" in link) || !win.URL?.createObjectURL || !win.URL.revokeObjectURL) {
        throw new Error("当前环境不支持文件下载");
      }
      const url = win.URL.createObjectURL(new win.Blob([text], { type: "text/markdown;charset=utf-8" }));
      link.href = url;
      win.setTimeout(() => {
        if (link.href === url) link.href = "#";
      }, 0);
      win.setTimeout(() => win.URL.revokeObjectURL(url), 1e4);
      setStatus("已请求下载 handoff.md，仅包含交接正文。");
    } catch (error) {
      event.preventDefault();
      if (!el.previewText?.disabled) {
        el.previewText?.focus?.();
        el.previewText?.select?.();
      }
      setStatus("无法发起下载（" + errorText(error) + "），请手动复制交接正文。", true);
    }
  }
  async function commitHandoff(onCommitted) {
    const preview = state.preview;
    if (!preview || preview.from === "example" || preview.committing || preview.busy || state.committed) return;
    const current = previewValues();
    if (!current) return;
    const payload = handoffInput(current);
    if (!preview.confirmed || !preview.confirmedPayload || !sameHandoffPayload(preview.confirmedPayload, payload)) {
      state.preview = {
        ...preview,
        ...current,
        confirmed: null,
        confirmedPayload: null,
        error: preview.confirmed ? "交接内容或目标已变更，请重新预览确认。" : "请先预览确认内容与目标。"
      };
      renderPreview();
      return;
    }
    const commitDraftId = preview.draftId || 0;
    state.preview = { ...preview, ...current, committing: true, error: "" };
    renderPreview();
    try {
      const result = await handoff.commit(payload);
      const sessionId = String(result?.sessionId || "");
      if (!sessionId) throw new Error("核心未返回会话标识，请核对交接结果");
      setStatus("已交接，会话 " + sessionId);
      if (!state.preview || commitDraftId && state.preview.draftId !== commitDraftId) return;
      state.committed = { sessionId, created: result?.created !== false };
      state.preview = { ...state.preview, committing: false, confirmed: null, confirmedPayload: null };
      onCommitted?.(preview, current);
      void refreshOpenButton();
    } catch (error) {
      if (!state.preview || commitDraftId && state.preview.draftId !== commitDraftId) return;
      state.preview = { ...state.preview, committing: false, error: errorText(error) };
    }
    renderPreview();
  }
  async function availableCommands() {
    try {
      return await commands?.list() || [];
    } catch {
      return [];
    }
  }
  async function refreshOpenButton() {
    const { scheduleSync } = panelActions;
    if (!el.openSessionBtn) return;
    const list = await availableCommands();
    const target = openTarget(list, state.committed?.sessionId || "");
    const view = openButtonState(target, { commands, sessions });
    el.openSessionBtn.dataset.mode = view.mode;
    el.openSessionBtn.disabled = view.disabled;
    el.openSessionBtn.textContent = view.label;
    el.openSessionBtn.title = view.title;
    scheduleSync();
  }
  async function openCommitted() {
    const { setStatus: setStatus2 } = panelActions;
    if (!state.committed) return;
    const list = await availableCommands();
    const target = openTarget(list, state.committed.sessionId);
    try {
      const result = await openSessionTarget({ commands, sessions }, target);
      setStatus2(result.via === "command" ? "已请求在同屏会话中打开 " + target.args.sessionId : "已在 Code 中打开会话 " + target.args.sessionId);
    } catch (error) {
      setStatus2("打开会话失败：" + errorText(error), true);
    }
  }
  function renderPreviewModels(selectedModel, list = state.handoffModels) {
    const { document } = app;
    if (!el.previewModel) return;
    el.previewModel.replaceChildren();
    const fallback = document.createElement("option");
    fallback.value = "";
    fallback.textContent = "默认（跟随官方客户端）";
    el.previewModel.append(fallback);
    for (const model of list) {
      const option = document.createElement("option");
      option.value = model.id;
      option.textContent = model.name;
      el.previewModel.append(option);
    }
    if (selectedModel && !list.some((model) => model.id === selectedModel)) {
      const option = document.createElement("option");
      option.value = selectedModel;
      option.textContent = selectedModel;
      el.previewModel.append(option);
    }
    el.previewModel.value = selectedModel || "";
  }
  function renderPreviewStructure(preview, options = {}) {
    const { renderSummarizeSelect } = panelActions;
    if (!preview || !el.previewPane) return;
    if (el.previewText && !options.keepText) el.previewText.value = preview.text;
    if (el.previewMode) {
      const inherit = el.previewInheritOption;
      inherit.disabled = !preview.target;
      inherit.hidden = !preview.target;
      el.previewMode.value = preview.mode;
    }
    if (el.previewTarget) el.previewTarget.value = preview.target;
    if (el.previewCwd) el.previewCwd.value = preview.cwd;
    if (el.previewTitle) el.previewTitle.value = preview.title;
    renderPreviewModels(preview.model, state.handoffModels);
    if (el.previewVariantBar) {
      const isWeb = preview.from === "web";
      el.previewVariantBar.hidden = !isWeb;
      if (isWeb) {
        renderSummarizeSelect(el.previewSummarizeModel);
        const hasBoth = Boolean(preview.summarizedText && preview.rawText);
        if (el.previewVariantLabel) {
          el.previewVariantLabel.textContent = hasBoth ? preview.variant === "summary" ? "当前：模型归纳版" : "当前：直接提取原文" : "当前：直接提取 / 粘贴原文";
        }
        if (el.previewToggleVariantBtn) {
          el.previewToggleVariantBtn.hidden = !hasBoth;
          el.previewToggleVariantBtn.disabled = state.summarize.busy || Boolean(preview.committing);
          el.previewToggleVariantBtn.textContent = preview.variant === "summary" ? "切回提取原文" : "切回模型归纳版";
        }
        if (el.previewRunSummarizeBtn) {
          el.previewRunSummarizeBtn.hidden = state.summarize.busy;
          el.previewRunSummarizeBtn.disabled = Boolean(preview.committing) || !state.local.models.length;
          el.previewRunSummarizeBtn.textContent = hasBoth ? "重新归纳" : "用模型归纳规划";
        }
        if (el.previewCancelSummarizeBtn) {
          el.previewCancelSummarizeBtn.hidden = !state.summarize.busy;
        }
      }
    }
  }
  function renderPreview() {
    const { scheduleSync } = panelActions;
    const preview = state.preview;
    if (!preview || !el.previewPane) return;
    renderPreviewStructure(preview);
    syncPreviewControls(preview);
    scheduleSync();
  }
  function syncPreviewControls(preview) {
    if (!preview || !el.previewPane) return;
    const example = preview.from === "example";
    const existing = Boolean(preview.target);
    if (el.previewTargetFields) el.previewTargetFields.hidden = example;
    if (el.previewOrigin) el.previewOrigin.textContent = example ? "示例方案" : "交接预览";
    if (el.previewSourceBtn) el.previewSourceBtn.hidden = example;
    const locked = Boolean(preview.committing);
    const summarizing = Boolean(state.summarize.busy);
    if (el.previewNewFields) el.previewNewFields.hidden = existing || example;
    if (el.previewExistingNote) el.previewExistingNote.hidden = !existing || example;
    if (el.previewText) {
      el.previewText.disabled = locked || summarizing;
      el.previewText.readOnly = example;
    }
    if (el.previewTarget) el.previewTarget.disabled = locked;
    if (el.previewMode) el.previewMode.disabled = locked;
    if (el.previewCwd) el.previewCwd.disabled = locked;
    if (el.previewTitle) el.previewTitle.disabled = locked;
    if (el.previewModel) el.previewModel.disabled = existing || locked;
    const currentValues = previewValues() || preview;
    const validConfirmed = preview.confirmed && preview.confirmedPayload && sameHandoffPayload(preview.confirmedPayload, handoffInput(currentValues)) ? preview.confirmed : null;
    if (el.previewConfirm) {
      el.previewConfirm.hidden = example || Boolean(state.committed);
      el.previewConfirm.disabled = Boolean(example || preview.busy || preview.committing || summarizing || state.committed);
      el.previewConfirm.textContent = preview.busy ? "预览中…" : "预览";
    }
    if (el.previewCommit) {
      el.previewCommit.hidden = !validConfirmed;
      el.previewCommit.disabled = Boolean(preview.committing || summarizing) || !validConfirmed;
      el.previewCommit.textContent = preview.committing ? "交接中…" : validConfirmed?.newSession ? "创建会话并交接" : "交接到已有会话";
    }
    const canExport = preview.from === "local" || preview.from === "web";
    if (el.previewExportBtn) {
      el.previewExportBtn.hidden = !canExport;
      const enabled = canExport && Boolean(currentValues.text.trim());
      el.previewExportBtn.setAttribute("aria-disabled", String(!enabled));
      if (enabled) el.previewExportBtn.setAttribute("href", "#");
      else el.previewExportBtn.removeAttribute("href");
    }
    if (el.previewExportHint) el.previewExportHint.hidden = !canExport;
    if (el.previewSummary) {
      el.previewSummary.hidden = !validConfirmed;
      el.previewSummary.textContent = validConfirmed ? "将写入：" + (validConfirmed.newSession ? "新会话" : "会话 " + validConfirmed.targetId) + " · 模式 " + (validConfirmed.mode === "inherit" ? "保留会话模式" : validConfirmed.mode) + " · " + validConfirmed.bytes + " 字节" : "";
    }
    if (el.previewError) {
      el.previewError.hidden = !preview.error;
      el.previewError.textContent = preview.error || "";
    }
    if (el.previewResult) {
      el.previewResult.hidden = !state.committed;
      if (state.committed) {
        el.previewResultText.textContent = "已交接，会话 ID：" + state.committed.sessionId + (state.committed.created ? "（新建）" : "（已有会话）");
      }
    }
  }
  /*! // --- skeleton */
  function buildPreviewPane() {
    const { document } = app;
    const { applyChrome, setDraft, queueDrafts, setStatus: setStatus2, summarizeToPreview, cancelSummarize } = panelActions;
    const pane = node("div", "ekd-preview");
    el.previewPane = pane;
    const head = node("div", "ekd-bar");
    el.previewOrigin = node("strong", "", "交接预览");
    head.append(el.previewOrigin);
    const spacer = node("span", "ekd-spacer");
    spacer.style.flex = "1 1 auto";
    const back = button("返回");
    const closePreview = (viewSource = false) => {
      const from = state.preview?.from;
      const fromPicker = Boolean(state.preview?.from === "web" && state.extraction?.messages?.length);
      state.previewSeq = (Number(state.previewSeq) || 0) + 1;
      state.preview = null;
      state.committed = null;
      if (viewSource && (from === "web" || from === "local")) panelActions.setSource(from);
      if (fromPicker) returnToPicker();
      applyChrome();
    };
    back.addEventListener("click", () => closePreview());
    el.previewSourceBtn = button("查看来源");
    el.previewSourceBtn.addEventListener("click", () => closePreview(true));
    head.append(spacer, el.previewSourceBtn, back);
    function invalidatePreviewConfirmation() {
      if (!state.preview) return;
      state.committed = null;
      state.previewSeq = (Number(state.previewSeq) || 0) + 1;
      state.preview.seq = state.previewSeq;
      state.preview.confirmed = null;
      state.preview.confirmedPayload = null;
      state.preview.busy = false;
      state.preview.error = "";
      syncPreviewControls(state.preview);
    }
    function bindPreviewField(control, events, apply) {
      const handler = () => {
        if (!state.preview) return;
        apply();
        invalidatePreviewConfirmation();
      };
      for (const name of events) control.addEventListener(name, handler);
    }
    el.previewVariantBar = node("div", "ekd-variant-bar");
    el.previewVariantBar.hidden = true;
    el.previewVariantLabel = node("span", "ekd-status", "当前：直接提取 / 粘贴原文");
    const variantSpacer = node("span", "ekd-spacer");
    variantSpacer.style.flex = "1 1 auto";
    el.previewToggleVariantBtn = button("切回提取原文", "ekd-filter-btn");
    el.previewToggleVariantBtn.hidden = true;
    el.previewToggleVariantBtn.addEventListener("click", () => {
      if (!state.preview || state.preview.from !== "web") return;
      if (!state.preview.rawText || !state.preview.summarizedText) return;
      const nextVariant = state.preview.variant === "summary" ? "raw" : "summary";
      state.preview.variant = nextVariant;
      state.preview.text = nextVariant === "summary" ? state.preview.summarizedText : state.preview.rawText;
      setDraft("web", state.preview.text);
      queueDrafts();
      invalidatePreviewConfirmation();
      renderPreviewStructure(state.preview);
      applyChrome();
    });
    el.previewSummarizeModel = document.createElement("select");
    el.previewSummarizeModel.setAttribute("aria-label", "归纳模型");
    el.previewSummarizeModel.title = "选择用于归纳提炼规划内容的模型";
    el.previewSummarizeModel.addEventListener("change", () => {
      state.summarize.model = el.previewSummarizeModel.value;
    });
    el.previewRunSummarizeBtn = button("用模型归纳规划", "ekd-outline");
    el.previewRunSummarizeBtn.addEventListener("click", () => {
      if (!state.preview || state.preview.from !== "web") return;
      const sourceText = (state.preview.rawText || el.previewText?.value || state.preview.text || "").trim();
      if (!sourceText) {
        setStatus2("请先输入或提取要归纳的内容。", true);
        return;
      }
      state.preview.rawText = sourceText;
      void summarizeToPreview(sourceText, {
        site: state.preview.site || state.extraction?.site || "",
        fallbackToPicker: false,
        preserveFields: true
      });
    });
    el.previewCancelSummarizeBtn = button("取消归纳", "ekd-danger");
    el.previewCancelSummarizeBtn.hidden = true;
    el.previewCancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    el.previewVariantBar.append(
      el.previewVariantLabel,
      variantSpacer,
      el.previewToggleVariantBtn,
      el.previewSummarizeModel,
      el.previewRunSummarizeBtn,
      el.previewCancelSummarizeBtn
    );
    el.previewText = document.createElement("textarea");
    el.previewText.setAttribute("aria-label", "交接内容");
    bindPreviewField(el.previewText, ["input", "change"], () => {
      state.preview.text = el.previewText.value;
      if (state.preview.from === "web") {
        if (state.preview.variant === "summary") {
          state.preview.summarizedText = el.previewText.value;
        } else {
          state.preview.rawText = el.previewText.value;
        }
        setDraft("web", el.previewText.value);
        queueDrafts();
      }
      applyChrome();
    });
    el.previewTarget = document.createElement("select");
    el.previewTarget.setAttribute("aria-label", "交接目标");
    const fresh = document.createElement("option");
    fresh.value = "";
    fresh.textContent = "新会话";
    el.previewTarget.append(fresh);
    bindPreviewField(el.previewTarget, ["change"], () => {
      state.preview.target = el.previewTarget.value;
      state.preview.mode = defaultHandoffMode(state.preview.target);
      renderPreviewStructure(state.preview, { keepText: true });
    });
    el.previewMode = document.createElement("select");
    el.previewMode.setAttribute("aria-label", "交接模式");
    for (const [value, label] of [["inherit", "保留会话模式"], ["normal", "普通"], ["plan", "Plan"], ["tower", "Tower"]]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      el.previewMode.append(option);
      if (value === "inherit") el.previewInheritOption = option;
    }
    bindPreviewField(el.previewMode, ["change"], () => {
      state.preview.mode = el.previewMode.value;
    });
    el.previewCwd = document.createElement("input");
    el.previewCwd.placeholder = "工作目录（留空使用核心默认）";
    el.previewCwd.setAttribute("aria-label", "新会话工作目录");
    bindPreviewField(el.previewCwd, ["input", "change"], () => {
      state.preview.cwd = el.previewCwd.value;
    });
    el.previewTitle = document.createElement("input");
    el.previewTitle.placeholder = "会话标题";
    el.previewTitle.setAttribute("aria-label", "新会话标题");
    bindPreviewField(el.previewTitle, ["input", "change"], () => {
      state.preview.title = el.previewTitle.value;
    });
    el.previewModel = document.createElement("select");
    el.previewModel.setAttribute("aria-label", "新会话模型");
    bindPreviewField(el.previewModel, ["change"], () => {
      state.preview.model = el.previewModel.value;
    });
    el.previewNewFields = node("div", "ekd-grid");
    el.previewNewFields.append(field("工作目录", el.previewCwd), field("会话标题", el.previewTitle), field("模型", el.previewModel));
    el.previewExistingNote = node("p", "ekd-note", "已有会话保持自己的模型、目录和标题；这三项不会随交接提交。");
    el.previewExistingNote.hidden = true;
    el.previewSummary = node("p", "ekd-note");
    el.previewSummary.hidden = true;
    el.previewError = node("p", "ekd-status is-error");
    el.previewError.hidden = true;
    const actions = node("div", "ekd-row");
    el.previewConfirm = button("预览", "ekd-primary");
    el.previewConfirm.addEventListener("click", () => void previewHandoff());
    el.previewCommit = button("交接", "ekd-primary");
    el.previewCommit.hidden = true;
    el.previewCommit.addEventListener("click", () => void commitHandoff((preview, current) => {
      if (preview.from === "web" && state.drafts.web === current.text) {
        setDraft("web", "");
        queueDrafts();
      }
    }));
    el.previewExportBtn = node("a", "ekd-export", "导出 Markdown");
    el.previewExportBtn.setAttribute("download", "handoff.md");
    el.previewExportBtn.rel = "noopener";
    el.previewExportBtn.title = "仅导出当前交接正文为 handoff.md，可粘贴至任务接力的普通交接框";
    el.previewExportBtn.hidden = true;
    el.previewExportBtn.addEventListener("click", exportMarkdown);
    actions.append(el.previewConfirm, el.previewCommit, el.previewExportBtn);
    el.previewExportHint = node("p", "ekd-note", "导出的 handoff.md 仅含交接正文，可粘贴至任务接力的普通交接框。");
    el.previewExportHint.hidden = true;
    el.previewResult = node("div", "ekd-msg");
    el.previewResult.hidden = true;
    el.previewResultText = node("div", "ekd-msg-text");
    el.openSessionBtn = button("打开会话");
    el.openSessionBtn.addEventListener("click", () => void openCommitted());
    el.previewResult.append(el.previewResultText, el.openSessionBtn);
    const targetField = node("div", "ekd-grid");
    el.previewTargetFields = targetField;
    targetField.append(field("目标", el.previewTarget), field("模式", el.previewMode));
    pane.append(head, el.previewVariantBar, el.previewText, targetField, el.previewNewFields, el.previewExistingNote, actions, el.previewExportHint, el.previewSummary, el.previewError, el.previewResult);
    return pane;
  }
  return { returnToPicker, openPreview, populatePreviewModels, populatePreviewTargets, previewValues, previewHandoff, commitHandoff, availableCommands, refreshOpenButton, openCommitted, renderPreviewModels, renderPreviewStructure, renderPreview, syncPreviewControls, buildPreviewPane };
}

// plugins/planner-src/src/state/web-summary.js
function utf8Bytes(text) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}
function clipToUtf8Bytes(text, maxBytes) {
  const raw = String(text || "");
  if (utf8Bytes(raw) <= maxBytes) return { text: raw, truncated: false };
  let low = 0;
  let high = raw.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8Bytes(raw.slice(0, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return { text: raw.slice(0, Math.max(0, low)).trimEnd() + "\n…（内容较长，已按归纳输入上限截断）", truncated: true };
}
function buildSummarizePrompt(rawText, meta = {}) {
  const sourceLabel = meta.site ? `（来源站点：${meta.site}）` : "";
  const header = [
    `请将以下从网页端提取的内容${sourceLabel}归纳整理为一份可直接交接给代码会话执行的【结构化规划方案】。`,
    "要求：",
    "1. 剔除寒暄、重复讨论、跑题对话以及残留的网页常驻提示词，只保留与规划和实现直接相关的内容。",
    "2. 保留所有明确的技术选型、文件路径、接口字段、代码片段、边界约束与验收标准，不要编造原文没有提到的需求。",
    "3. 按「目标与范围」「关键方案与决策」「实施步骤」「验证步骤」「待确认项」分段输出。",
    "4. 保留用户原话中的约束；把冲突、缺失信息和推测明确列为待确认项，不能当成既定决策。没有待确认项时注明原文未提出。",
    "",
    "--- 提取原文开始 ---"
  ].join("\n");
  const footer = "\n--- 提取原文结束 ---";
  const budget = 29500 - utf8Bytes(header) - utf8Bytes(footer);
  const body = clipToUtf8Bytes(String(rawText || "").trim(), Math.max(2e3, budget));
  return header + "\n" + body.text + footer;
}
async function runWebSummarization(apis, { model, text, site = "", onProgress } = {}) {
  const plannerApi = apis?.planner;
  const eventsApi = apis?.events;
  if (!plannerApi || typeof plannerApi.create !== "function" || typeof plannerApi.send !== "function") {
    throw new Error("当前环境未开放规划模型归纳接口，请使用直接提取。");
  }
  const chosenModel = String(model || "").trim();
  if (!chosenModel) {
    throw new Error("尚未选择可用的归纳模型，请先配置模型或使用「直接交接所选」。");
  }
  const cleanedInput = String(text || "").trim();
  if (!cleanedInput) {
    throw new Error("没有可供归纳的内容。");
  }
  const prompt = buildSummarizePrompt(cleanedInput, { site });
  const thread = await plannerApi.create({
    title: "网页规划归纳（临时）",
    model: chosenModel,
    options: planOptions("pure")
  });
  const { initial = 1e3, max = 12e3, timeout = 18e4 } = apis?.wait || {};
  let sub;
  let sending;
  let stopping;
  let timer;
  let polling = false;
  let sent = false;
  let terminal = false;
  let needsStop = false;
  let delay = initial;
  let eventEpoch = 0;
  let latestRevision = -1;
  let resolveResult;
  let rejectResult;
  const result = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  void result.catch(() => {
  });
  function scheduleRead() {
    clearTimeout(timer);
    if (sent && !polling && !terminal && typeof plannerApi.get === "function") timer = setTimeout(read, delay);
  }
  async function read() {
    if (terminal) return;
    polling = true;
    const epoch = eventEpoch;
    try {
      const snapshot = await plannerApi.get(thread.id);
      if (epoch === eventEpoch) inspect(snapshot, "read");
    } catch {
    } finally {
      polling = false;
      if (epoch === eventEpoch) delay = Math.min(max, delay * 2);
      scheduleRead();
    }
  }
  function finish(error, text2) {
    if (terminal) return;
    terminal = true;
    clearTimeout(timer);
    if (error) rejectResult(error);
    else resolveResult(text2);
  }
  function inspect(snapshot, origin) {
    if (terminal || snapshot?.id !== thread.id || (snapshot.revision ?? 0) < latestRevision) return;
    if (origin === "event" && !snapshot.messages?.length && snapshot.status === "idle") return;
    latestRevision = snapshot.revision ?? 0;
    if (origin === "event") {
      eventEpoch++;
      delay = initial;
      scheduleRead();
    }
    const messages = snapshot.messages || [];
    let reply = "";
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message?.role === "assistant" && message.text?.trim()) {
        reply = message.text.trim();
        break;
      }
    }
    if (reply) onProgress?.(reply);
    if (snapshot.status === "running") return;
    if (snapshot.status === "quota") {
      needsStop = true;
      finish(new Error(snapshot.error || "模型额度等待中，请直接提取或切换其他模型"));
    } else if (snapshot.status === "error" || snapshot.status === "truncated") {
      finish(new Error(snapshot.error || "模型归纳未完成"));
    } else if (snapshot.status === "stopped") {
      finish(new Error("已取消模型归纳"));
    } else if (snapshot.status === "idle") {
      if (reply) finish(null, reply);
      else finish(new Error(snapshot.error || "模型归纳已结束但没有返回内容，请直接提取或更换模型"));
    }
  }
  function stop() {
    if (!stopping && typeof plannerApi.stop === "function") {
      stopping = Promise.resolve(sending).catch(() => {
      }).then(() => plannerApi.stop(thread.id));
    }
    return stopping;
  }
  async function cancel() {
    if (!terminal) {
      needsStop = true;
      finish(new Error("已取消模型归纳"));
    }
    if (needsStop) await stop();
  }
  async function cleanup(label, operation) {
    try {
      await operation();
    } catch (error) {
      try {
        apis.onCleanupError?.(label, error);
      } catch {
      }
    }
  }
  const deadline = setTimeout(() => {
    if (terminal) return;
    needsStop = true;
    finish(new Error("模型归纳超时，请直接提取或稍后重试"));
  }, timeout);
  try {
    sub = eventsApi?.on("planner:" + thread.id, (payload) => inspect(payload, "event"));
    apis?.onCancelReady?.(cancel);
    if (!terminal) {
      sending = Promise.resolve(plannerApi.send(thread.id, prompt));
      void sending.then((snapshot) => {
        sent = true;
        inspect(snapshot, "send");
        scheduleRead();
      }).catch((error) => {
        if (terminal) return;
        needsStop = true;
        finish(error);
      });
    }
    return await result;
  } finally {
    clearTimeout(deadline);
    clearTimeout(timer);
    await cleanup("解除归纳订阅", () => sub?.dispose?.());
    if (needsStop) await cleanup("停止临时归纳线程", stop);
    await cleanup("清理临时归纳线程", () => plannerApi.remove?.(thread.id));
  }
}
function createWebSummary(app) {
  const { ctx, planner, state, mount } = app;
  const { actions } = app;
  async function cancelSummarize() {
    const { renderToolbar, renderPicker, renderPreview, setStatus } = actions;
    if (!state.summarize.busy) return;
    const cancellation = ++state.summarize.seq;
    const cancel = state.summarize.cancel;
    state.summarize.cancel = null;
    state.summarize.busy = false;
    renderToolbar();
    renderPicker();
    renderPreview();
    if (typeof cancel === "function") {
      try {
        await cancel();
      } catch (error) {
        if (!mount.disposed && state.summarize.seq === cancellation) setStatus("无法确认归纳已停止：" + errorText(error), true);
        return;
      }
    }
    if (!mount.disposed && state.summarize.seq === cancellation) setStatus("已取消模型归纳；仍可使用「直接提取 / 直接交接所选」。");
  }
  async function summarizeToPreview(rawText, meta = {}) {
    const { setStatus, loadModels, renderPicker, applyChrome, renderToolbar, renderPreview, openPreview } = actions;
    if (state.summarize.busy || mount.disposed) return;
    const cleaned = String(rawText || "").trim();
    if (!cleaned) {
      setStatus("请先选择或填写要归纳的内容。", true);
      return;
    }
    await loadModels().catch(() => []);
    if (state.summarize.busy || mount.disposed) return;
    const model = state.summarize.model || state.local.model || state.local.models[0]?.id || "";
    if (!model) {
      setStatus("没有可用的归纳模型，请先在模型供应商里配置模型，或直接使用「直接交接所选」。", true);
      if (meta.fallbackToPicker && state.extraction) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
      }
      return;
    }
    state.summarize.model = model;
    const seq = ++state.summarize.seq;
    state.summarize.busy = true;
    state.summarize.cancel = null;
    renderToolbar();
    renderPicker();
    renderPreview();
    setStatus("正在归纳 · " + model + " · 可随时取消");
    try {
      const distilled = await runWebSummarization(
        {
          planner,
          events: ctx.events,
          onCleanupError: (label, error) => ctx.log("warn", label + "失败：" + errorText(error)),
          onCancelReady: (fn) => {
            if (state.summarize.seq === seq) state.summarize.cancel = fn;
            else void fn().catch((error) => ctx.log("warn", "取消模型归纳失败：" + errorText(error)));
          }
        },
        {
          model,
          text: cleaned,
          site: meta.site || "",
          onProgress: (partial) => {
            if (state.summarize.seq !== seq) return;
            setStatus("正在归纳 · " + model + " · 已生成 " + partial.length + " 字符");
          }
        }
      );
      if (mount.disposed || state.summarize.seq !== seq) return;
      state.summarize.busy = false;
      state.summarize.cancel = null;
      const prefix = meta.site ? `来自 ${meta.site} 的网页规划（经模型归纳）

` : "网页规划（经模型归纳）\n\n";
      const summaryFull = prefix + distilled;
      actions.setDraft("web", summaryFull);
      actions.flushDrafts();
      openPreview(summaryFull, "web", {
        rawText: cleaned,
        summarizedText: summaryFull,
        variant: "summary",
        site: meta.site || "",
        preserveFields: Boolean(meta.preserveFields)
      });
      setStatus("已完成模型归纳，可在下方编辑或随时切回提取原文。");
    } catch (error) {
      if (mount.disposed || state.summarize.seq !== seq) return;
      state.summarize.busy = false;
      state.summarize.cancel = null;
      const msg = errorText(error);
      if (meta.fallbackToPicker && state.extraction) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
      }
      setStatus("模型归纳未完成：" + msg + "。你仍可直接交接提取原文。", true);
    } finally {
      if (!mount.disposed) {
        renderToolbar();
        renderPicker();
        renderPreview();
      }
    }
  }
  return { cancelSummarize, summarizeToPreview };
}

// plugins/planner-src/src/state/drafts.js
var DRAFT_BUDGET = 28e3;
var DRAFT_KEYS = {
  local: "planner.drafts.local",
  web: "planner.drafts.web",
  legacy: "planner.drafts"
};
function draftWith(drafts, source, text) {
  return { web: String(drafts?.web || ""), local: String(drafts?.local || ""), [source]: String(text ?? "") };
}
function boundDraft(value) {
  const text = String(value ?? "");
  const encoder = new TextEncoder();
  const size = (input) => encoder.encode(JSON.stringify(input)).length;
  const originalBytes = size(text);
  if (originalBytes <= DRAFT_BUDGET) return { text, bytes: originalBytes, omitted: 0 };
  let bytes = 2;
  let end = 0;
  let kept = 0;
  for (const character of text) {
    const next = bytes + size(character) - 2;
    if (next > DRAFT_BUDGET) break;
    bytes = next;
    end += character.length;
    kept++;
  }
  const omitted = [...text.slice(end)].length;
  return { text: text.slice(0, end), bytes, kept, omitted, originalBytes };
}
async function restoreDrafts(storage, onIssue = () => {
}) {
  const sources = ["local", "web"];
  const [legacy, ...entries] = await Promise.allSettled([DRAFT_KEYS.legacy, ...sources.map((source) => DRAFT_KEYS[source])].map((key) => storage.get(key)));
  const drafts = { local: "", web: "" };
  const old = legacy.status === "fulfilled" && legacy.value && typeof legacy.value === "object" ? legacy.value : null;
  let verified = Boolean(old);
  await Promise.all(sources.map(async (source, index) => {
    const entry = entries[index];
    if (entry.status === "fulfilled" && typeof entry.value === "string") {
      drafts[source] = entry.value;
      return;
    }
    drafts[source] = String(old?.[source] || "");
    if (entry.status === "rejected") {
      verified = false;
      onIssue(source, { error: "读取草稿失败：" + errorText(entry.reason) });
      return;
    }
    if (!old) {
      if (legacy.status === "rejected") onIssue(source, { error: "读取旧草稿失败：" + errorText(legacy.reason) });
      return;
    }
    const bounded = boundDraft(drafts[source]);
    try {
      await storage.set(DRAFT_KEYS[source], bounded.text);
      if (await storage.get(DRAFT_KEYS[source]) !== bounded.text) throw new Error("新草稿读回不一致");
      if (bounded.omitted) onIssue(source, bounded);
    } catch (error) {
      verified = false;
      onIssue(source, { ...bounded, error: "迁移草稿失败：" + errorText(error) });
    }
  }));
  if (verified && typeof storage.delete === "function") {
    try {
      await storage.delete(DRAFT_KEYS.legacy);
    } catch (error) {
      onIssue("local", { error: "新草稿已保存，清理旧草稿失败：" + errorText(error) });
    }
  }
  return drafts;
}
function createPersistence(app) {
  const { ctx, storage, state, webAvailable, STORAGE_KEYS: STORAGE_KEYS2, actions } = app;
  const pending = /* @__PURE__ */ new Map();
  const dirty = /* @__PURE__ */ new Set();
  const revisions = { local: 0, web: 0 };
  let timer = null;
  function enqueue(key, value) {
    const prior = pending.get(key) || Promise.resolve();
    const next = prior.catch(() => {
    }).then(() => storage.set(key, value));
    pending.set(key, next);
    const release = () => {
      if (pending.get(key) === next) pending.delete(key);
    };
    void next.then(release, release);
    return next;
  }
  async function persist(key, value) {
    try {
      await enqueue(key, value);
    } catch (error) {
      ctx.log("warn", "规划插件未能保存 " + key + "：" + errorText(error));
    }
  }
  function report(source, issue) {
    state.draftStatus[source] = issue;
    actions.renderDraftStatus();
  }
  function queueDrafts() {
    clearTimeout(timer);
    timer = setTimeout(flushDrafts, 400);
  }
  function flushDrafts() {
    clearTimeout(timer);
    timer = null;
    for (const source of dirty) {
      const revision = revisions[source];
      const bounded = boundDraft(state.drafts[source]);
      const reportLatest = (issue) => {
        if (revisions[source] === revision) report(source, issue);
      };
      void enqueue(DRAFT_KEYS[source], bounded.text).then(
        () => reportLatest(bounded.omitted ? bounded : null),
        (error) => reportLatest({ ...bounded, error: "保存草稿失败：" + errorText(error) })
      );
    }
    dirty.clear();
  }
  function setDraft(source, text) {
    if (state.drafts[source] === text) return;
    state.drafts = draftWith(state.drafts, source, text);
    revisions[source]++;
    dirty.add(source);
  }
  function retryDraft(source) {
    dirty.add(source);
    flushDrafts();
  }
  async function restore() {
    const keys = [STORAGE_KEYS2.sites, STORAGE_KEYS2.lastWeb, STORAGE_KEYS2.source, STORAGE_KEYS2.settings];
    const [settled, drafts] = await Promise.all([
      Promise.allSettled(keys.map((key) => storage.get(key))),
      restoreDrafts(storage, report)
    ]);
    const value = (index) => settled[index].status === "fulfilled" ? settled[index].value : void 0;
    const sites = value(0);
    if (Array.isArray(sites)) state.sites = normalizeSites(sites);
    const lastWeb = normalizeUrl(value(1));
    if (lastWeb) state.lastWebUrl = lastWeb;
    const source = value(2);
    if (webAvailable && source === "web" || source === "local") state.source = source;
    state.drafts = drafts;
    const settings = value(3);
    if (settings && typeof settings === "object") {
      Object.assign(state.local, plannerSettings({ ...settings, options: planOptions(settings.preset, settings.custom, settings.effort) }));
    }
  }
  return { persist, queueDrafts, flushDrafts, setDraft, retryDraft, restore };
}

// plugins/planner-src/src/services/browser-sync.js
async function runPageAction(view, kind) {
  if (!view) throw new Error("网页视图还没有打开");
  if (kind === "back") return { moved: Boolean(await view.back()) };
  if (kind === "reload") {
    await view.reload();
    return { moved: true };
  }
  if (kind === "external") {
    await view.openExternal();
    return { moved: true };
  }
  throw new Error("未知的页面动作：" + kind);
}
async function popoutIntoWindow(apis) {
  if (!apis?.window) throw new Error("当前宿主没有开放弹出窗口的接口（ui:right-panel）");
  if (apis.surface === "popout") throw new Error("当前已经在独立窗口里");
  await apis.window.popout();
  if (apis.panel?.close) apis.panel.close();
  return { surface: "popout" };
}
async function closePopoutWindow(apis) {
  if (!apis?.window) throw new Error("当前宿主没有开放窗口接口（ui:right-panel）");
  if (apis.surface !== "popout") throw new Error("当前不在独立窗口里");
  await apis.window.close();
  return { surface: "host" };
}
function createBrowserSync(options) {
  const { view, getRect, isCovered = () => false } = options;
  let visible = false;
  let applied = "";
  let disposed = false;
  let pending = null;
  function desiredBounds() {
    if (disposed || isCovered()) return null;
    const rect = getRect();
    if (!rect) return null;
    const { x, y, width, height } = rect;
    if (![x, y, width, height].every(Number.isFinite) || width <= 2 || height <= 2) return null;
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  }
  async function reconcile() {
    for (; ; ) {
      const bounds = desiredBounds();
      const key = bounds ? JSON.stringify(bounds) : "";
      if (key === applied) return { visible };
      if (bounds) await view.show(bounds);
      else await view.hide();
      visible = Boolean(bounds);
      applied = key;
    }
  }
  function apply() {
    if (disposed) return Promise.resolve({ visible: false });
    if (!pending) pending = Promise.resolve().then(reconcile).finally(() => {
      pending = null;
    });
    return pending;
  }
  return {
    apply,
    get visible() {
      return visible;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      await pending?.catch(() => {
      });
      if (visible) {
        await view.hide();
        visible = false;
        applied = "";
      }
    }
  };
}
function createViewLauncher({ open, defaultUrl, onOpen, onError }) {
  let view = null;
  let pending = null;
  let autoFailed = false;
  async function ensure(targetUrl = "") {
    if (view) return view;
    if (pending) {
      await pending;
      if (view) return view;
      if (!targetUrl) return null;
    }
    const url = normalizeUrl(targetUrl) || normalizeUrl(defaultUrl?.());
    if (!url) return null;
    const attempt = (async () => {
      try {
        const opened = await open(url);
        if (!opened) return null;
        view = opened;
        autoFailed = false;
        onOpen?.(opened, url);
        return opened;
      } catch (error) {
        autoFailed = true;
        onError?.(error);
        return null;
      }
    })();
    pending = attempt;
    try {
      return await attempt;
    } finally {
      if (pending === attempt) pending = null;
    }
  }
  async function openTo(rawUrl) {
    const url = normalizeUrl(rawUrl);
    if (!url) throw new Error("地址必须是完整的 http 或 https 链接");
    autoFailed = false;
    const alreadyOpen = Boolean(view);
    if (pending) await pending;
    if (!view) return ensure(url);
    if (alreadyOpen || normalizeUrl(view.url) !== url) {
      await view.navigate(url);
    }
    return view;
  }
  return {
    get view() {
      return view;
    },
    get pending() {
      return Boolean(pending);
    },
    get autoFailed() {
      return autoFailed;
    },
    ensure,
    openTo,
    resetAutoFailure() {
      autoFailed = false;
    },
    clear() {
      view = null;
      autoFailed = false;
    }
  };
}
function createPanelBrowser(app) {
  const { ctx, state, el, browser, windowHost, surface, mount, STORAGE_KEYS: STORAGE_KEYS2 } = app;
  const { actions } = app;
  let released = Promise.resolve();
  let sync = null;
  let viewNavSubscription = null;
  let bindingEpoch = 0;
  function unbindBrowserMount() {
    bindingEpoch++;
    if (mount.syncFrame !== null) app.window?.cancelAnimationFrame(mount.syncFrame);
    mount.syncFrame = null;
    if (sync) {
      released = sync.dispose().catch((error) => ctx.log("warn", "隐藏网页视图失败：" + errorText(error)));
      sync = null;
    }
    return released;
  }
  async function bindBrowserMount() {
    const view = state.view;
    const host = mount.mountHost;
    if (!view || !host || mount.disposed) return;
    const epoch = ++bindingEpoch;
    await released;
    if (epoch !== bindingEpoch || mount.disposed || state.view !== view || mount.mountHost !== host) return;
    sync = createBrowserSync({ view, getRect: () => rectOf(el.viewport), isCovered: obscuring });
    scheduleSync();
  }
  function disposeBrowser() {
    const view = state.view;
    state.view = null;
    viewNavSubscription?.dispose?.();
    viewNavSubscription = null;
    viewLauncher.clear();
    void unbindBrowserMount().then(() => view?.close()).catch((error) => ctx.log("warn", "关闭网页视图失败：" + errorText(error)));
  }
  const viewLauncher = createViewLauncher({
    defaultUrl: webUrl,
    open: async (targetUrl) => {
      const view = await browser.open("planner-web", targetUrl);
      if (mount.disposed) {
        await view.close().catch(() => {
        });
        return null;
      }
      return view;
    },
    onOpen: (view, targetUrl) => {
      state.view = view;
      state.viewUrl = view.url || targetUrl;
      viewNavSubscription?.dispose?.();
      viewNavSubscription = typeof view.onNavigate === "function" ? view.onNavigate((nextUrl) => {
        syncViewUrl(nextUrl);
      }) : null;
      void bindBrowserMount();
      if (el.fallback) el.fallback.hidden = true;
      if (el.webStatus) el.webStatus.textContent = "";
      scheduleSync();
    },
    onError: (error) => {
      showFallback("内嵌网页无法打开：" + errorText(error) + "。可以先在系统浏览器里打开并登录，再用“粘贴内容导入”。");
      actions.renderToolbar();
    }
  });
  function webUrl() {
    return normalizeUrl(state.viewUrl) || normalizeUrl(state.lastWebUrl) || state.sites[0]?.url || DEFAULT_SITES[0].url;
  }
  function obscuring() {
    const { document } = app;
    const { panelVisible } = actions;
    if (!mount.root || !mount.root.isConnected) return true;
    if (document.hidden || !panelVisible()) return true;
    if (state.source !== "web") return true;
    if (state.preview) return true;
    if (state.pickOpen) return true;
    if (el.menu && !el.menu.hidden) return true;
    if (el.fillChoice && !el.fillChoice.hidden) return true;
    if (el.sessionPicker && !el.sessionPicker.hidden) return true;
    if (document.querySelector(".settings-dialog, dialog[open], .ekd-session-picker[open]")) return true;
    return false;
  }
  function rectOf(element) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect || rect.width <= 2 || rect.height <= 2) return null;
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }
  function scheduleSync() {
    const { window } = app;
    if (!sync || !window || mount.syncFrame !== null) return;
    mount.syncFrame = -1;
    const frame = window.requestAnimationFrame(() => {
      mount.syncFrame = null;
      if (!sync) return;
      sync.apply().catch((error) => ctx.log("warn", "网页视图同步失败：" + errorText(error)));
    });
    if (mount.syncFrame !== null) mount.syncFrame = frame;
  }
  function syncViewUrl(rawUrl) {
    const { resetFillUi, persist, renderToolbar } = actions;
    const url = normalizeUrl(rawUrl);
    if (!url || url === state.viewUrl) return false;
    state.viewUrl = url;
    state.lastWebUrl = url;
    if (state.pendingFill || state.fillInFlight || el.sessionPicker && !el.sessionPicker.hidden) resetFillUi();
    void persist(STORAGE_KEYS2.lastWeb, url);
    renderToolbar();
    return true;
  }
  async function ensureView(initialUrl = "") {
    if (state.view) return state.view;
    if (!browser) {
      showFallback("当前宿主没有提供网页视图能力（browser:view），无法在内嵌页面里登录。");
      return null;
    }
    return viewLauncher.ensure(initialUrl);
  }
  function showFallback(text) {
    if (!el.fallback) return;
    el.fallback.hidden = false;
    el.fallbackText.textContent = text;
  }
  async function navigate(raw) {
    const { setStatus, renderToolbar, persist } = actions;
    const url = normalizeUrl(raw);
    if (!url) {
      setStatus("地址必须是完整的 http 或 https 链接", true);
      return;
    }
    if (!browser) {
      showFallback("当前宿主没有提供网页视图能力（browser:view），无法在内嵌页面里登录。");
      return;
    }
    state.busy = "navigate";
    renderToolbar();
    try {
      const view = await viewLauncher.openTo(url);
      if (!view) return;
      if (el.fallback) el.fallback.hidden = true;
      state.viewUrl = url;
      state.lastWebUrl = url;
      await persist(STORAGE_KEYS2.lastWeb, url);
      renderToolbar();
      scheduleSync();
      setStatus("已打开 " + new URL(url).hostname);
    } catch (error) {
      setStatus("打开失败：" + errorText(error), true);
    } finally {
      state.busy = "";
      renderToolbar();
    }
  }
  async function pageAction(kind, label) {
    const { setStatus } = actions;
    if (!state.view) {
      setStatus("网页视图还没有打开", true);
      return;
    }
    try {
      const result = await runPageAction(state.view, kind);
      await refreshCurrentUrl();
      if (result.moved === false) setStatus("没有可返回的历史页面");
      else setStatus(label + "完成");
    } catch (error) {
      setStatus(label + "失败：" + errorText(error), true);
    }
  }
  async function openExternal() {
    const { setStatus } = actions;
    if (!state.view) {
      setStatus("先打开网页再在系统浏览器里打开。", true);
      return;
    }
    try {
      await runPageAction(state.view, "external");
      setStatus("已在系统浏览器打开当前页面");
    } catch (error) {
      setStatus("打开系统浏览器失败：" + errorText(error), true);
    }
  }
  async function popOut() {
    const { setMenuOpen, setStatus } = actions;
    setMenuOpen(false);
    try {
      const panelHandle = mount.panelHandle;
      await popoutIntoWindow({ window: windowHost, surface, panel: panelHandle });
      setStatus("已在独立窗口打开规划面板");
    } catch (error) {
      setStatus("弹出窗口失败：" + errorText(error), true);
    }
  }
  async function closePopout() {
    const { setMenuOpen, setStatus } = actions;
    setMenuOpen(false);
    try {
      await closePopoutWindow({ window: windowHost, surface });
    } catch (error) {
      setStatus("关闭窗口失败：" + errorText(error), true);
    }
  }
  async function refreshCurrentUrl() {
    const { persist, renderToolbar } = actions;
    if (!state.view) return;
    try {
      const current = await state.view.adapter(CURRENT_URL_SOURCE, {});
      const url = normalizeUrl(current);
      if (url && url !== state.viewUrl) {
        state.viewUrl = url;
        state.lastWebUrl = url;
        await persist(STORAGE_KEYS2.lastWeb, url);
        renderToolbar();
      }
    } catch {
    }
  }
  return { rectOf, scheduleSync, ensureView, navigate, pageAction, openExternal, popOut, closePopout, refreshCurrentUrl, viewLauncher, bindBrowserMount, unbindBrowserMount, disposeBrowser };
}

// plugins/planner-src/src/styles/planner.css
var planner_default = ':host{display:flex;flex-direction:column;min-height:0;height:100%;color:var(--ekdp-text);font-family:var(--ekdp-font-ui);font-size:var(--ui-b2,14px);line-height:1.55}\n*,*::before,*::after{box-sizing:border-box}\n.ekd-p{container-type:inline-size;display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;background:var(--ekdp-bg);color:var(--ekdp-text)}\n.ekd-p button,.ekd-p input,.ekd-p select,.ekd-p textarea{font:inherit;color:inherit}\n.ekd-p button{cursor:pointer;background:none;border:0;border-radius:6px;padding:4px 8px;min-height:26px}\n.ekd-p button:hover:not(:disabled){background:var(--color-hover,color-mix(in srgb,var(--ekdp-text) 7%,transparent))}\n.ekd-p button:focus-visible,.ekd-p input:focus-visible,.ekd-p select:focus-visible,.ekd-p textarea:focus-visible{outline:2px solid var(--ekdp-accent);outline-offset:1px}\n.ekd-p button:disabled,.ekd-export[aria-disabled=true]{opacity:.45;cursor:not-allowed}\n.ekd-export{color:var(--ekdp-accent);padding:4px 8px;text-underline-offset:3px;border-radius:6px}\n.ekd-export:focus-visible{outline:2px solid var(--ekdp-accent);outline-offset:1px}\n.ekd-p :is(input:not([type="checkbox"]),select,textarea){border:1px solid var(--ekdp-line);border-radius:6px;background:var(--ekdp-bg)}\n.ekd-p [hidden]{display:none!important}\n.ekd-bar{display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid var(--ekdp-line);flex:0 0 auto;min-width:0}\n.ekd-src{display:flex;gap:2px;padding:2px;border-radius:8px;background:var(--ekdp-bg-secondary);flex:0 0 auto}\n.ekd-src button{min-height:24px;padding:2px 10px;border-radius:6px;color:var(--ekdp-text-secondary)}\n.ekd-src button[aria-pressed=true]{background:var(--ekdp-bg);color:var(--ekdp-text);box-shadow:0 0 0 1px var(--ekdp-line)}\n.ekd-tools{display:flex;align-items:center;gap:2px;margin-left:auto;min-width:0;flex-wrap:nowrap;overflow:hidden}\n.ekd-tools button{white-space:nowrap;flex:0 0 auto}\n.ekd-icon{width:26px;padding:2px;display:inline-flex;align-items:center;justify-content:center}\n.ekd-icon svg{width:15px;height:15px;stroke:currentColor;stroke-width:1.7;fill:none;stroke-linecap:round;stroke-linejoin:round}\n.ekd-more{position:relative}\n.ekd-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:20;min-width:236px;max-width:min(320px,90vw);max-height:calc(100vh - 110px);overflow:auto;overscroll-behavior:contain;padding:6px;border-radius:8px;background:var(--ekdp-bg);border:1px solid var(--ekdp-line);box-shadow:0 10px 24px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:4px}\n.ekd-menu label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--ekdp-text-secondary);padding:4px 6px}\n.ekd-menu input{min-height:28px;padding:4px 8px}\n.ekd-menu .ekd-row{display:flex;gap:4px}\n.ekd-menu .ekd-row input{flex:1 1 auto}\n.ekd-sep{height:1px;background:var(--ekdp-line);margin:2px 0}\n.ekd-web-status{position:absolute;left:12px;bottom:10px}\n.ekd-menu.ekd-inline-picker{position:static;margin:6px}\n.ekd-note{padding:4px 6px;font-size:12px;color:var(--ekdp-text-secondary)}\n.ekd-sites{display:flex;gap:2px;padding:0;min-width:0;overflow-x:auto;scrollbar-width:none}\n.ekd-sites::-webkit-scrollbar{display:none}\n.ekd-sites button,.ekd-site{min-height:24px;padding:2px 8px;border:1px solid var(--ekdp-line);border-radius:999px;font-size:12px;flex:0 0 auto;white-space:nowrap}\n.ekd-sites button[aria-pressed=true]{border-color:var(--ekdp-accent);color:var(--ekdp-accent);background:var(--soft,color-mix(in srgb,var(--ekdp-accent) 12%,var(--ekdp-bg)))}\n.ekd-menu .ekd-sites{flex-wrap:wrap;overflow:visible;padding:2px 6px}\n.ekd-draftbar{display:flex;align-items:center;gap:6px;font-size:12px;padding:5px 10px;border-top:1px solid var(--ekdp-line);background:var(--ekdp-bg-secondary);color:var(--ekdp-text-secondary);flex:0 0 auto}\n.ekd-draftbar .ekd-grow{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.ekd-body{position:relative;flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden}\n.ekd-view{display:flex;flex-direction:column;position:absolute;inset:0;min-width:0;min-height:0}\n.ekd-fallback{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:var(--ekdp-text-secondary);background:var(--ekdp-bg);z-index:2}\n.ekd-fallback p{margin:0;max-width:42ch}\n.ekd-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px 14px 20px;display:flex;flex-direction:column;gap:10px}\n.ekd-empty{margin:auto;text-align:center;color:var(--ekdp-text-secondary);display:flex;flex-direction:column;gap:6px;align-items:center;padding:24px}\n.ekd-msg{display:flex;flex-direction:column;gap:4px;border-radius:8px;padding:8px 10px;background:var(--ekdp-bg-secondary);border:1px solid transparent;min-width:0}\n.ekd-msg.is-mine{align-self:flex-end;width:fit-content;max-width:86%;background:var(--color-hover,color-mix(in srgb,var(--ekdp-text) 6%,var(--ekdp-bg)))}\n.ekd-msg:not(.is-mine){background:transparent}\n.ekd-workspace{font-size:12px;color:var(--ekdp-text-secondary);overflow-wrap:anywhere}\n.ekd-msg.is-pick{border-color:var(--ekdp-accent)}\n.ekd-msg-head{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--ekdp-text-secondary);min-width:0}\n.ekd-msg-head .ekd-who{font-weight:600;color:var(--ekdp-text)}\n.ekd-msg-head time{margin-left:auto;flex:0 0 auto;opacity:0;transition:opacity .12s}\n.ekd-msg:hover .ekd-msg-head time,.ekd-msg:focus-within .ekd-msg-head time{opacity:1}\n.ekd-msg-text{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}\n.ekd-msg-actions{display:flex;gap:4px;opacity:0;transition:opacity .12s}\n.ekd-msg:hover .ekd-msg-actions,.ekd-msg:focus-within .ekd-msg-actions{opacity:1}\n.ekd-msg-actions button{font-size:12px;min-height:22px;padding:0 6px;color:var(--ekdp-text-secondary)}\n.ekd-tool{font-size:12px;color:var(--ekdp-text-secondary);background:color-mix(in srgb,var(--ekdp-bg-secondary) 80%,transparent);border-radius:6px;padding:4px 8px;white-space:pre-wrap;overflow-wrap:anywhere}\n.ekd-tool summary{cursor:pointer;min-height:22px}\n.ekd-tool summary:focus-visible,.ekd-plan-table:focus-visible{outline:2px solid var(--ekdp-accent);outline-offset:2px}\n.ekd-reasoning{margin:2px 0;font-size:inherit;line-height:1.5}\n.ekd-reasoning>div{padding:4px 0 6px}\n.ekd-plan-text{min-width:0;overflow-wrap:anywhere;line-height:1.55}\n.ekd-plan-text:empty{display:none}\n.ekd-plan-text p{margin:5px 0;white-space:pre-wrap}\n.ekd-plan-text :is(h2,h3,h4,h5,h6){margin:14px 0 4px;line-height:1.35;font-size:1em;font-weight:600}\n.ekd-plan-text h2{font-size:1.15em}\n.ekd-plan-text :is(ol,ul){padding-inline-start:20px;margin:4px 0 8px}\n.ekd-plan-text li+li{margin-top:2px}\n.ekd-plan-text li> :is(ol,ul){margin-block:3px}\n.ekd-plan-text :not(pre)>code{font-family:var(--ekdp-font-mono);font-size:.93em;background:var(--color-hover,transparent);border-radius:6px;padding:1px 3px}\n.ekd-plan-table{max-width:100%;overflow-x:auto;margin:8px 0}\n.ekd-plan-table table{border-collapse:collapse;text-align:start;width:100%;font-variant-numeric:tabular-nums}\n.ekd-plan-table :is(th,td){text-align:start;vertical-align:top;border:1px solid var(--color-line,color-mix(in srgb,currentColor 20%,transparent));padding:4px 7px}\n.ekd-plan-table th{font-weight:600;background:var(--color-hover,transparent)}\n.ekd-retry{align-self:flex-start}\n.ekd-code{position:relative;display:block;margin:6px 0 0;padding:28px 10px 8px;border-radius:6px;background:var(--ekdp-bg-secondary);font-family:var(--ekdp-font-mono);font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}\n.ekd-code button{position:absolute;right:4px;top:4px;font-size:11px;min-height:20px;padding:0 6px}\n.ekd-composer{flex:0 0 auto;border-top:1px solid var(--ekdp-line);padding:8px 10px;display:flex;flex-direction:column;gap:6px;background:var(--ekdp-bg)}\n.ekd-composer textarea{width:100%;min-height:64px;max-height:34vh;resize:vertical;border:1px solid var(--ekdp-line);border-radius:8px;padding:8px 10px;background:var(--ekdp-bg);line-height:1.5}\n.ekd-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}\n.ekd-foot select{min-height:26px;max-width:46%;padding:2px 6px;min-width:0}\n.ekd-foot select.is-invalid{border-color:var(--ekdp-danger);color:var(--ekdp-danger)}\n.ekd-foot .ekd-spacer{flex:1 1 auto}\n.ekd-chip{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--color-hover,rgba(0,0,0,.05));color:var(--ekdp-text-secondary);white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis}\n.ekd-outline{border:1px solid var(--ekdp-line)!important;padding:3px 9px!important}\n.ekd-primary{background:var(--ekdp-accent)!important;color:#fff!important;padding:4px 10px!important}\n.ekd-primary:hover:not(:disabled){filter:brightness(1.06)}\n.ekd-danger{color:var(--ekdp-danger)!important}\n.ekd-subbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 10px;border-bottom:1px solid var(--ekdp-line);background:var(--ekdp-bg-secondary);flex:0 0 auto;min-width:0}\n.ekd-subbar select{min-height:26px;max-width:170px;padding:2px 6px;font-size:12px;min-width:0}\n.ekd-filter-btn{min-height:22px!important;padding:1px 8px!important;font-size:12px!important;border:1px solid var(--ekdp-line)!important;border-radius:999px!important}\n.ekd-variant-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px;border-radius:8px;border:1px solid var(--ekdp-line);background:var(--ekdp-bg-secondary);font-size:12px}\n.ekd-variant-bar select{min-height:24px;max-width:160px;padding:1px 6px;font-size:12px}\n.ekd-status{font-size:12px;color:var(--ekdp-text-secondary);min-width:0;overflow-wrap:anywhere}\n.ekd-status.is-error{color:var(--ekdp-danger)}\n.ekd-banner{display:flex;gap:6px;align-items:flex-start;font-size:12px;padding:6px 10px;border-bottom:1px solid var(--ekdp-line);background:color-mix(in srgb,var(--ekdp-warning) 16%,transparent)}\n.ekd-preview{display:flex;flex-direction:column;gap:8px;min-height:0;flex:1 1 auto;overflow-y:auto;padding:12px 14px 18px}\n.ekd-preview textarea{width:100%;min-height:150px;flex:1 1 auto;resize:vertical;border:1px solid var(--ekdp-line);border-radius:8px;padding:8px 10px;background:var(--ekdp-bg);line-height:1.5}\n.ekd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:6px}\n.ekd-field{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--ekdp-text-secondary);min-width:0}\n.ekd-field input,.ekd-field select{min-height:28px;padding:3px 7px;min-width:0}\n.ekd-list{display:flex;flex-direction:column;gap:4px;min-width:0}\n.ekd-item{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:6px;border:1px solid var(--ekdp-line);min-width:0;text-align:left;width:100%;background:none}\n.ekd-item .ekd-grow{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.ekd-item small{color:var(--ekdp-text-secondary);white-space:nowrap}\n.ekd-check{display:flex;gap:6px;align-items:flex-start;padding:6px 8px;border-radius:6px;border:1px solid var(--ekdp-line);min-width:0;font-size:13px;cursor:pointer}\n.ekd-check input{margin-top:3px;flex:0 0 auto}\n.ekd-check span{overflow-wrap:anywhere;min-width:0}\n.ekd-check.is-role{display:block;height:100%;padding:8px}\n.ekd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}\n@media (prefers-reduced-motion:reduce){.ekd-p *{transition:none!important;animation:none!important}}\n@container (max-width: 420px){\n  .ekd-tools .ekd-label{display:none}\n  .ekd-sites{padding:4px}\n  .ekd-scroll{padding:10px}\n}\n.ekd-guide{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;justify-content:space-between;padding:8px 12px 3px}\n.ekd-guide>span{font-weight:600}\n.ekd-scope{padding:3px 12px 7px;color:var(--ekdp-muted);font-size:12px}\n.ekd-scope.allows-changes{color:var(--ekdp-text);font-weight:600}\n.ekd-banner>button{margin-inline-start:8px}\n';

// plugins/planner-src/src/entry/renderer.js
var PLUGIN_ID = "kimicode-plus.planner";
var PLANNER_ENTRY_ICON = "M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16Zm3 5-2 4-4 2 2-4Z";
var STORAGE_KEYS = {
  sites: "planner.sites",
  lastWeb: "planner.lastWebUrl",
  source: "planner.source",
  settings: "planner.settings"
};
var GAPS = {
  directory: "插件接口没有目录选择器，新会话工作目录需要手工输入已存在的路径。"
};
export async function activate(ctx) {
  const pluginId = ctx.plugin?.id || PLUGIN_ID;
  const { storage, planner, handoff, browser, commands, sessions, models: modelsApi } = ctx;
  const supported = (feature) => !ctx.plugin?.platformLimitations?.some((item) => item.feature === feature);
  const webAvailable = supported("browser.view");
  const windowHost = supported("window.popout") ? ctx.window : undefined;
  const surface = ctx.plugin?.surface === "popout" ? "popout" : "host";
  const state = {
    source: webAvailable ? "web" : "local",
    sites: DEFAULT_SITES.map((site) => ({ ...site })),
    lastWebUrl: DEFAULT_SITES[0].url,
    drafts: { web: "", local: "" },
    draftStatus: { web: null, local: null },
    view: null,
    viewUrl: "",
    extraction: null,
    selected: /* @__PURE__ */ new Set(),
    pickOpen: false,
    previewSeq: 0,
    previewDraftSeq: 0,
    preview: null,
    committed: null,
    status: "",
    statusError: false,
    recoverSource: false,
    busy: "",
    fillMode: "summary",
    pendingFill: null,
    fillGeneration: 0,
    fillInFlight: false,
    summarize: {
      busy: false,
      model: "",
      cancel: null,
      seq: 0
    },
    local: {
      thread: null,
      threads: [],
      showAllThreads: false,
      models: [],
      modelsLoaded: false,
      model: "",
      preset: "review",
      custom: { context: true, skills: false, tools: false, readOnly: true },
      effort: "",
      sourceSessionId: ctx.activeSessionId?.() || "",
      operation: "",
      stopping: false,
      draftRevision: 0,
      selectionGeneration: 0,
      confirmingDelete: "",
      renamingId: "",
      renameDraft: "",
      renameBusy: false
    },
    handoffModels: [],
    sessions: null
  };
  const el = {};
  const mount = {
    panelHandle: null,
    mountHost: null,
    shadow: null,
    root: null,
    syncFrame: null,
    sidebarRelease: null,
    panelObserver: null,
    disposed: false,
    threadSubscription: null,
    threadFrame: null,
    cleanup: null
  };
  const actions = { setStatus, setMenuOpen, applyChrome, renderDraftStatus, renderScope, setSource, panelVisible };
  const app = {
    ctx,
    pluginId,
    storage,
    planner,
    handoff,
    browser,
    commands,
    sessions,
    modelsApi,
    webAvailable,
    windowHost,
    surface,
    state,
    el,
    mount,
    STORAGE_KEYS,
    GAPS,
    actions,
    get document() {
      return mount.mountHost?.ownerDocument ?? globalThis.document;
    },
    get window() {
      return app.document?.defaultView ?? globalThis.window;
    },
    get navigator() {
      return app.window?.navigator;
    },
    get ResizeObserver() {
      return app.window?.ResizeObserver;
    },
    ...createDom(() => app.document)
  };
  const { node, button } = app;
  Object.assign(actions, createPersistence(app));
  const panelBrowser = createPanelBrowser(app);
  Object.assign(actions, panelBrowser, createWebSummary(app), createThreadState(app), createWebPane(app), createLocalPane(app), createPreviewPane(app));
  const {
    resetFillUi,
    renderToolbar,
    renderPicker,
    buildBar,
    buildWebPane,
    buildPickPane,
    renderThread,
    buildLocalPane,
    buildComposer,
    renderPreview,
    buildPreviewPane,
    openPreview,
    loadModels,
    persist,
    flushDrafts,
    retryDraft,
    restore,
    rectOf,
    scheduleSync,
    ensureView,
    refreshCurrentUrl,
    viewLauncher,
    bindBrowserMount,
    unbindBrowserMount,
    disposeBrowser
  } = actions;
  function setStatus(text, isError = false, recoverSource = false) {
    state.status = String(text || "");
    state.statusError = Boolean(isError) && Boolean(text);
    state.recoverSource = recoverSource;
    if (!el.banner) return;
    el.banner.hidden = !state.status;
    el.banner.classList.toggle("is-error", state.statusError);
    el.bannerText.textContent = state.status;
    el.changeSource.hidden = !recoverSource || !webAvailable;
    scheduleSync();
  }
  function renderScope() {
    if (!el.scope) return;
    const source = state.preview?.from || state.source;
    const canWrite = source === "local" && !planOptions(state.local.preset, state.local.custom).readOnly;
    el.scope.textContent = source === "example" ? "示例 · 仅供预览" : (source === "web" ? "网页来源" : "本地来源") + " · " + (canWrite ? "允许改动（需审批）" : "仅讨论");
    el.scope.classList.toggle("allows-changes", canWrite);
  }
  function renderDraftStatus() {
    if (!el.draftIssue) return;
    const source = state.preview?.from === "web" ? "web" : state.source;
    const issue = state.draftStatus[source];
    el.draftIssue.hidden = !issue;
    if (!issue) return;
    const label = source === "web" ? "网页草稿" : "本地草稿";
    const detail = issue.omitted ? `（第 ${issue.kept + 1}–${issue.kept + issue.omitted} 字符，${issue.originalBytes - issue.bytes} 字节）` : "";
    el.draftIssueText.textContent = issue.error ? label + " · " + issue.error + (detail ? " · 此范围超出保存上限" + detail : "") : `${label}已保存前 ${issue.kept} 个字符（${issue.bytes} 字节），末尾${detail}仅保留在当前面板。`;
    el.retryDraft.hidden = !issue.error;
    scheduleSync();
  }
  function setMenuOpen(open) {
    if (!el.menu) return;
    const next = Boolean(open);
    el.menu.hidden = !next;
    if (el.moreBtn) el.moreBtn.setAttribute("aria-expanded", String(next));
  }
  function applyChrome() {
    for (const [name, target] of Object.entries(el.sourceButtons || {})) {
      target.setAttribute("aria-pressed", String(state.source === name));
    }
    if (el.webPane) el.webPane.hidden = state.source !== "web" || state.pickOpen || Boolean(state.preview);
    if (el.localPane) el.localPane.hidden = state.source !== "local" || state.pickOpen || Boolean(state.preview);
    if (el.pickPane) el.pickPane.hidden = !state.pickOpen;
    if (el.previewPane) el.previewPane.hidden = !state.preview;
    if (el.webTools) el.webTools.hidden = state.source !== "web";
    if (el.localTools) el.localTools.hidden = state.source !== "local";
    if (el.composer) el.composer.hidden = state.source !== "local" || state.pickOpen || Boolean(state.preview);
    if (el.webDraft) {
      const has = Boolean(state.drafts.web.trim());
      el.webDraft.hidden = !has || state.source !== "web" || state.pickOpen || Boolean(state.preview);
      el.webDraftResume.disabled = !has;
      el.webDraftClear.disabled = !has;
      el.webDraftText.textContent = has ? "网页草稿 · " + state.drafts.web.length + " 字符" : "";
    }
    if (el.guide) el.guide.hidden = Boolean(state.preview || state.pickOpen);
    renderScope();
    renderDraftStatus();
    scheduleSync();
  }
  function renderRoot() {
    mount.root = node("div", "ekd-p");
    mount.root.append(buildBar());
    const guide = node("div", "ekd-guide");
    el.guide = guide;
    const example = button("预览示例方案", "ekd-outline");
    example.addEventListener("click", () => openPreview(
      "## 目标与范围\n让新成员能在五分钟内运行项目。\n\n## 实施步骤\n1. 核对启动命令与依赖。\n2. 补充快速开始和常见错误。\n\n## 验证步骤\n在干净目录运行启动命令，确认页面可打开。",
      "example"
    ));
    guide.append(node("span", "", "先理清方案，再把确认过的计划发给执行对话"), example);
    el.scope = node("div", "ekd-scope");
    el.banner = node("div", "ekd-banner");
    el.bannerText = node("span");
    el.bannerText.setAttribute("role", "status");
    el.changeSource = button("换来源", "ekd-outline");
    el.changeSource.addEventListener("click", () => {
      setStatus("");
      setSource(state.source === "web" ? "local" : "web");
    });
    el.banner.append(el.bannerText, el.changeSource);
    el.draftIssue = node("div", "ekd-banner");
    el.draftIssueText = node("span");
    el.draftIssueText.setAttribute("role", "status");
    el.retryDraft = button("重试保存", "ekd-outline");
    el.retryDraft.addEventListener("click", () => retryDraft(state.preview?.from === "web" ? "web" : state.source));
    el.draftIssue.append(el.draftIssueText, el.retryDraft);
    mount.root.append(guide, el.scope, el.banner, el.draftIssue);
    setStatus(state.status, state.statusError, state.recoverSource);
    const body = node("div", "ekd-body");
    body.append(buildWebPane(), buildLocalPane(), buildPickPane(), buildPreviewPane());
    mount.root.append(body, buildComposer());
    renderToolbar();
    renderThread();
    renderPicker();
    renderPreview();
    applyChrome();
  }
  function setSource(source) {
    if (source !== "local" && (source !== "web" || !webAvailable)) return;
    if (state.source === source) {
      applyChrome();
      return;
    }
    flushDrafts();
    resetFillUi();
    state.source = source;
    if (state.preview && !state.preview.committing) {
      state.preview = null;
      state.committed = null;
      state.previewSeq++;
    }
    state.pickOpen = false;
    setMenuOpen(false);
    void persist(STORAGE_KEYS.source, source);
    if (source === "web") {
      viewLauncher.resetAutoFailure();
      void ensureView().then(() => renderToolbar());
    } else {
      if (el.draft) el.draft.value = state.drafts.local;
      refreshModels();
    }
    applyChrome();
  }
  function panelVisible() {
    if (!mount.mountHost || !mount.mountHost.isConnected) return false;
    if (mount.mountHost.hidden) return false;
    return Boolean(rectOf(mount.mountHost));
  }
  function panelStateChanged() {
    const visible = panelVisible();
    if (visible && !mount.sidebarRelease && ctx.layout) mount.sidebarRelease = ctx.layout.acquireSidebarCollapse();
    if (!visible && mount.sidebarRelease) {
      mount.sidebarRelease.dispose();
      mount.sidebarRelease = null;
    }
    if (!visible) {
      flushDrafts();
      if (state.pendingFill || state.fillInFlight || el.sessionPicker && !el.sessionPicker.hidden) resetFillUi();
    }
    if (visible) {
      if (!state.view && !viewLauncher.pending && !viewLauncher.autoFailed && state.source === "web") {
        void ensureView().then(() => renderToolbar());
      } else if (state.view && state.source === "web" && typeof state.view.onNavigate !== "function") {
        void refreshCurrentUrl();
      }
      if (!state.local.models.length) {
        void loadModels().then(() => renderThread()).catch((error) => setStatus("读取模型失败：" + errorText(error), true));
      }
      renderToolbar();
    }
    scheduleSync();
  }
  const modelEvents = ["ekd:official-config-changed", "ekd:config-saved", "ekd:account-switched"];
  function refreshModels() {
    state.handoffModels = [];
    void loadModels({ force: true }).then(() => renderThread()).catch((error) => setStatus("读取模型失败：" + errorText(error), true));
    renderThread();
  }
  function observePanel() {
    const { ResizeObserver, window, document } = app;
    if (!mount.mountHost) return;
    if (typeof ResizeObserver !== "undefined") {
      mount.panelObserver = new ResizeObserver(() => panelStateChanged());
      mount.panelObserver.observe(mount.mountHost);
      if (mount.mountHost.parentElement) mount.panelObserver.observe(mount.mountHost.parentElement);
      if (el.viewport) mount.panelObserver.observe(el.viewport);
    }
    for (const name of modelEvents) window.addEventListener(name, refreshModels);
    window.addEventListener("resize", scheduleSync);
    document.addEventListener("visibilitychange", scheduleSync);
    document.addEventListener("pointerdown", onHostInteraction, true);
    document.addEventListener("focusin", onHostInteraction, true);
    document.addEventListener("keydown", onHostInteraction, true);
  }
  function onHostInteraction(event) {
    if (!mount.mountHost) return;
    if (shouldCloseMenuOnInteraction(event, el.menu, el.moreBtn)) {
      if (event?.type === "keydown" && event.key === "Escape") {
        event.stopPropagation?.();
        el.moreBtn?.focus?.();
      }
      setMenuOpen(false);
    }
    scheduleSync();
  }
  function releasePanelObservers() {
    const { window, document } = app;
    mount.panelObserver?.disconnect();
    mount.panelObserver = null;
    for (const name of modelEvents) window?.removeEventListener(name, refreshModels);
    window?.removeEventListener("resize", scheduleSync);
    document?.removeEventListener("visibilitychange", scheduleSync);
    document?.removeEventListener("pointerdown", onHostInteraction, true);
    document?.removeEventListener("focusin", onHostInteraction, true);
    document?.removeEventListener("keydown", onHostInteraction, true);
  }
  ctx.onDispose(() => {
    mount.disposed = true;
    state.summarize.seq++;
    const pendingSummarizeCancel = state.summarize.cancel;
    state.summarize.cancel = null;
    state.summarize.busy = false;
    if (typeof pendingSummarizeCancel === "function") {
      void pendingSummarizeCancel().catch(() => {
      });
    }
    flushDrafts();
    mount.cleanup?.();
    mount.threadSubscription?.dispose();
    mount.threadSubscription = null;
    disposeBrowser();
  });
  await restore();
  if (mount.disposed) return;
  if (ctx.entry) {
    ctx.entry.add({
      id: "planner",
      title: "规划",
      icon: PLANNER_ENTRY_ICON,
      open: () => {
        if (!mount.panelHandle) {
          setStatus("右侧面板尚未就绪，请稍后再试。", true);
          return;
        }
        mount.panelHandle.open();
        panelStateChanged();
      }
    });
  }
  if (!ctx.rightPanel) {
    ctx.log("warn", "规划插件没有获得右侧面板能力（ui:right-panel），面板不会出现。");
    return { status: "degraded" };
  }
  mount.panelHandle = ctx.rightPanel.mount({
    title: "规划",
    render: (element) => {
      mount.cleanup?.();
      mount.mountHost = element;
      const { document } = app;
      const host = document.createElement("div");
      host.setAttribute("data-ekdp-thinking-root", "");
      const applyTheme = (theme) => {
        const scheme = theme?.scheme === "dark" ? "dark" : "light";
        host.dataset.ekdpScheme = scheme;
        host.dataset.colorScheme = scheme;
      };
      applyTheme(ctx.ui?.theme?.());
      const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
      host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;height:100%";
      mount.shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = planner_default;
      mount.shadow.append(style);
      element.append(host);
      renderRoot();
      mount.shadow.append(mount.root);
      observePanel();
      void bindBrowserMount();
      panelStateChanged();
      const cleanup = () => {
        if (mount.cleanup !== cleanup) return;
        mount.cleanup = null;
        themeSub?.dispose?.();
        flushDrafts();
        resetFillUi();
        releasePanelObservers();
        actions.invalidateModels();
        state.handoffModels = [];
        mount.sidebarRelease?.dispose();
        mount.sidebarRelease = null;
        void unbindBrowserMount();
        if (mount.threadFrame !== null) app.window?.cancelAnimationFrame(mount.threadFrame);
        mount.threadFrame = null;
        host.remove();
        mount.root = null;
        mount.shadow = null;
        mount.mountHost = null;
        for (const key of Object.keys(el)) delete el[key];
      };
      mount.cleanup = cleanup;
      return cleanup;
    }
  });
  return {
    status: "active",
    panel() {
      return { open: () => mount.panelHandle?.open(), close: () => mount.panelHandle?.close(), open_: Boolean(mount.panelHandle?.open_) };
    }
  };
}
export {
  COMPOSER_SOURCE,
  CURRENT_URL_SOURCE,
  DEFAULT_SITES,
  DRAFT_BUDGET,
  DRAFT_KEYS,
  GENERIC_PAGE_ADAPTER_SOURCE,
  MAX_EXTRACT_TOTAL,
  MAX_MESSAGES,
  MAX_MESSAGE_CHARS,
  MAX_SITES,
  PLANNER_ENTRY_ICON,
  PLUGIN_ID,
  PRESETS,
  SITE_ADAPTERS,
  adapterFor,
  addSite,
  approvePlan,
  boundDraft,
  buildHandoffText,
  buildSummarizePrompt,
  chooseExtraction,
  clockText,
  closePopoutWindow,
  composerFor,
  createBrowserSync,
  createDom,
  createPanelBrowser,
  createPersistence,
  createPlanMarkdownCache,
  createPlannerConfigQueue,
  createViewLauncher,
  createWebSummary,
  defaultHandoffMode,
  draftWith,
  effortSelectionState,
  errorText,
  extractMessageDiffs,
  fillPlan,
  handoffInput,
  isPlanningMessage,
  loadPlannerModels,
  localRunLocked,
  matchSite,
  nearBottom,
  normalizeMessages,
  normalizeModelItems,
  normalizeSites,
  normalizeUrl,
  openButtonState,
  openSessionTarget,
  openTarget,
  parsePlanMarkdown,
  pickHandoffModel,
  planHandoffSummary,
  planOptions,
  plannerSettings,
  popoutIntoWindow,
  removeSite,
  renamePlannerThread,
  restoreDrafts,
  roleLabel,
  runPageAction,
  runWebSummarization,
  sameHandoffPayload,
  selectPlanningIds,
  sendPlanMessage,
  sessionDiff,
  sessionDirectoryLabel,
  sessionSummary,
  shouldCloseMenuOnInteraction,
  splitCodeBlocks,
  stopPlan,
  stripWebNoise,
  threadActions,
  threadCanContinue,
  verifyDraftFill
};
