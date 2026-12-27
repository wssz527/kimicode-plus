import { describeChanges } from "../model/draft.js";
import { summarizeModelCapabilities } from "../model/models.js";
import { formatCatalogFreshness, refreshPublicCatalog } from "../services/suggestions.js";
import { acquireStyles, observeTheme } from "../styles/styles.js";
import { connectSync, FOCUS_EVENT } from "../state/sync.js";
import { createNode, errorMessage, setTextIfChanged } from "./dom.js";
import { button, createEditorForm } from "./editor-form.js";

export function mountOverview(ctx, container, store) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || globalThis.window;
  const releaseStyles = acquireStyles(container);
  const root = createNode(doc, "section", "ekdp-mc-root");
  root.tabIndex = -1;
  root.setAttribute("aria-label", "模型能力总览与快捷配置");
  const stopTheme = observeTheme(ctx, root);
  const sync = connectSync(win, store);
  const rows = new Map();
  const groups = new Map();
  const dirty = new Set();
  let activeKey = "";
  let disposed = false;
  let refreshing = false;
  let batchSaving = false;
  let applyingSnapshot = false;

  const header = createNode(doc, "div", "ekdp-mc-header");
  const heading = createNode(doc, "div", "ekdp-mc-heading");
  heading.append(createNode(doc, "h2", "ekdp-mc-title", "模型能力总览"),
    createNode(doc, "p", "ekdp-mc-subtitle", "看这个模型能否看图、思考，以及能读多少内容。"));
  const providers = button(doc, "ekdp-p-btn", "前往提供商设置", "", async () => {
    try {
      if (ctx.ui?.openSettings) await ctx.ui.openSettings("providers");
      else await ctx.host?.openSettings?.("providers");
    } catch (error) {
      setTextIfChanged(feedback, errorMessage(error));
    }
  });
  providers.setAttribute("data-ekdp-mc-open-providers", "1");
  let catalogRefreshing = false;
  const catalogRefreshBtn = button(doc, "ekdp-p-btn", "更新模型库", "refresh-catalog", async () => {
    if (disposed || catalogRefreshing) return;
    catalogRefreshing = true;
    catalogRefreshBtn.disabled = true;
    setTextIfChanged(feedback, "正在更新公共模型库（models.dev + OpenRouter）…");
    try {
      const status = await refreshPublicCatalog(ctx.core);
      if (!disposed) {
        setTextIfChanged(feedback, `公共模型库已更新：${formatCatalogFreshness(status)}。`);
      }
    } catch (error) {
      if (!disposed) setTextIfChanged(feedback, `更新模型库失败（已保留旧缓存）：${errorMessage(error)}`);
    } finally {
      catalogRefreshing = false;
      if (!disposed) catalogRefreshBtn.disabled = false;
    }
  });
  const refresh = button(doc, "ekdp-p-btn", "刷新", "refresh", () => void reload(true));
  const headerActions = createNode(doc, "div", "ekdp-mc-header-actions");
  headerActions.append(providers, catalogRefreshBtn, refresh);
  header.append(heading, headerActions);

  const toolbar = createNode(doc, "div", "ekdp-mc-toolbar");
  const search = createNode(doc, "input", "ekdp-mc-search");
  search.type = "search";
  search.placeholder = "搜索模型名称或 ID";
  search.setAttribute("aria-label", "搜索模型");
  const filter = createNode(doc, "select", "ekdp-mc-filter");
  filter.setAttribute("aria-label", "按供应商筛选");
  const saveAll = button(doc, "ekdp-p-btn ekdp-p-btn-primary", "保存全部修改", "save-all", () => void saveDirty());
  const discardAll = button(doc, "ekdp-p-btn", "放弃全部修改", "discard-all", () => {
    for (const view of [...dirty]) view.editor.reset(store.snapshot.byKey.get(view.key));
    setTextIfChanged(feedback, "已放弃未保存的修改。");
  });
  const notice = createNode(doc, "p", "ekdp-mc-subtitle");
  notice.setAttribute("role", "status");
  const feedback = createNode(doc, "p", "ekdp-mc-subtitle");
  feedback.setAttribute("role", "status");
  toolbar.append(search, filter, saveAll, discardAll);
  const pending = createNode(doc, "details", "ekdp-mc-pending");
  const pendingTitle = createNode(doc, "summary", "ekdp-mc-subtitle");
  const pendingList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
  pending.append(pendingTitle, pendingList);
  const list = createNode(doc, "div", "ekdp-mc-groups");
  root.append(header, toolbar, notice, feedback, pending, list);
  container.append(root);

  function updateStatus() {
    const { loaded, error, models } = store.snapshot;
    const message = error ? `读取模型失败。已保留当前页面和草稿，可点击刷新重试。${errorMessage(error)}`
      : !loaded ? "正在读取已保存的模型…"
      : !models.length ? "还没有已保存的模型。请前往提供商设置，添加并保存模型。"
      : ![...groups.values()].some(group => !group.node.hidden) ? "没有符合搜索条件的模型。" : "";
    setTextIfChanged(notice, message);
    notice.hidden = !message;
    notice.dataset.tone = error ? "error" : "";
    refresh.disabled = refreshing;
  }

  function updateActions() {
    saveAll.hidden = discardAll.hidden = !dirty.size;
    saveAll.disabled = batchSaving || [...dirty].some(row => store.isBusy([row.key]));
    discardAll.disabled = saveAll.disabled;
    setTextIfChanged(saveAll, `保存 ${dirty.size} 项修改`);
    pending.hidden = !dirty.size;
    setTextIfChanged(pendingTitle, `查看 ${dirty.size} 个模型的待保存修改`);
  }

  function projectRow(view) {
    const draft = view.editor?.capture();
    if (view.editor?.isDirty) {
      if (!dirty.has(view)) pendingList.append(view.pending);
      dirty.add(view);
      const changes = describeChanges(draft.model, draft.patch.edit);
      if (draft.patch.hasError) changes.push(draft.patch.errors.context || draft.patch.errors.output || draft.patch.errors.offEffort);
      setTextIfChanged(view.pending, `${view.key}：${changes.join("；")}`);
    } else if (dirty.delete(view)) view.pending.remove();
    view.node.classList.toggle("is-dirty", dirty.has(view));
    view.dot.hidden = !dirty.has(view);
    const current = view.model;
    const preview = draft ? {
      ...current, knownCaps: [...draft.draft.caps], thinking: draft.draft.thinking,
      supportEfforts: draft.draft.thinking === "none" ? [] : [...draft.draft.efforts],
      maxContextSize: draft.patch.effectiveContext, maxOutputSize: draft.patch.effectiveOutput,
    } : current;
    const summaryText = summarizeModelCapabilities(preview, current.managed || current.readonly);
    setTextIfChanged(view.summary, current.readonly ? `只读 · ${summaryText}` : summaryText);
    if (current.readonly && current.readonlyReason) view.trigger.title = current.readonlyReason;
    else view.trigger.removeAttribute("title");
    if (!applyingSnapshot) updateActions();
  }

  function groupFor(provider) {
    if (groups.has(provider)) return groups.get(provider);
    const node = createNode(doc, "section", "ekdp-mc-group ekdp-p-card");
    const label = provider ? `${provider}${provider.startsWith("managed:") ? " · 官方托管只读" : ""}` : "未关联供应商";
    const heading = createNode(doc, "h3", "ekdp-mc-group-head ekdp-mc-provider-name", label);
    const body = createNode(doc, "div", "ekdp-mc-list");
    node.append(heading, body);
    list.append(node);
    const group = { node, body };
    groups.set(provider, group);
    return group;
  }

  function createRow(model) {
    const key = model.qualifiedKey;
    const node = createNode(doc, "div", "ekdp-mc-item");
    const title = createNode(doc, "span", "ekdp-mc-item-name", model.name);
    const dot = createNode(doc, "span", "ekdp-mc-dirty-dot");
    dot.setAttribute("aria-label", "有待保存的修改");
    const detail = createNode(doc, "span", "ekdp-mc-item-id", model.modelId);
    const main = createNode(doc, "span", "ekdp-mc-item-main");
    main.append(title, dot, detail);
    const summary = createNode(doc, "span", "ekdp-mc-item-summary");
    const trigger = button(doc, "ekdp-mc-item-row", undefined, "model-toggle", () => toggle(view));
    trigger.setAttribute("aria-expanded", "false");
    trigger.append(main, summary);
    const holder = createNode(doc, "div", "ekdp-mc-editor");
    holder.hidden = true;
    const missing = createNode(doc, "p", "ekdp-mc-d-issue", "核心列表暂时找不到此模型。当前草稿已保留，模型重新出现后可继续保存。");
    missing.hidden = true;
    holder.append(missing);
    node.append(trigger, holder);
    const view = { key, model, node, title, dot, summary, trigger, holder, missing, pending: createNode(doc, "li"), editor: null };
    rows.set(key, view);
    groupFor(model.provider).body.append(node);
    return view;
  }

  function show(view, open) {
    view.holder.hidden = !open;
    view.trigger.setAttribute("aria-expanded", String(open));
    view.node.classList.toggle("is-expanded", open);
    if (!open) view.editor?.invalidateSuggestion();
  }

  function toggle(view) {
    const previous = rows.get(activeKey);
    if (previous) show(previous, false);
    if (previous === view) {
      activeKey = "";
      return;
    }
    activeKey = view.key;
    if (!view.editor) {
      const valid = () => !disposed && rows.get(view.key) === view && store.snapshot.byKey.has(view.key);
      view.editor = createEditorForm({ doc, core: ctx.core, store, model: view.model, keys: [view.key], valid,
        onChange: () => projectRow(view),
        onSave: async (edit, expectedRevision) => {
          const entry = expectedRevision !== undefined
            ? { model: view.key, edit, expectedRevision }
            : { model: view.key, edit };
          const provider = view.editor.capture().model.provider || view.model.provider;
          const receipts = await store.save(provider, [entry]);
          const refreshed = await sync.saved();
          return { model: receipts.get(view.key) ?? (refreshed ? store.snapshot.byKey.get(view.key) : null) };
        },
      });
      view.holder.append(view.editor.node);
    }
    show(view, true);
  }

  function applyFilters() {
    const query = String(search.value ?? "").trim().toLowerCase();
    const provider = filter.value || "";
    const visible = new Set();
    for (const view of rows.values()) {
      const model = view.model;
      view.node.hidden = Boolean((provider && provider !== model.provider) || (query && !`${model.name} ${view.key}`.toLowerCase().includes(query)));
      if (!view.node.hidden) visible.add(model.provider);
    }
    for (const [key, group] of groups) group.node.hidden = !visible.has(key);
    updateStatus();
  }

  search.addEventListener("input", applyFilters);
  filter.addEventListener("change", applyFilters);
  function applySnapshot() {
    const { models, byKey } = store.snapshot;
    applyingSnapshot = true;
    for (const view of rows.values()) {
      const missing = !byKey.has(view.key);
      view.missing.hidden = !missing;
      if (!missing || view.editor?.isDirty || view.editor?.isComposing || activeKey === view.key) continue;
      view.editor?.dispose();
      view.node.remove();
      rows.delete(view.key);
    }
    for (const model of models) {
      const view = rows.get(model.qualifiedKey) ?? createRow(model);
      view.model = model;
      setTextIfChanged(view.title, model.name);
      view.editor?.rebase(model);
      projectRow(view);
    }
    const providers = [...new Set(models.map(model => model.provider).filter(Boolean))].sort();
    const value = filter.value;
    const options = [["", "全部供应商"], ...providers.map(provider => [provider, provider])];
    if (options.length !== filter.children.length || options.some(([id], index) => filter.children[index]?.value !== id)) {
      filter.replaceChildren(...options.map(([id, label]) => {
        const option = createNode(doc, "option", "", label);
        option.value = id;
        return option;
      }));
      filter.value = providers.includes(value) ? value : "";
    }
    applyingSnapshot = false;
    updateActions();
    applyFilters();
  }

  async function saveDirty() {
    const views = [...dirty];
    if (disposed || !views.length) return;
    const candidates = views.map(view => ({ view, saved: view.editor.capture() }));
    const invalid = candidates.find(({ view, saved }) => view.editor.isComposing || saved.patch.hasError || !store.snapshot.byKey.has(view.key));
    if (invalid) {
      const { view, saved } = invalid;
      if (activeKey !== view.key) toggle(view);
      view.editor.report(saved.patch.errors.context || saved.patch.errors.output || saved.patch.errors.offEffort || "请确认模型仍存在并完成当前输入后重试。", "error");
      return;
    }
    const release = store.lock(views.map(view => view.key));
    if (!release) return;
    batchSaving = true;
    updateActions();
    setTextIfChanged(feedback, "正在保存并核对…");
    const byProvider = new Map();
    for (const candidate of candidates) {
      const provider = candidate.saved.model.provider;
      if (!byProvider.has(provider)) byProvider.set(provider, []);
      byProvider.get(provider).push(candidate);
    }
    const succeeded = [];
    const failed = [];
    try {
      for (const [provider, items] of byProvider) {
        if (disposed) break;
        try {
          const entries = items.map(({ view, saved }) => (
            saved.expectedRevision !== undefined
              ? { model: view.key, edit: saved.patch.edit, expectedRevision: saved.expectedRevision }
              : { model: view.key, edit: saved.patch.edit }
          ));
          const receipts = await store.save(provider, entries, true);
          for (const item of items) succeeded.push({ ...item, receipt: receipts.get(item.view.key) });
        } catch (error) {
          failed.push(provider);
          for (const { view } of items) view.editor.report(`保存失败。草稿已保留，可重试。${errorMessage(error)}`, "error");
        }
      }
      if (succeeded.length) {
        const refreshed = await sync.saved();
        if (disposed) return;
        for (const { saved, view, receipt } of succeeded) {
          view.editor.finish(saved, { model: receipt ?? (refreshed ? store.snapshot.byKey.get(view.key) : null) });
        }
      }
      if (!disposed) setTextIfChanged(feedback, failed.length
        ? `已保存 ${succeeded.length} 个模型。${failed.join("、")} 保存失败，草稿已保留，可重试。`
        : `已保存 ${succeeded.length} 个模型。下次对话按所用模型的新设置运行。`);
    } finally {
      batchSaving = false;
      release();
      if (!disposed) updateActions();
    }
  }

  async function reload(force = false) {
    refreshing = true;
    updateStatus();
    await store.refresh({ force });
    if (!disposed) {
      refreshing = false;
      updateStatus();
    }
  }
  const unsubscribe = store.subscribe(change => {
    if (change.type === "snapshot") applySnapshot();
    else {
      for (const key of change.keys) rows.get(key)?.editor?.render();
      updateActions();
    }
  });
  const focus = () => {
    root.scrollIntoView?.({ block: "start" });
    root.focus?.();
  };
  win?.addEventListener?.(FOCUS_EVENT, focus);
  applySnapshot();
  if (!store.snapshot.loaded) void reload();

  return () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    sync.release();
    win?.removeEventListener?.(FOCUS_EVENT, focus);
    for (const view of rows.values()) view.editor?.dispose();
    stopTheme();
    releaseStyles();
    root.remove();
  };
}
