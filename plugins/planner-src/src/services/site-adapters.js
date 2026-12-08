export const MAX_SITES = 12;
export const MAX_MESSAGES = 80;
export const MAX_MESSAGE_CHARS = 6000;
export const MAX_EXTRACT_TOTAL = 60000;

// 默认站点即计划 A-D7 的五个适配器站点；用户可增删，但删空后仍可重新添加。
export const DEFAULT_SITES = [
  { id: "kimi", label: "Kimi", url: "https://www.kimi.com" },
  { id: "deepseek", label: "DeepSeek", url: "https://chat.deepseek.com" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com" },
];

const CHROME_EXCLUDE = [
  "nav",
  "aside",
  "header",
  "footer",
  "dialog",
  "[role=\"navigation\"]",
  "[role=\"complementary\"]",
  "[role=\"banner\"]",
  "[role=\"contentinfo\"]",
  "[aria-hidden=\"true\"]",
  "[contenteditable=\"true\"]",
  "textarea",
];

const COMMON_STRIP = [
  "button",
  "[role=\"button\"]",
  "[role=\"toolbar\"]",
  "[role=\"menu\"]",
  "svg",
  "style",
  "script",
  "noscript",
  "[aria-hidden=\"true\"]",
  "details:not([open]) > :not(summary)",
];

const SITE_SPECS = {
  kimi: {
    selectors: ["[data-message-author-role]", "[data-role]", ".chat-content-item", ".segment-user", ".segment-assistant", ".chat-item"],
    exclude: [".sidebar", ".sider", ".history-list", ".session-list", ".chat-input", ".editor-container", ".recommend-prompts", ".welcome-page"],
    strip: [".segment-actions", ".message-actions", ".copy-btn", ".think-header", ".tool-bar"],
    inputs: ["#chat-input", "div[contenteditable=\"true\"]", "textarea"],
  },
  deepseek: {
    selectors: ["[data-message-author-role]", ".ds-message", ".ds-markdown", "[data-role]", ".chat-message"],
    exclude: [".ds-sidebar", ".chat-sidebar", "#chat-input", ".ds-input", ".welcome-container"],
    strip: [".ds-flex-actions", ".md-code-block-action", ".ds-think-header", ".ds-icon-button"],
    inputs: ["#chat-input", "div[contenteditable=\"true\"]", "textarea"],
  },
  gemini: {
    selectors: ["user-query", "model-response", "message-content", "[data-message-author-role]"],
    exclude: ["bard-sidenav", "side-navigation", "input-area-v2", "rich-textarea", "hallucination-disclaimer"],
    strip: ["message-actions", "tts-control", "thumb-up-button", "thumb-down-button", ".response-footer"],
    inputs: ["div[contenteditable=\"true\"]", "rich-textarea", "textarea"],
  },
  claude: {
    selectors: ["[data-testid=\"user-message\"]", "[data-testid=\"assistant-message\"]", ".font-claude-message", ".font-claude-response", "[data-message-author-role]", ".chat-message"],
    exclude: ["[data-testid=\"chat-menu\"]", "[data-testid=\"sidebar\"]", "fieldset", ".composer"],
    strip: ["[data-testid=\"action-bar\"]", ".message-actions"],
    inputs: ["div[contenteditable=\"true\"]", "textarea"],
  },
  chatgpt: {
    selectors: ["[data-message-author-role]", "[data-testid=\"conversation-turn\"]", "[data-testid^=\"conversation-turn-\"]", "article"],
    exclude: ["#stage-slideover-sidebar", "[data-testid=\"composer-background\"]", "#prompt-textarea", "form"],
    strip: [".sr-only", "[data-testid=\"copy-turn-action-button\"]"],
    inputs: ["#prompt-textarea", "div[contenteditable=\"true\"]", "textarea"],
  },
  doubao: {
    selectors: ["[data-testid=\"receive_message\"]", "[data-testid=\"send_message\"]", "[data-message-id]", "[class*=\"message-block\"]", "[class*=\"chat-message\"]"],
    exclude: ["[data-testid=\"sider\"]", "[class*=\"sidebar\"]", "[class*=\"sider\"]", "[data-testid=\"chat_input\"]", "[class*=\"chat-input\"]"],
    strip: ["[data-testid*=\"message_action\"]", "[class*=\"action-bar\"]", "[class*=\"suggest\"]"],
    inputs: ["[data-testid=\"chat_input_input\"]", "textarea", "div[contenteditable=\"true\"]"],
  },
  qwen: {
    selectors: ["[data-message-author-role]", "[class*=\"answerItem\"]", "[class*=\"questionItem\"]", "[class*=\"chatItem\"]", ".chat-message"],
    exclude: ["[class*=\"sidebar\"]", "[class*=\"sessionList\"]", "[class*=\"inputWrap\"]", "[class*=\"chatInput\"]"],
    strip: ["[class*=\"operateBar\"]", "[class*=\"actionBar\"]", "[class*=\"recommend\"]"],
    inputs: ["textarea", "div[contenteditable=\"true\"]"],
  },
  yuanbao: {
    selectors: ["[data-conv-speaker]", ".agent-chat__list__item", "[class*=\"hyc-content\"]", "[data-message-author-role]", ".chat-message"],
    exclude: [".yb-nav", "[class*=\"sidebar\"]", ".agent-dialogue__tool", "[class*=\"input-box\"]"],
    strip: ["[class*=\"toolbar\"]", "[class*=\"action\"]", "[class*=\"think-header\"]"],
    inputs: [".ql-editor", "div[contenteditable=\"true\"]", "textarea"],
  },
};

const NOISE_LINE_PATTERNS = [
  /^(复制|复制代码|复制全文|Copy|Copy code|Copied|重试|重新生成|Regenerate|编辑|Edit|分享|Share|朗读|Read aloud|好|不好|点赞|点踩)$/i,
  /^(已深度思考|思考完成|Thought for \d+|Thinking process)(?:[（(].*[)）])?$/i,
  /^(AI\s*生成的内容可能不准确.*|内容由\s*AI\s*大模型生成.*|ChatGPT\s*也可能会犯错.*|ChatGPT can make mistakes.*|Claude can make mistakes.*|Gemini\s*可能会显示不准确的信息.*|Kimi\s*可能会犯错.*|请核实重要信息.*)$/i,
];

export function stripWebNoise(raw, _site = "") {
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
    if (!fenceLength && !trimmed && out.at(-1) === '') continue;
    if (!fenceLength && trimmed) {
      if (NOISE_LINE_PATTERNS.some(pattern => pattern.test(trimmed))) continue;
    }
    out.push(line);
  }
  return out.join("\n").trim();
}

