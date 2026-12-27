import { acquireStyles, buildBanner, createNode, disposeAllIn,
  nextPanelId, observeTheme, renderSectionHeader, setButtonDisabled,
  READBACK_MISMATCH_MESSAGE, TIMING } from "./shared.js";
import { errorMessage, isConflictError, normalizePoolResponse } from "../services/agents.js";
import { parseTimeout, timeoutRange, formatTimeout, readTimeoutMs } from "../model/timeout.js";
import { parseIntInRange, validateNumberInput } from "../state/pool.js";
import { notifyChange, subscribeToChanges, createRefresh, conflictBanner } from "../state/sync.js";

const STEPS_MIN = 1;
const STEPS_MAX = 5000;

function readTimeoutValue(raw, snap) {
  const data = raw && typeof raw === "object" ? raw : null;
  if (data) {
    const ms = readTimeoutMs(data);
    if (typeof ms === "number" && Number.isFinite(ms)) return { kind: "ms", value: ms };
    if (Object.prototype.hasOwnProperty.call(data, "timeoutMs")) {
      const value = data.timeoutMs;
      if (value === null || value === undefined || value === "") return { kind: "unset" };
      if (typeof value === "number") return Number.isFinite(value) ? { kind: "raw", value } : { kind: "invalid" };
      return { kind: "invalid" };
    }
  }
  if (snap?.timeoutText) {
    const parsed = parseTimeout(snap.timeoutText);
    if (!parsed.error && typeof parsed.value === "number" && Number.isFinite(parsed.value)) {
      return { kind: "ms", value: parsed.value };
    }
    return { kind: "invalid" };
  }
  return { kind: "unset" };
}

function readStepsValue(raw, snap) {
  const data = raw && typeof raw === "object" ? raw : null;
  if (data && Object.prototype.hasOwnProperty.call(data, "maxStepsPerTurn")) {
    const value = data.maxStepsPerTurn;
    if (value === null || value === undefined || value === "") return { kind: "unset" };
    if (typeof value === "number") return Number.isFinite(value) ? { kind: "num", value } : { kind: "invalid" };
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return { kind: "unset" };
      const num = Number(trimmed);
      return Number.isFinite(num) ? { kind: "num", value: num } : { kind: "invalid" };
    }
    return { kind: "invalid" };
  }
  if (snap?.stepsText) {
    const num = parseIntInRange(snap.stepsText, STEPS_MIN, STEPS_MAX);
    return num !== null ? { kind: "num", value: num } : { kind: "invalid" };
  }
  return { kind: "unset" };
}

function readLimitValues(raw, snap) {
  return {
    timeout: readTimeoutValue(raw, snap),
    steps: readStepsValue(raw, snap),
  };
}

function sameLimitValue(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "unset") return true;
  if (a.kind === "invalid") return false;
  return a.value === b.value;
}

