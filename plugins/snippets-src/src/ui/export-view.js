import { privacyStatus, redactContent } from "../model/redact-rules.js";
import { copyText } from "../services/clipboard.js";
import { buildRedactedMarkdown, prepareExport } from "../state/export.js";
import { button, el, setPressed } from "./dom.js";
import { createKeyedList } from "./list.js";
import { renderShareCardToCanvas } from "./share-card.js";

function checkbox(doc, label, onChange) {
  const root = el(doc, "label", "ekdp-snip-check-row");
  const input = doc.createElement("input");
  input.type = "checkbox";
  const caption = el(doc, "span", "", label);
  input.addEventListener("change", () => onChange(Boolean(input.checked)));
  root.append(input, caption);
  return { root, input, caption };
}

function addHighlightedText(doc, target, text) {
  target.replaceChildren(...text.split(/(\[PATH\]|\[REDACTED\])/g).map((part, i) => i % 2
    ? el(doc, "mark", "ekdp-snip-mask", part) : el(doc, "span", "", part)));
}

export function mountExportView(doc, body, store) {
  const { state, ctx, setNotice } = store;
  const controls = el(doc, "section", "ekdp-snip-card");
  controls.appendChild(el(doc, "div", "ekdp-snip-card-title", "1. 选择分享内容"));
  const sourceRow = el(doc, "div", "ekdp-snip-toolbar");
  const fromSession = button(doc, "当前会话", () => {
    state.exportSource = "session";
    void store.loadCurrentSession();
    store.notifyAll();
  }, "ekdp-snip-chip");
  const fromBookmarks = button(doc, "已藏书签", () => {
    state.exportSource = "bookmarks";
    store.notifyAll();
  }, "ekdp-snip-chip");
  const refresh = button(doc, "刷新", () => void store.loadCurrentSession({ force: true }));
  sourceRow.append(fromSession, fromBookmarks, refresh);
  const paths = checkbox(doc, "遮盖文件路径和内网地址（收藏也使用此设置）", checked => {
    void store.mutatePrefs({ exportRedactPaths: checked });
  });
  paths.input.className = "ekdp-p-switch";
  paths.input.setAttribute("role", "switch");
  const sessionStatus = el(doc, "div", "ekdp-snip-card-meta");
  const selection = el(doc, "div", "ekdp-snip-stack");
  const selectionActions = el(doc, "div", "ekdp-snip-toolbar");
  const selectAll = button(doc, "全选", () => {
    for (const item of state.currentMessages) state.exportSelectedIds.add(item.id);
    store.notifyAll();
  });
  const selectNone = button(doc, "清空", () => {
    state.exportSelectedIds.clear();
    store.notifyAll();
  });
  const selectionCount = el(doc, "span", "ekdp-snip-card-meta");
  selectionActions.append(selectAll, selectNone, selectionCount);
  const selectionRows = el(doc, "div", "ekdp-snip-message-options");
  const rowControls = new WeakMap();
  const updateSelection = createKeyedList(selectionRows, item => {
    const row = checkbox(doc, "", checked => {
      if (checked) state.exportSelectedIds.add(item.id);
      else state.exportSelectedIds.delete(item.id);
      store.notifyAll();
    });
    rowControls.set(item, row);
    return row.root;
  });
  selection.append(selectionActions, selectionRows);
  controls.append(sourceRow, paths.root, sessionStatus, selection);

  const previewSection = el(doc, "section", "ekdp-snip-card");
  previewSection.appendChild(el(doc, "div", "ekdp-snip-card-title", "2. 预览与复核"));
  const modes = el(doc, "div", "ekdp-snip-toolbar");
  const mdMode = button(doc, "脱敏 Markdown", () => {
    state.exportPreviewMode = "markdown";
    store.notifyAll();
  }, "ekdp-snip-chip");
  const pngMode = button(doc, "对话分享卡 PNG", () => {
    state.exportPreviewMode = "card";
    store.notifyAll();
  }, "ekdp-snip-chip");
  modes.append(mdMode, pngMode);
  const cardThemes = el(doc, "div", "ekdp-snip-toolbar");
  const dark = button(doc, "暗色卡片", () => void store.mutatePrefs({ exportCardScheme: "dark" }), "ekdp-snip-chip");
  const light = button(doc, "亮色卡片", () => void store.mutatePrefs({ exportCardScheme: "light" }), "ekdp-snip-chip");
  cardThemes.append(dark, light);
  const audit = el(doc, "p", "ekdp-snip-audit");
  audit.setAttribute("role", "status");
  const coverage = el(doc, "details");
  coverage.append(el(doc, "summary", "", "覆盖规则与人工复核范围"), el(doc, "p", "", "检查已知令牌、密码字段、连接串凭据和私钥；启用路径遮盖时也检查常见文件路径和内网地址。自由文本里的账号、个人信息、未知密钥格式及图片内容需要人工复核。"));
  const hitSummary = el(doc, "details");
  hitSummary.appendChild(el(doc, "summary", "", "原文命中摘要（仅显示位置和数量）"));
  const hitList = el(doc, "ul", "ekdp-snip-audit-hits");
  hitSummary.appendChild(hitList);
  const empty = el(doc, "p", "ekdp-snip-card-meta");
  const preview = el(doc, "pre", "ekdp-snip-export-preview");
  preview.tabIndex = 0;
  preview.setAttribute("aria-label", "脱敏 Markdown 导出预览");
  const canvasWrap = el(doc, "div", "ekdp-snip-canvas-wrap");
  const canvas = doc.createElement("canvas");
  canvas.setAttribute("aria-label", "脱敏对话分享卡预览");
  canvasWrap.appendChild(canvas);
  previewSection.append(modes, cardThemes, audit, coverage, hitSummary, empty, preview, canvasWrap);

  let settings;
  let snapshot;
  let reviewed;
  let canvasReady = false;
  const actions = el(doc, "section", "ekdp-snip-card");
  actions.appendChild(el(doc, "div", "ekdp-snip-card-title", "3. 复制或下载"));
  const review = checkbox(doc, "我已复核上方预览，可以导出", checked => {
    reviewed = checked ? snapshot : null;
    updateActions();
  });
  const outputActions = el(doc, "div", "ekdp-snip-toolbar");
  const copy = button(doc, "复制脱敏 Markdown", async () => {
    const current = checkedSnapshot();
    if (!current || current.card) return;
    if (await copyText(doc, current.markdown)) setNotice("ok", "已复制脱敏 Markdown 到剪贴板。");
    else {
      preview.focus();
      setNotice("warn", "剪贴板写入受限，可选中预览文字手动复制。", 0, { label: "重试复制", run: () => copy.click() });
    }
  }, "ekdp-snip-btn--primary");
  const md = button(doc, "下载 .md", () => {
    const current = checkedSnapshot();
    if (!current || current.card) return;
    const file = filename("kimi-snippet", "md");
    const ok = store.download(doc, new Blob([current.markdown], { type: "text/markdown;charset=utf-8" }), file);
    if (ok) setNotice("ok", `已导出 ${file}`);
    else setNotice("warn", "Markdown 下载受限，可以直接复制预览。", 0, { label: "一键复制", run: () => copy.click() });
  });
  const png = button(doc, "下载分享卡 PNG", () => {
    const current = checkedSnapshot();
    if (!current?.card || !canvasReady) return;
    try {
      canvas.toBlob(blob => {
        if (store.disposed) return;
        if (!isCurrent(current)) {
          setNotice("warn", "分享内容已变化，请复核当前预览后重试。");
          return;
        }
        const file = filename("kimi-share-card", "png");
        if (blob && store.download(doc, blob, file)) setNotice("ok", `已下载 ${file}`);
        else reportPngFailure();
      }, "image/png");
    } catch { reportPngFailure(); }
  }, "ekdp-snip-btn--primary");
  outputActions.append(copy, md, png);
  actions.append(review.root, outputActions);
  body.append(controls, previewSection, actions);

  function filename(prefix, ext) {
    return `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.${ext}`;
  }

  function reportPngFailure() {
    setNotice("warn", "图片生成或下载失败，可重试，或切换到 Markdown 复制文字。", 0, { label: "重试下载", run: () => png.click() });
  }

  function isCurrent(current) {
    return current === snapshot && current === reviewed && state.activeTab === "export"
      && (state.exportSource === "bookmarks" || store.canUseLoadedSession());
  }

  function checkedSnapshot() {
    if (snapshot?.selectedCount && isCurrent(snapshot)) return snapshot;
    setNotice("warn", "请先复核当前脱敏预览再导出。");
    return null;
  }

  function updateActions() {
    const card = Boolean(snapshot?.card);
    const available = Boolean(snapshot?.selectedCount && (!card || canvasReady));
    const enabled = available && snapshot === reviewed;
    actions.hidden = !available;
    review.input.checked = enabled;
    copy.hidden = md.hidden = card;
    png.hidden = !card;
    copy.disabled = md.disabled = png.disabled = !enabled;
  }

  return {
    update() {
      const session = state.exportSource === "session";
      const sessionReady = store.canUseLoadedSession();
      const source = session ? state.currentMessages : state.bookmarks;
      const valid = !session || sessionReady;
      const card = state.exportPreviewMode === "card";
      setPressed(fromSession, session);
      setPressed(fromBookmarks, !session);
      fromSession.textContent = `当前会话 (${state.currentMessages.length})`;
      fromBookmarks.textContent = `已藏书签 (${state.bookmarks.length})`;
      refresh.disabled = state.loadingSession;
      paths.input.checked = state.exportRedactPaths;
      paths.input.disabled = !store.storageReady || store.storageLoadFailed;
      sessionStatus.hidden = !session || sessionReady;
      sessionStatus.textContent = state.loadingSession ? "正在读取当前会话…" : state.sessionError || "请先打开聊天，或点击刷新重新读取。";
      const showSelection = session && sessionReady;
      selection.hidden = !showSelection || source.length === 0;
      const rows = showSelection ? source : [];
      updateSelection(rows);
      selectionCount.textContent = `已选 ${state.exportSelectedIds.size} / ${source.length} 条`;
      const recalcLabels = !settings || settings.source !== source || settings.paths !== state.exportRedactPaths || settings.type !== state.exportSource;
      for (const item of rows) {
        const row = rowControls.get(item);
        row.input.checked = state.exportSelectedIds.has(item.id);
        if (recalcLabels) {
          const text = redactContent(ctx.redact, item.text, state.exportRedactPaths).text.replace(/\s+/g, " ").slice(0, 64);
          row.caption.textContent = `[${item.role === "user" ? "用户" : "助手"}] ${text}`;
        }
      }
      setPressed(mdMode, !card);
      setPressed(pngMode, card);
      cardThemes.hidden = !card;
      dark.disabled = light.disabled = !store.storageReady || store.storageLoadFailed;
      setPressed(dark, state.exportCardScheme === "dark");
      setPressed(light, state.exportCardScheme === "light");
      const selected = valid ? (session ? source.filter(item => state.exportSelectedIds.has(item.id)) : source) : [];
      const nextSettings = {
        source, type: state.exportSource, card, paths: state.exportRedactPaths, theme: card && state.exportCardScheme,
        sid: session ? state.loadedSessionId : "", ids: JSON.stringify(selected.map(item => item.id)),
      };
      if (settings && Object.keys(nextSettings).every(key => nextSettings[key] === settings[key])) return;
      settings = nextSettings;
      reviewed = null;
      const options = {
        title: session ? state.currentSessionTitle || "当前会话摘录" : "KimiCode+ 精选消息书签",
        sessionId: nextSettings.sid, messages: selected, redactPaths: nextSettings.paths,
      };
      snapshot = { card, ...(card ? prepareExport({ ...options, card }, ctx.redact) : buildRedactedMarkdown(options, ctx.redact)) };
      canvasReady = false;
      audit.textContent = privacyStatus(snapshot.stats) + (!state.exportRedactPaths ? "。路径和内网地址遮盖已关闭。" : "");
      hitList.replaceChildren(...snapshot.hits.map(hit => el(doc, "li", "", `${hit.label} · ${hit.secretHits} 处疑似凭据 / ${hit.pathHits} 处路径`)));
      if (!snapshot.hits.length) hitList.appendChild(el(doc, "li", "", "当前内容没有新增的规则命中。已收藏的内容可能在保存时打过码。"));
      const hasContent = snapshot.selectedCount > 0;
      empty.hidden = hasContent;
      empty.textContent = "请勾选会话消息，或切换到已藏书签。";
      preview.hidden = !hasContent || card;
      canvasWrap.hidden = !hasContent || !card;
      if (hasContent && card) {
        canvasReady = renderShareCardToCanvas(canvas, { prepared: snapshot, scheme: state.exportCardScheme }) && typeof canvas.toBlob === "function";
        if (!canvasReady) {
          empty.hidden = false;
          empty.textContent = "当前环境无法导出图片。可切换到 Markdown 复制或下载文字。";
        }
      } else if (hasContent) {
        addHighlightedText(doc, preview, snapshot.markdown);
      }
      updateActions();
    },
  };
}