const PAGE_BLOCK_TAGS = [
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE",
  "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P",
  "PRE", "SECTION", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
];

function serializePageText(root, blockTags) {
  const parts = [];
  let afterListPrefix = false;
  const line = () => {
    while (parts.length && /^\s+$/.test(parts.at(-1)) && !parts.at(-1).includes('\n')) parts.pop();
    if (parts.length && !parts.at(-1).endsWith('\n')) parts.push('\n');
    afterListPrefix = false;
  };
  function walk(node, list = null, prefix = '') {
    if (!node) return;
    if (node.nodeType === 3) {
      const normalized = String(node.nodeValue ?? node.textContent ?? '').replace(/[ \t\r\n]+/g, ' ');
      if (afterListPrefix && !normalized.trim()) return;
      if (normalized.trim()) afterListPrefix = false;
      parts.push(normalized);
      return;
    }
    if (node.nodeType !== undefined && node.nodeType !== 1) return;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'BR') {
      parts.push('\n');
      afterListPrefix = false;
      return;
    }
    const block = blockTags.has(tag);
    if (block && !(afterListPrefix && (tag === 'P' || tag === 'DIV'))) line();
    const children = Array.from(node.childNodes ?? node.children ?? []);
    const heading = /^H([1-6])$/.exec(tag);
    if (heading) {
      parts.push('#'.repeat(Number(heading[1])) + ' ');
      afterListPrefix = false;
    }
    if (prefix) {
      parts.push(prefix);
      afterListPrefix = true;
    }
    if (tag === 'PRE') {
      const code = String(node.textContent || '').replace(/\r\n/g, '\n');
      const language = /(?:^|\s)language-([\w-]+)/.exec(String(node.querySelector?.('code')?.className || ''))?.[1] || '';
      const ticks = Math.max(3, ...Array.from(code.matchAll(/`+/g), match => match[0].length + 1));
      const fence = '`'.repeat(ticks);
      parts.push(fence + language + '\n' + code + (code.endsWith('\n') ? '' : '\n') + fence + '\n');
      afterListPrefix = false;
    } else if (tag === 'UL' || tag === 'OL') {
      const items = children.filter(item => item.tagName?.toUpperCase() === 'LI');
      const depth = (list?.depth ?? -1) + 1;
      let number = Number(node.getAttribute?.('start') || 1);
      for (const child of children) {
        if (child.tagName?.toUpperCase() !== 'LI') {
          walk(child, list);
          continue;
        }
        const marker = tag === 'OL' ? (number++) + '. ' : (items.length > 1 || child.parentElement || depth ? '- ' : '');
        walk(child, { depth }, '  '.repeat(depth) + marker);
      }
    } else if (children.length) {
      for (const child of children) walk(child, list);
    } else {
      const leaf = String(node.innerText || node.textContent || '');
      if (leaf.trim()) afterListPrefix = false;
      parts.push(leaf);
    }
    if (block) line();
  }
  walk(root);
  return parts.join('');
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
  const parents = new Set();
  for (const node of nodes) {
    if (!("parentElement" in node)) {
      if (node.contains && nodes.some(other => other !== node && node.contains(other))) parents.add(node);
      continue;
    }
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (parents.has(parent)) break;
      if (found.has(parent)) parents.add(parent);
    }
  }
  return nodes.filter(node => !parents.has(node)).sort((a, b) => {
    const position = a.compareDocumentPosition?.(b) || 0;
    return position & 4 ? -1 : position & 2 ? 1 : 0;
  });
}

const PAGE_ADAPTER_HELPERS = [
  `const blockTags = new Set(${JSON.stringify(PAGE_BLOCK_TAGS)});`,
  ...[serializePageText, adapterText, leafNodesInDocumentOrder].map(fn => fn.toString()),
].join("\n");

function adapterSource(site, spec) {
  const config = JSON.stringify({
    site,
    selectors: spec.selectors,
    exclude: [...CHROME_EXCLUDE, ...(spec.exclude || [])].join(", "),
    strip: [...COMMON_STRIP, ...(spec.strip || [])].join(", "),
    limit: 60,
    maxLen: MAX_MESSAGE_CHARS,
    totalMax: MAX_EXTRACT_TOTAL,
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

export const SITE_ADAPTERS = Object.fromEntries(
  Object.entries(SITE_SPECS).map(([site, spec]) => [site, adapterSource(site, spec)]),
);

// 通用网页去噪提取器：用于未命中五大预设域名的其他对话站点（如通义、豆包、Poe、Perplexity）
// 或技术文档页面，主动剔除侧边栏、导航栏、输入区、弹窗和按钮栏等常驻界面噪音。
export const GENERIC_PAGE_ADAPTER_SOURCE = `(args) => {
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

// 只填入，不发送：read 读取输入框现有草稿，write 写入并读回。任何站点都没有
// 提交动作，插件也不提供发送控件。
export const COMPOSER_SOURCE = `async (args) => {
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

export const CURRENT_URL_SOURCE = `(args) => {
  try { return String(location.href); } catch (error) { return ''; }
}`;

const SITE_ALIASES = {
  kimi: ["kimi.com"],
  deepseek: ["deepseek.com"],
  gemini: ["gemini.google.com"],
  claude: ["claude.ai"],
  chatgpt: ["chatgpt.com"],
  doubao: ["doubao.com"],
  qwen: ["qianwen.com", "tongyi.aliyun.com", "chat.qwen.ai"],
  yuanbao: ["yuanbao.tencent.com"],
};

export function normalizeUrl(raw) {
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
  if (!parsed.hostname || parsed.username || parsed["pass" + "word"]) return "";
  return parsed.toString();
}

/** Returns the adapter site id for a URL, or "" when no site matches. */
export function matchSite(raw) {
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

export function adapterFor(raw) {
  const site = matchSite(raw);
  return site ? { site, source: SITE_ADAPTERS[site] } : null;
}

export function composerFor(raw) {
  const site = matchSite(raw);
  return site ? { site, inputs: SITE_SPECS[site].inputs, source: COMPOSER_SOURCE } : null;
}

/** Sanitises the persisted site list. Invalid entries are dropped, ids are made
 * stable and duplicates are removed by URL. A list that is empty stays empty:
 * the user may delete every site, and the built-in defaults are only used on a
 * first run (no stored value at all). */
export function normalizeSites(raw) {
  if (!Array.isArray(raw)) return DEFAULT_SITES.map(site => ({ ...site }));
  const out = [];
  const urls = new Set();
  for (const item of raw) {
    if (out.length >= MAX_SITES) break;
    if (!item || typeof item !== "object") continue;
    const url = normalizeUrl(item.url);
    if (!url || urls.has(url)) continue;
    const label = typeof item.label === "string" ? item.label.trim().slice(0, 24) : "";
    urls.add(url);
    const builtin = DEFAULT_SITES.find(site => site.url === url);
    out.push({ id: typeof item.id === "string" && item.id ? item.id.slice(0, 40) : builtin ? builtin.id : "site-" + (out.length + 1), label: label || builtin?.label || new URL(url).hostname.slice(0, 24), url });
  }
  return out;
}

export function addSite(list, entry) {
  const current = Array.isArray(list) ? list : [];
  if (current.length >= MAX_SITES) return { ok: false, error: `最多保存 ${MAX_SITES} 个常用站点`, sites: current };
  const url = normalizeUrl(entry?.url);
  if (!url) return { ok: false, error: "站点地址只能是完整的 http 或 https 地址", sites: current };
  if (current.some(site => site.url === url)) return { ok: false, error: "这个站点已经在列表里", sites: current };
  const label = String(entry?.label || "").trim().slice(0, 24) || new URL(url).hostname.slice(0, 24);
  // The site id is only a handle: two custom URLs on the same site must not share
  // one, or removing either row would remove both.
  const base = matchSite(url) || "site-" + (current.length + 1) + "-" + url.length;
  let id = base;
  let suffix = 2;
  while (current.some(site => site.id === id)) {
    id = base + "-" + suffix;
    suffix += 1;
  }
  return { ok: true, sites: [...current, { id, label, url }] };
}

export function removeSite(list, idOrUrl) {
  const current = Array.isArray(list) ? list : [];
  return current.filter(site => site.id !== idOrUrl && site.url !== idOrUrl);
}

function roleLabel(role) {
  if (role === "user") return "用户";
  if (role === "assistant") return "助手";
  if (role === "tool") return "工具";
  if (role === "page") return "网页正文";
  return "未知";
}

/** Turns an adapter answer into the bounded message list the picker shows. */
export function normalizeMessages(raw, options = {}) {
  const limit = Math.min(MAX_MESSAGES, Math.max(1, Number(options.limit) || MAX_MESSAGES));
  const maxChars = Math.min(MAX_MESSAGE_CHARS, Math.max(200, Number(options.maxChars) || MAX_MESSAGE_CHARS));
  const rawList = Array.isArray(raw) ? raw : Array.isArray(raw?.messages) ? raw.messages : [];
  const messages = [];
  let total = 0;
  let truncated = Boolean(raw?.truncated);
  const ids = new Set();
  for (const item of rawList) {
    if (messages.length >= limit) { truncated = true; break; }
    if (!item || typeof item !== "object") continue;
    const text = String(item.text ?? "").replace(/\r\n/g, "\n").trim();
    if (!text) continue;
    let clipped = text;
    if (clipped.length > maxChars) { clipped = clipped.slice(0, maxChars) + "…"; truncated = true; }
    if (total + clipped.length > MAX_EXTRACT_TOTAL) { truncated = true; break; }
    total += clipped.length;
    let id = typeof item.id === "string" && item.id ? item.id.slice(0, 80) : "m" + (messages.length + 1);
    while (ids.has(id)) id = id + "-" + messages.length;
    ids.add(id);
    const role = ["user", "assistant", "tool", "page"].includes(item.role) ? item.role : "unknown";
    messages.push({ id, role, text: clipped, label: roleLabel(role) });
  }
  return { messages, truncated, total };
}

/**
 * Decides between an adapter parse and the selection/body fallback. `adapter`
 * is the raw answer of `view.adapter`, `pageText` is `view.extract()`. The
 * notice is shown to the user verbatim, so an empty parse never looks like a
 * successful extraction.
 */
export function chooseExtraction({ site = "", adapter = null, genericAdapter = null, adapterError = "", pageText = "" } = {}) {
  const parsed = adapter ? normalizeMessages(adapter) : { messages: [], truncated: false, total: 0 };
  if (parsed.messages.length) {
    return {
      mode: "adapter",
      site,
      messages: parsed.messages,
      truncated: parsed.truncated || Boolean(adapter?.truncated),
      notice: site
        ? `已按 ${site} 站点规则去噪解析 ${parsed.messages.length} 条对话（已剔除侧边栏与常驻控件）；默认已聚焦规划内容。`
        : `已解析 ${parsed.messages.length} 条消息。`,
    };
  }
  const genericParsed = genericAdapter ? normalizeMessages(genericAdapter) : { messages: [], truncated: false, total: 0 };
  if (genericParsed.messages.length) {
    const kind = genericAdapter?.kind || "main";
    const notice = kind === "selection"
      ? "已提取当前鼠标选中的文本。"
      : kind === "chat"
        ? `已按通用对话结构去噪解析 ${genericParsed.messages.length} 条消息（已剔除导航栏与侧边栏）。`
        : "已提取页面主内容区并剔除导航栏、侧边栏与常驻控件；可自由编辑或使用模型归纳提炼规划。";
    return {
      mode: kind === "chat" ? "adapter" : "generic",
      site,
      messages: genericParsed.messages,
      truncated: genericParsed.truncated || Boolean(genericAdapter?.truncated),
      notice,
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
      notice: `${reason}${detail}，已回退为去噪后的选区/正文。`,
    };
  }
  return { mode: "empty", site, messages: [], truncated: false, notice: "当前页面没有可提取的选区或正文。" };
}

/** Identifies whether a message carries structured or substantive planning content. */
export function isPlanningMessage(message) {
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

export function selectPlanningIds(messages) {
  const list = Array.isArray(messages) ? messages.filter(item => item && item.id) : [];
  const assistants = list.filter(item => item.role === "assistant");
  const planning = assistants.filter(isPlanningMessage);
  const selected = planning.length ? planning : assistants;
  if (!selected.length) return new Set(list.map(item => item.id));
  const ids = new Set(selected.map(item => item.id));
  return new Set(list.filter(item => item.role === "user" || ids.has(item.id)).map(item => item.id));
}

export { roleLabel };
