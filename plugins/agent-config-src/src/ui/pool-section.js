import { acquireStyles, buildBanner, createNode, createSvgIcon, disposeAllIn,
  nextPanelId, nextRowId, observeTheme, renderSectionHeader, setButtonDisabled,
  READBACK_MISMATCH_MESSAGE, TIMING } from "./shared.js";
import { errorMessage, isConflictError, normalizePoolResponse, readModels } from "../services/agents.js";
import { normalizeModelOptions, resolveEffectiveDefaultModel } from "../model/models.js";
import { parseTimeout, timeoutRange, formatTimeout } from "../model/timeout.js";
import { parseIntInRange, validateNumberInput, validatePoolEntries, reorderList } from "../state/pool.js";
import { notifyChange, subscribeToChanges, createRefresh, conflictBanner } from "../state/sync.js";

const STEPS_MIN = 1;
const STEPS_MAX = 5000;

export function mountSubagentSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(hostEl);
  const mountDisposers = [];
  let disposed = false;

  const root = createNode(doc, options.settings ? "section" : "div", "ekdp-ac-root ekdp-p-root");
  root.dataset.ekdpAcSection = options.settings ? "settings-subagent" : "agent-subagent";
  const stopTheme = observeTheme(ctx, root);
  mountDisposers.push(stopTheme);

  const state = {
    loading: true,
    loaded: false,
    loadError: null,
    remote: null,
    baseRevision: {},
    refreshing: false,
    entries: [],
    serverEntryCount: 0,
    defaultModel: "",
    poolDirty: false,
    timeoutSaved: "",
    timeoutText: "",
    timeoutDirty: false,
    stepsSaved: "",
    stepsText: "",
    stepsDirty: false,
    modelOptions: [],
    modelKeys: new Set(),
    selectOptions: [{ value: "", label: "选择模型" }],
    modelOptionsError: null,
    saving: null,
    banner: null,
    poolNotice: null,
    timeoutNotice: null,
    stepsNotice: null,
    draggingId: null,
    dropTarget: null,
    pendingFocusEntryId: null,
  };

  let contentDisposers = [];
  const reads = createRefresh();
  const busyChanged = () => options.onBusyChange?.(Boolean(state.saving || state.refreshing));
  const beginSave = key => {
    reads.invalidate();
    state.refreshing = false;
    state.saving = key;
    busyChanged();
  };
  const hasDraft = () => state.poolDirty || state.timeoutDirty || state.stepsDirty;
  function updateDraft(key, dirty) {
    if (dirty && !state[`${key}Dirty`]) state.baseRevision[key] = state.remote?.revision;
    if (!dirty) delete state.baseRevision[key];
    state[`${key}Dirty`] = dirty;
    state[`${key}Notice`] = null;
  }


  const openProviders = () => {
    if (typeof ctx.ui?.openSettings !== "function") return;
    void ctx.ui.openSettings("providers").catch((err) => {
      if (disposed) return;
      state.modelOptionsError = errorMessage(err);
      render();
    });
  };

  async function fetchModels(signal) {
    try {
      return { items: normalizeModelOptions(await readModels(ctx, { signal })), error: null };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  }

  function refreshPoolDirty() {
    const entries = list => list.map(({ key, desc }) => [key.trim(), desc.trim()]);
    const current = state.remote ?? { entries: [], defaultModel: "" };
    const base = state.poolBase ?? current;
    const dirty = JSON.stringify(entries(state.entries)) !== JSON.stringify(entries(base.entries)) ||
      resolveEffectiveDefaultModel(state.entries, state.defaultModel) !== resolveEffectiveDefaultModel(base.entries, base.defaultModel);
    if (!state.poolDirty && dirty) state.poolBase = current;
    if (!dirty) state.poolBase = null;
    updateDraft("pool", dirty);
  }

  function restorePoolDraft() {
    if (!state.remote) return;
    state.entries = state.remote.entries.map((entry) => ({ ...entry }));
    state.defaultModel = state.remote.defaultModel;
    state.poolBase = null;
    delete state.baseRevision.pool;
    state.poolDirty = false;
  }

  function applyPoolSnapshot(raw, { preservePoolDraft = false, preserveTimeoutDraft = false, preserveStepsDraft = false } = {}) {
    const snap = normalizePoolResponse(raw);
    state.remote = snap;
    state.loaded = true;
    state.loadError = null;
    state.serverEntryCount = snap.entries.length;
    if (!preservePoolDraft) {
      restorePoolDraft();
    }
    if (!preserveTimeoutDraft) {
      state.timeoutSaved = snap.timeoutText;
      state.timeoutText = snap.timeoutText;
      delete state.baseRevision.timeout;
      state.timeoutDirty = false;
    }
    if (!preserveStepsDraft) {
      state.stepsSaved = snap.stepsText;
      state.stepsText = snap.stepsText;
      delete state.baseRevision.steps;
      state.stepsDirty = false;
    }
    return snap;
  }

  async function refreshAll({ silent = false, discard = false } = {}) {
    if (disposed || state.saving) return;
    const { signal, isCurrent } = reads.start();
    state.refreshing = true;
    busyChanged();
    if (!silent && state.loaded && !hasDraft()) render();
    try {
      const [raw, models] = await Promise.all([
        ctx.core.request("agents.pool.get", undefined, { signal }),
        fetchModels(signal),
      ]);
      if (disposed || !isCurrent()) return;
      const preserve = !discard;
      applyPoolSnapshot(raw, {
        preservePoolDraft: preserve && state.poolDirty,
        preserveTimeoutDraft: preserve && state.timeoutDirty,
        preserveStepsDraft: preserve && state.stepsDirty,
      });
      const options = models.items ?? state.modelOptions;
      state.modelOptions = options;
      state.modelKeys = new Set(options.map(model => model.key));
      state.selectOptions = [{ value: "", label: "选择模型" }, ...options.map(model => ({ value: model.key, label: model.label }))];
      state.modelOptionsError = models.error;
      if (discard) state.banner = null;
    } catch (err) {
      if (disposed || !isCurrent()) return;
      state.loadError = errorMessage(err);
    } finally {
      if (!disposed && isCurrent()) {
        state.loading = false;
        state.refreshing = false;
        busyChanged();
        if (!silent || !hasDraft()) render();
      }
    }
  }

  function handleSaveError(sectionKey, err, retry = savePool) {
    if (isConflictError(err)) {
      state.banner = conflictBanner({
        refresh: () => refreshAll({ discard: true }),
        latest: async () => {
          try {
            const raw = await ctx.core.request("agents.pool.get");
            if (disposed) return null;
            const snapshot = normalizePoolResponse(raw);
            return { revision: snapshot.revision, value: sectionKey === "pool" ? { entries: snapshot.entries.map(({ key, desc }) => ({ key, desc })), defaultModel: snapshot.defaultModel } : snapshot[`${sectionKey}Text`] };
          } catch (cause) {
            if (!disposed) {
              state.banner = { tone: "error", title: "对比失败", message: errorMessage(cause) };
              render();
            }
            return null;
          }
        },
        draft: () => sectionKey === "pool" ? { entries: state.entries.map(({ key, desc }) => ({ key, desc })), defaultModel: state.defaultModel } : state[`${sectionKey}Text`],
        retry,
      });
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err),
      };
    }
    if (sectionKey === "pool") state.poolNotice = null;
    if (sectionKey === "timeout") state.timeoutNotice = null;
    if (sectionKey === "steps") state.stepsNotice = null;
  }

  async function savePool(forceRevision) {
    if (disposed || state.saving || !state.poolDirty) return;
    const issue = validatePoolEntries(state.entries);
    if (issue) return;
    beginSave("pool");
    state.banner = null;
    state.poolNotice = null;
    render();
    try {
      const cleaned = state.entries.map((entry) => ({
        key: entry.key.trim(),
        desc: entry.desc.trim(),
      }));
      const isClearing = cleaned.length === 0;
      const defaultModel = isClearing ? "" : resolveEffectiveDefaultModel(cleaned, state.defaultModel);
      const sentRevision = forceRevision ?? state.baseRevision.pool ?? state.remote?.revision;
      const payload = isClearing
        ? { revision: sentRevision, clearPool: true, entries: [] }
        : { revision: sentRevision, clearPool: false, entries: cleaned, defaultModel };
      const res = await ctx.core.request("agents.pool.set", payload);
      if (disposed) return;
      const snap = applyPoolSnapshot(res, {
        preservePoolDraft: false,
        preserveTimeoutDraft: state.timeoutDirty,
        preserveStepsDraft: state.stepsDirty,
      });
      if (snap.revision) {
        if (state.timeoutDirty && state.baseRevision.timeout === sentRevision) state.baseRevision.timeout = snap.revision;
        if (state.stepsDirty && state.baseRevision.steps === sentRevision) state.baseRevision.steps = snap.revision;
      }
      notifyChange("pool", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.poolNotice = {
          tone: "success",
          text: isClearing
            ? "模型池已清空并读回核对，下次派生后子代理将跟随调用方模型。"
            : `已按当前顺位保存 ${cleaned.length} 个模型（默认：${defaultModel}），下次派生生效。`,
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("pool", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }

  async function saveLimit(field, forceRevision) {
    const { key, requestKey, min, max, unit, effect } = field;
    if (disposed || state.saving) return;
    const parsed = key === "timeout" ? parseTimeout(state.timeoutText) : null;
    const value = parsed ? parsed.value : parseIntInRange(state[`${key}Text`], min, max);
    if (!state[`${key}Dirty`] || parsed?.error || (!parsed && value === null)) return;
    beginSave(key);
    state.banner = null;
    state[`${key}Notice`] = null;
    render();
    try {
      const sentRevision = forceRevision ?? state.baseRevision[key] ?? state.remote?.revision;
      const response = await ctx.core.request("agents.pool.set", { revision: sentRevision, ...(key === "timeout" && value === null ? { clearTimeout: true } : { [requestKey]: value }) });
      if (disposed) return;
      const snapshot = applyPoolSnapshot(response, {
        preservePoolDraft: state.poolDirty,
        preserveTimeoutDraft: key !== "timeout" && state.timeoutDirty,
        preserveStepsDraft: key !== "steps" && state.stepsDirty,
      });
      if (snapshot.revision) {
        if (state.poolDirty && state.baseRevision.pool === sentRevision) state.baseRevision.pool = snapshot.revision;
        if (key !== "timeout" && state.timeoutDirty && state.baseRevision.timeout === sentRevision) state.baseRevision.timeout = snapshot.revision;
        if (key !== "steps" && state.stepsDirty && state.baseRevision.steps === sentRevision) state.baseRevision.steps = snapshot.revision;
      }
      notifyChange("pool", panelId);
      if (!snapshot.readbackMatched) {
        state.banner = {
          tone: "warning", title: "读回校验不一致", message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取", onAction: () => void refreshAll(),
        };
      } else {
        state[`${key}Notice`] = { tone: "success", text: `已保存为 ${key === "timeout" ? formatTimeout(value) : `${value} ${unit}`}并读回核对，${effect}。` };
      }
    } catch (err) {
      if (!disposed) handleSaveError(key, err, revision => saveLimit(field, revision));
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }

  function renderLimit(field) {
    const { key, title, description, ariaLabel, timing, min, max, unit } = field;
    const savedKey = `${key}Saved`;
    const textKey = `${key}Text`;
    const dirtyKey = `${key}Dirty`;
    const noticeKey = `${key}Notice`;
    const body = doc.createElement("div");
    const head = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const group = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const heading = createNode(doc, "h4", "ekdp-ac-card-title", title);
    const badge = kit.createBadge({ label: timing.label, tone: timing.tone });
    badge.title = timing.note;
    group.append(heading, badge);
    head.append(group);
    const purpose = createNode(doc, "p", "ekdp-ac-purpose", description);
    const issueEl = createNode(doc, "p", "ekdp-ac-issue");
    const currentIssue = () => key === "timeout" ? parseTimeout(state[textKey]).error : validateNumberInput(state[savedKey], state[textKey], min, max, unit);
    const canSave = () => !state.saving && state[dirtyKey] && !currentIssue();
    const save = kit.createButton({
      label: state.saving === key ? "保存中…" : "保存", variant: "primary", size: "sm",
      loading: state.saving === key, disabled: !canSave(), onClick: () => void saveLimit(field),
    });
    const input = kit.createInput({
      type: key === "timeout" ? "text" : "number", min, max, step: 1, value: state[textKey], placeholder: key === "timeout" ? "例如 1.5s" : `${min}–${max}`,
      disabled: Boolean(state.saving), ariaLabel,
      onInput(next) {
        state[textKey] = next;
        const timeout = parseTimeout(next);
        updateDraft(key, key === "timeout"
          ? Boolean(timeout.error) || timeout.value !== parseTimeout(state[savedKey]).value
          : next.trim() !== state[savedKey]);
        updateStatus();
        updateIssue();
        setButtonDisabled(discard, !state[dirtyKey] || Boolean(state.saving));
      },
    });
    function updateIssue() {
      const issue = currentIssue();
      issueEl.hidden = !issue;
      issueEl.textContent = issue || "";
      input.classList.toggle("ekdp-ac-invalid-input", Boolean(issue));
      if (issue) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      setButtonDisabled(save, !canSave());
    }
    const onKeyDown = (event) => {
      if (event.key === "Enter" && canSave()) {
        event.preventDefault();
        void saveLimit(field);
      } else if (event.key === "Escape") {
        state[textKey] = state[savedKey] = state.remote?.[textKey] ?? "";
        updateDraft(key, false);
        render();
      }
    };
    input.classList.add("ekdp-ac-number-input");
    input.addEventListener("keydown", onKeyDown);
    updateIssue();
    const wrap = createNode(doc, "span", "ekdp-ac-number-input-wrap");
    const unitLabel = createNode(doc, "span", "ekdp-ac-unit", unit);
    wrap.append(input, unitLabel);
    const row = createNode(doc, "div", "ekdp-ac-number-row ekdp-p-row ekdp-p-wrap");
    row.append(wrap, save);
    body.append(head, purpose, row, issueEl);
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    function updateStatus() {
      const notice = state[noticeKey];
      status.textContent = notice?.text ?? (state[dirtyKey] ? "未保存" : "");
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
    }
    updateStatus();
    const discard = kit.createButton({
      label: "放弃修改", variant: "ghost", size: "sm", disabled: !state[dirtyKey] || Boolean(state.saving),
      onClick: () => {
        state[textKey] = state[savedKey] = state.remote?.[textKey] ?? "";
        updateDraft(key, false);
        render();
      },
    });
    row.append(discard);
    body.append(status);
    contentDisposers.push(() => discard.dispose?.());
    const card = kit.createCard({ body });
    card.classList.add("ekdp-ac-card");
    contentDisposers.push(() => input.removeEventListener("keydown", onKeyDown));
    for (const control of [badge, input, save, card]) contentDisposers.push(() => control.dispose?.());
    return card;
  }

  function movePoolEntry(id, delta) {
    const index = state.entries.findIndex((item) => item.id === id);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= state.entries.length) return;
    const next = state.entries.slice();
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    state.entries = next;
    refreshPoolDirty();
    state.poolNotice = null;
    state.pendingFocusEntryId = id;
    render();
  }

  function render() {
    if (disposed) return;
    disposeAllIn(contentDisposers);
    root.replaceChildren();

    root.append(renderSectionHeader(doc, kit, options, state, refreshAll, contentDisposers));

    if (state.loading && !state.loaded) {
      const loader = kit.createLoadingState({ label: "正在读取子代理配置…" });
      contentDisposers.push(() => loader.dispose?.());
      root.append(loader);
      return;
    }

    if (state.loadError && !state.loaded) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "无法读取子代理配置",
          message: state.loadError,
          actionLabel: "重试读取",
          onAction: () => void refreshAll(),
        }),
      );
      return;
    }

    if (state.loadError) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "刷新失败",
          message: state.loadError,
          actionLabel: "重试",
          onAction: () => void refreshAll(),
        }),
      );
    }

    if (state.banner) {
      root.append(buildBanner(doc, kit, contentDisposers, state.banner));
    }

    // --- 1. Subagent Model Pool Card ---
    const poolIssue = validatePoolEntries(state.entries);
    const effectiveDefault = resolveEffectiveDefaultModel(state.entries, state.defaultModel);

    const poolBody = doc.createElement("div");
    const poolHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const poolTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const poolTitle = createNode(doc, "h4", "ekdp-ac-card-title", "子代理模型池");
    const poolTimingBadge = kit.createBadge({ label: TIMING.derive.label, tone: TIMING.derive.tone });
    poolTimingBadge.title = TIMING.derive.note;
    contentDisposers.push(() => poolTimingBadge.dispose?.());
    poolTitleGroup.append(poolTitle, poolTimingBadge);
    const poolDirtyBadge = kit.createBadge({ label: "未保存", tone: "warning" });
    poolDirtyBadge.style.display = state.poolDirty ? "" : "none";
    contentDisposers.push(() => poolDirtyBadge.dispose?.());
    poolTitleGroup.append(poolDirtyBadge);
    poolHead.append(poolTitleGroup);
    poolBody.append(poolHead);

    const poolPurpose = createNode(doc, "p", "ekdp-ac-purpose", "子代理按优先级顺位从模型池中选择模型；可设置默认模型、编辑用途说明，支持拖拽或上下箭头排序。清空后保存将改为跟随调用方模型。");
    poolBody.append(poolPurpose);

    const poolToolbar = createNode(doc, "div", "ekdp-ac-toolbar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const poolLabel = createNode(doc, "span", "ekdp-ac-toolbar-label", state.entries.length > 0
      ? `池内模型（按优先级从高到低，共 ${state.entries.length} 项）`
      : "池内模型（按优先级从高到低）");
    const poolToolbarActions = createNode(doc, "div", "ekdp-ac-toolbar-actions ekdp-p-wrap");

    const addModelBtn = kit.createButton({
      label: "添加模型",
      variant: "secondary",
      size: "sm",
      disabled: Boolean(state.saving),
      onClick: () => {
        const id = nextRowId("pool");
        state.entries = [...state.entries, { id, key: "", desc: "" }];
        refreshPoolDirty();
        state.poolNotice = null;
        render();
      },
    });
    const clearPoolBtn = kit.createButton({
      label: "清空",
      variant: "ghost",
      size: "sm",
      disabled: Boolean(state.saving) || state.entries.length === 0,
      onClick: () => {
        state.entries = [];
        state.defaultModel = "";
        refreshPoolDirty();
        state.poolNotice = null;
        render();
      },
    });
    contentDisposers.push(() => addModelBtn.dispose?.(), () => clearPoolBtn.dispose?.());
    poolToolbarActions.append(addModelBtn, clearPoolBtn);
    poolToolbar.append(poolLabel, poolToolbarActions);
    poolBody.append(poolToolbar);

    const poolIssueEl = createNode(doc, "p", "ekdp-ac-issue");
    poolIssueEl.hidden = !poolIssue;
    poolIssueEl.textContent = poolIssue || "";

    const poolSaveBtn = kit.createButton({
      label: state.saving === "pool" ? "保存中…" : "保存模型池",
      variant: "primary",
      size: "sm",
      loading: state.saving === "pool",
      disabled: Boolean(state.saving) || !state.poolDirty || Boolean(poolIssue),
      onClick: () => void savePool(),
    });
    contentDisposers.push(() => poolSaveBtn.dispose?.());

    const syncPoolLiveState = () => {
      const nextIssue = validatePoolEntries(state.entries);
      poolIssueEl.hidden = !nextIssue;
      poolIssueEl.textContent = nextIssue || "";
      poolDirtyBadge.style.display = state.poolDirty ? "" : "none";
      setButtonDisabled(poolSaveBtn, Boolean(state.saving) || !state.poolDirty || Boolean(nextIssue));
      updateFooter();
    };

    if (state.entries.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      if (state.modelOptions.length === 0) {
        const providerAction = typeof ctx.ui?.openSettings === "function"
          ? { label: "打开模型供应商设置", variant: "secondary", size: "sm", onClick: openProviders }
          : undefined;
        const emptyEl = kit.createEmptyState({
          title: "尚未读取到可选模型",
          description: state.modelOptionsError
            ? `读取模型列表失败：${state.modelOptionsError}`
            : "请先在官方「模型供应商」中配置可用模型，再添加到子代理模型池。",
          action: providerAction,
        });
        contentDisposers.push(() => emptyEl.dispose?.());
        emptyWrap.append(emptyEl);
      } else {
        const desc = state.serverEntryCount > 0 && state.poolDirty
          ? "已清空当前列表，点击下方「保存模型池」后生效，子代理将改为跟随调用方的模型。"
          : "例如为日常实现和代码审查各选一个模型。未配置时，子代理跟随调用方的模型。";
        const emptyEl = kit.createEmptyState({
          title: "模型池为空",
          description: desc,
        });
        contentDisposers.push(() => emptyEl.dispose?.());
        emptyWrap.append(emptyEl);
      }
      poolBody.append(emptyWrap);
    } else {
      const poolList = createNode(doc, "div", "ekdp-ac-pool-list ekdp-p-col");
      poolList.setAttribute("role", "list");
      poolList.setAttribute("aria-label", "子代理模型优先级列表");

      const clearDropClasses = () => {
        for (const node of poolList.querySelectorAll(".ekdp-ac-pool-card")) {
          node.classList.remove("is-dragging", "is-drop-before", "is-drop-after");
        }
      };

      state.entries.forEach((entry, index) => {
        const trimmedKey = entry.key.trim();
        const isDefault = Boolean(trimmedKey) && trimmedKey === effectiveDefault;
        const card = doc.createElement("div");
        card.className = `ekdp-ac-pool-card${isDefault ? " is-default" : ""}`;
        card.setAttribute("role", "listitem");
        card.setAttribute("tabindex", "0");
        card.dataset.entryId = entry.id;

        const onDragStart = (event) => {
          if (state.saving) {
            event.preventDefault();
            return;
          }
          state.draggingId = entry.id;
          card.classList.add("is-dragging");
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", entry.id);
          }
        };
        const onDragOver = (event) => {
          if (!state.draggingId || state.draggingId === entry.id) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          const rect = card.getBoundingClientRect();
          const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
          state.dropTarget = { id: entry.id, position };
          card.classList.toggle("is-drop-before", position === "before");
          card.classList.toggle("is-drop-after", position === "after");
        };
        const onDragLeave = (event) => {
          if (!card.contains(event.relatedTarget)) {
            card.classList.remove("is-drop-before", "is-drop-after");
            if (state.dropTarget?.id === entry.id) state.dropTarget = null;
          }
        };
        const onDrop = (event) => {
          if (!state.draggingId) return;
          event.preventDefault();
          const sourceId = state.draggingId;
          const position = state.dropTarget?.id === entry.id ? state.dropTarget.position : "before";
          state.draggingId = null;
          state.dropTarget = null;
          clearDropClasses();
          if (sourceId && sourceId !== entry.id) {
            state.entries = reorderList(state.entries, sourceId, entry.id, position);
            refreshPoolDirty();
            state.poolNotice = null;
            render();
          }
        };
        const onDragEnd = () => {
          state.draggingId = null;
          state.dropTarget = null;
          clearDropClasses();
        };
        const onKeyDown = (event) => {
          if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            event.preventDefault();
            movePoolEntry(entry.id, event.key === "ArrowUp" ? -1 : 1);
          }
        };

        card.addEventListener("dragover", onDragOver);
        card.addEventListener("dragleave", onDragLeave);
        card.addEventListener("drop", onDrop);
        card.addEventListener("keydown", onKeyDown);
        contentDisposers.push(() => {
          card.removeEventListener("dragover", onDragOver);
          card.removeEventListener("dragleave", onDragLeave);
          card.removeEventListener("drop", onDrop);
          card.removeEventListener("keydown", onKeyDown);
        });

        const handle = createNode(doc, "div", "ekdp-ac-pool-handle");
        const grip = createNode(doc, "span", "ekdp-ac-grip");
        grip.draggable = !state.saving;
        grip.addEventListener("dragstart", onDragStart);
        grip.addEventListener("dragend", onDragEnd);
        grip.title = "拖动调整优先级顺位（也支持 Alt+↑ / ↓）";
        grip.setAttribute("aria-hidden", "true");
        grip.append(createSvgIcon(doc, "grip"));
        const rank = createNode(doc, "span", "ekdp-ac-rank");
        rank.title = `优先级第 ${index + 1} 位`;
        rank.textContent = String(index + 1);
        handle.append(grip, rank);

        const fields = createNode(doc, "div", "ekdp-ac-pool-fields");

        const modelWrap = createNode(doc, "div", "ekdp-ac-pool-model");
        const selectOptions = trimmedKey && !state.modelKeys.has(trimmedKey)
          ? [state.selectOptions[0], { value: trimmedKey, label: `${trimmedKey}（模型缺失）` }, ...state.selectOptions.slice(1)]
          : state.selectOptions;
        const modelSelect = kit.createSelect({
          value: entry.key,
          options: selectOptions,
          disabled: Boolean(state.saving),
          ariaLabel: `第 ${index + 1} 位子代理模型`,
          onChange: (nextKey) => {
            const wasDefault = entry.key.trim() && entry.key.trim() === effectiveDefault;
            entry.key = nextKey;
            if (wasDefault) {
              state.defaultModel = nextKey.trim();
            }
            refreshPoolDirty();
            state.poolNotice = null;
            render();
          },
        });
        contentDisposers.push(() => modelSelect.dispose?.());
        modelWrap.append(modelSelect);

        const descWrap = createNode(doc, "div", "ekdp-ac-pool-desc");
        const descInput = kit.createInput({
          value: entry.desc,
          placeholder: "用途说明（例如 日常实现 / 深度审查）",
          disabled: Boolean(state.saving),
          ariaLabel: `${entry.key || "模型"} 的用途说明`,
          onInput: (nextVal) => {
            entry.desc = nextVal;
            refreshPoolDirty();
            state.poolNotice = null;
            syncPoolLiveState();
          },
        });
        contentDisposers.push(() => descInput.dispose?.());
        descWrap.append(descInput);

        fields.append(modelWrap, descWrap);

        const actions = createNode(doc, "div", "ekdp-ac-pool-actions");

        if (isDefault) {
          const defBadge = kit.createBadge({ label: "默认", tone: "info" });
          defBadge.title = "当前默认子代理模型";
          contentDisposers.push(() => defBadge.dispose?.());
          actions.append(defBadge);
        } else {
          const setDefBtn = kit.createButton({
            label: "设为默认",
            variant: "ghost",
            size: "sm",
            disabled: Boolean(state.saving) || !trimmedKey,
            ariaLabel: `将 ${trimmedKey || "当前模型"} 设为默认`,
            onClick: () => {
              state.defaultModel = trimmedKey;
              refreshPoolDirty();
              state.poolNotice = null;
              render();
            },
          });
          setDefBtn.classList.add("ekdp-ac-default-btn");
          contentDisposers.push(() => setDefBtn.dispose?.());
          actions.append(setDefBtn);
        }

        const upBtn = doc.createElement("button");
        upBtn.type = "button";
        upBtn.className = "ekdp-ac-icon-btn";
        upBtn.disabled = Boolean(state.saving) || index === 0;
        upBtn.setAttribute("aria-label", "上移优先级");
        upBtn.title = "上移优先级 (Alt+↑)";
        upBtn.append(createSvgIcon(doc, "up"));
        const onUp = () => movePoolEntry(entry.id, -1);
        upBtn.addEventListener("click", onUp);

        const downBtn = doc.createElement("button");
        downBtn.type = "button";
        downBtn.className = "ekdp-ac-icon-btn";
        downBtn.disabled = Boolean(state.saving) || index === state.entries.length - 1;
        downBtn.setAttribute("aria-label", "下移优先级");
        downBtn.title = "下移优先级 (Alt+↓)";
        downBtn.append(createSvgIcon(doc, "down"));
        const onDown = () => movePoolEntry(entry.id, 1);
        downBtn.addEventListener("click", onDown);

        const delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ekdp-ac-icon-btn is-danger";
        delBtn.disabled = Boolean(state.saving);
        delBtn.setAttribute("aria-label", "移除这个模型");
        delBtn.title = "移除这个模型";
        delBtn.append(createSvgIcon(doc, "trash"));
        const onDel = () => {
          state.entries = state.entries.filter((item) => item.id !== entry.id);
          if (state.defaultModel === entry.key.trim()) {
            state.defaultModel = resolveEffectiveDefaultModel(state.entries, "");
          }
          refreshPoolDirty();
          state.poolNotice = null;
          render();
        };
        delBtn.addEventListener("click", onDel);

        contentDisposers.push(() => {
          upBtn.removeEventListener("click", onUp);
          downBtn.removeEventListener("click", onDown);
          delBtn.removeEventListener("click", onDel);
        });

        actions.append(upBtn, downBtn, delBtn);
        card.append(handle, fields, actions);
        poolList.append(card);
      });

      poolBody.append(poolList);

      if (state.pendingFocusEntryId) {
        const focusId = state.pendingFocusEntryId;
        state.pendingFocusEntryId = null;
        const targetCard = poolList.querySelector(`.ekdp-ac-pool-card[data-entry-id="${focusId}"]`);
        if (targetCard) {
          queueMicrotask(() => {
            if (!disposed && targetCard.isConnected) targetCard.focus();
          });
        }
      }
    }

    poolBody.append(poolIssueEl);

    if (state.entries.length > 0) {
      const poolHint = createNode(doc, "p", "ekdp-ac-hint");
      poolHint.append("支持拖动行手柄、点击上下箭头或按 Alt+↑ / ↓ 调整顺位。单个模型的能力与上下文上限请在 ");
      if (typeof ctx.ui?.openSettings === "function") {
        const link = doc.createElement("button");
        link.type = "button";
        link.className = "ekdp-ac-inline-link";
        link.textContent = "模型供应商";
        link.addEventListener("click", openProviders);
        contentDisposers.push(() => link.removeEventListener("click", openProviders));
        poolHint.append(link);
      } else {
        poolHint.append("模型供应商");
      }
      poolHint.append(" 中配置。");
      poolBody.append(poolHint);
    }

    const poolFootLeft = createNode(doc, "div", "ekdp-ac-foot-left ekdp-p-wrap");
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    poolFootLeft.append(status);
    const poolFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    const resetPoolBtn = kit.createButton({
      label: "放弃修改", variant: "ghost", size: "sm",
      onClick: () => {
        restorePoolDraft();
        state.banner = null;
        state.poolNotice = null;
        render();
      },
    });
    contentDisposers.push(() => resetPoolBtn.dispose?.());
    poolFootRight.append(resetPoolBtn);
    function updateFooter() {
      const notice = state.poolNotice;
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
      status.textContent = notice?.text ?? (state.poolDirty ? "未保存" : "");
      setButtonDisabled(resetPoolBtn, Boolean(state.saving) || !state.poolDirty);
    }
    updateFooter();
    poolFootRight.append(poolSaveBtn);

    const poolFoot = createNode(doc, "div", "ekdp-ac-foot-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    poolFoot.append(poolFootLeft, poolFootRight);

    const poolCard = kit.createCard({ body: poolBody, footer: poolFoot });
    poolCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => poolCard.dispose?.());
    root.append(poolCard);

    const numberGrid = createNode(doc, "div", "ekdp-ac-number-grid");
    numberGrid.append(
      renderLimit({
        key: "timeout", requestKey: "timeoutMs", title: "子代理超时", ariaLabel: "子代理超时",
        timing: TIMING.derive, unit: "秒", effect: "下次派生生效",
        description: `单个子代理最长运行时间。范围 ${timeoutRange}，留空清除限制。`,
      }),
      renderLimit({
        key: "steps", requestKey: "maxStepsPerTurn", title: "单轮最大步数", ariaLabel: "单轮最大步数",
        timing: TIMING.turn, min: STEPS_MIN, max: STEPS_MAX, unit: "步", effect: "下一轮生效",
        description: "单个回合中智能体最多执行的步骤数，用于防止长任务无限发散（范围 1–5000 步）。",
      }),
    );
    root.append(numberGrid);
  }

  mountDisposers.push(subscribeToChanges("pool", panelId, () => void refreshAll({ silent: true })));

  hostEl.append(root);
  render();
  void refreshAll();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    reads.invalidate();
    disposeAllIn(contentDisposers);
    disposeAllIn(mountDisposers);
    root.remove();
    releaseStyles();
  };

  return { dispose: cleanup, refresh: refreshAll };
}