export function mountRuntimeLimitsSection(ctx, hostEl, options = {}) {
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

  const sectionOptions = {
    refreshLabel: "刷新运行上限",
    ...options,
    sectionHeading: options.sectionHeading ?? "子代理运行上限",
    description: options.description ?? "配置子代理超时与单轮步数上限；模型选择请使用官方「子智能体」设置。",
  };

  const state = {
    loading: true,
    loaded: false,
    loadError: null,
    remote: null,
    remoteValues: { timeout: null, steps: null },
    savedRevision: {},
    baseRevision: {},
    baseValue: {},
    refreshing: false,
    timeoutSaved: "",
    timeoutSavedValue: null,
    timeoutText: "",
    timeoutDirty: false,
    stepsSaved: "",
    stepsSavedValue: null,
    stepsText: "",
    stepsDirty: false,
    saving: null,
    banner: null,
    timeoutNotice: null,
    stepsNotice: null,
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
  const hasDraft = () => state.timeoutDirty || state.stepsDirty;
  function updateDraft(key, dirty) {
    if (dirty && !state[`${key}Dirty`]) {
      state.baseRevision[key] = state.savedRevision[key] ?? state.remote?.revision;
      state.baseValue[key] = state[`${key}SavedValue`];
    }
    if (!dirty) {
      delete state.baseRevision[key];
      delete state.baseValue[key];
    }
    state[`${key}Dirty`] = dirty;
    state[`${key}Notice`] = null;
  }

  function applyPoolSnapshot(raw, { preserveTimeoutDraft = false, preserveStepsDraft = false } = {}) {
    const snap = normalizePoolResponse(raw);
    const values = readLimitValues(raw, snap);
    state.remote = snap;
    state.remoteValues = values;
    state.loaded = true;
    state.loadError = null;
    if (!preserveTimeoutDraft) {
      state.timeoutSaved = snap.timeoutText;
      state.timeoutSavedValue = values.timeout;
      state.savedRevision.timeout = snap.revision;
      state.timeoutText = snap.timeoutText;
      delete state.baseRevision.timeout;
      delete state.baseValue.timeout;
      state.timeoutDirty = false;
    }
    if (!preserveStepsDraft) {
      state.stepsSaved = snap.stepsText;
      state.stepsSavedValue = values.steps;
      state.savedRevision.steps = snap.revision;
      state.stepsText = snap.stepsText;
      delete state.baseRevision.steps;
      delete state.baseValue.steps;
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
      const raw = await ctx.core.request("agents.pool.get", undefined, { signal });
      if (disposed || !isCurrent()) return;
      const preserve = !discard;
      const skipRender = silent && hasDraft();
      applyPoolSnapshot(raw, {
        preserveTimeoutDraft: preserve && (state.timeoutDirty || skipRender),
        preserveStepsDraft: preserve && (state.stepsDirty || skipRender),
      });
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

  function handleSaveError(sectionKey, err) {
    if (isConflictError(err)) {
      state.banner = conflictBanner({
        refresh: () => refreshAll({ discard: true }),
        latest: async () => {
          try {
            const raw = await ctx.core.request("agents.pool.get");
            if (disposed) return null;
            const snapshot = normalizePoolResponse(raw);
            return { revision: snapshot.revision, value: snapshot[`${sectionKey}Text`] };
          } catch (cause) {
            if (!disposed) {
              state.banner = { tone: "error", title: "对比失败", message: errorMessage(cause) };
              render();
            }
            return null;
          }
        },
        draft: () => state[`${sectionKey}Text`],
        retry: revision => saveLimit(fieldForKey(sectionKey), revision),
      });
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err),
      };
    }
    state[`${sectionKey}Notice`] = null;
  }

  const LIMIT_FIELDS = [
    {
      key: "timeout", requestKey: "timeoutMs", title: "子代理超时", ariaLabel: "子代理超时",
      timing: TIMING.derive, unit: "秒", effect: "下次派生生效",
      description: `单个子代理最长运行时间。范围 ${timeoutRange}，留空清除限制。`,
    },
    {
      key: "steps", requestKey: "maxStepsPerTurn", title: "单轮最大步数", ariaLabel: "单轮最大步数",
      timing: TIMING.turn, min: STEPS_MIN, max: STEPS_MAX, unit: "步", effect: "下一轮生效",
      description: "单个回合中智能体最多执行的步骤数，用于防止长任务无限发散（范围 1–5000 步）。",
    },
  ];
  const fieldForKey = key => LIMIT_FIELDS.find(item => item.key === key);

  async function saveLimit(field, forceRevision) {
    const { key, requestKey, unit, effect } = field;
    if (disposed || state.saving) return;
    const parsed = key === "timeout" ? parseTimeout(state.timeoutText) : null;
    const value = parsed ? parsed.value : parseIntInRange(state[`${key}Text`], field.min, field.max);
    if (!state[`${key}Dirty`] || parsed?.error || (!parsed && value === null)) return;
    beginSave(key);
    state.banner = null;
    state[`${key}Notice`] = null;
    render();
    try {
      let sentRevision = forceRevision ?? state.baseRevision[key] ?? state.savedRevision[key] ?? state.remote?.revision;
      const editStartValue = state.baseValue[key];
      const canCompareRetry = forceRevision == null && Boolean(editStartValue);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await ctx.core.request("agents.pool.set", {
            revision: sentRevision,
            ...(key === "timeout" && value === null ? { clearTimeout: true } : { [requestKey]: value }),
          });
          if (disposed) return;
          const snapshot = applyPoolSnapshot(response, {
            preserveTimeoutDraft: key !== "timeout" && state.timeoutDirty,
            preserveStepsDraft: key !== "steps" && state.stepsDirty,
          });
          if (snapshot.revision) {
            const otherKey = key === "timeout" ? "steps" : "timeout";
            if (
              state[`${otherKey}Dirty`]
              && state.baseRevision[otherKey] === sentRevision
              && state.baseValue[otherKey]
              && sameLimitValue(state.baseValue[otherKey], state.remoteValues[otherKey])
            ) {
              state.baseRevision[otherKey] = snapshot.revision;
              state.savedRevision[otherKey] = snapshot.revision;
            }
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
          return;
        } catch (err) {
          if (disposed) return;
          if (attempt === 0 && isConflictError(err) && canCompareRetry) {
            let raw;
            try {
              raw = await ctx.core.request("agents.pool.get");
            } catch {
              handleSaveError(key, err);
              return;
            }
            if (disposed) return;
            const latest = applyPoolSnapshot(raw, {
              preserveTimeoutDraft: key === "timeout" || state.timeoutDirty,
              preserveStepsDraft: key === "steps" || state.stepsDirty,
            });
            if (
              latest.revision
              && latest.revision !== sentRevision
              && sameLimitValue(editStartValue, state.remoteValues[key])
            ) {
              sentRevision = latest.revision;
              state.baseRevision[key] = latest.revision;
              state.savedRevision[key] = latest.revision;
              continue;
            }
          }
          handleSaveError(key, err);
          return;
        }
      }
    } catch (err) {
      if (!disposed) handleSaveError(key, err);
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
        state[textKey] = state[savedKey];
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
        state[textKey] = state[savedKey];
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

  function render() {
    if (disposed) return;
    disposeAllIn(contentDisposers);
    root.replaceChildren();

    root.append(renderSectionHeader(doc, kit, sectionOptions, state, refreshAll, contentDisposers));

    if (state.loading && !state.loaded) {
      const loader = kit.createLoadingState({ label: "正在读取子代理运行上限…" });
      contentDisposers.push(() => loader.dispose?.());
      root.append(loader);
      return;
    }

    if (state.loadError && !state.loaded) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "无法读取子代理运行上限",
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

    const numberGrid = createNode(doc, "div", "ekdp-ac-number-grid");
    numberGrid.append(renderLimit(LIMIT_FIELDS[0]), renderLimit(LIMIT_FIELDS[1]));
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

export const mountSubagentSection = mountRuntimeLimitsSection;
