import { acquireStyles, buildBanner, createNode, createSvgIcon, disposeAllIn,
  nextPanelId, nextRowId, observeTheme, renderSectionHeader, setButtonDisabled,
  DECISIONS, READBACK_MISMATCH_MESSAGE, SCOPES, TIMING } from "./shared.js";
import { cloneRuleRow, errorMessage, isConflictError, normalizeRulesResponse } from "../services/agents.js";
import { validateRulePattern, simulateRules } from "../model/rules.js";
import { serializeRuleRow } from "../state/rules.js";
import { notifyChange, subscribeToChanges, createRefresh, conflictBanner } from "../state/sync.js";

export function mountPermissionsSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(hostEl);
  const mountDisposers = [];
  let disposed = false;

  const root = createNode(doc, options.settings ? "section" : "div", "ekdp-ac-root ekdp-p-root");
  root.dataset.ekdpAcSection = options.settings ? "settings-permissions" : "agent-permissions";
  const stopTheme = observeTheme(ctx, root);
  mountDisposers.push(stopTheme);

  const state = {
    loading: true,
    loaded: false,
    loadError: null,
    remote: null,
    baseRevision: {},
    refreshing: false,
    rules: [],
    rulesDirty: false,
    dangerousCommandGuard: false,
    saving: null,
    banner: null,
    guardNotice: null,
    rulesNotice: null,
    simulation: "",
    focusRule: null,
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
  const hasDraft = () => state.rulesDirty;
  function updateDraft(key, dirty) {
    if (dirty && !state[`${key}Dirty`]) state.baseRevision[key] = state.remote?.revision;
    if (!dirty) delete state.baseRevision[key];
    state[`${key}Dirty`] = dirty;
    state[`${key}Notice`] = null;
  }


  function refreshRulesDirty() {
    const baseline = state.rulesBase ?? state.remote;
    const serialize = value => JSON.stringify((value ?? []).map(serializeRuleRow));
    const dirty = serialize(state.rules) !== serialize(baseline?.rules);
    if (!state.rulesDirty && dirty) state.rulesBase = state.remote;
    if (!dirty) state.rulesBase = null;
    updateDraft("rules", dirty);
  }

  function restoreRulesDraft() {
    if (!state.remote) return;
    state.rules = state.remote.rules.map(cloneRuleRow);
    state.rulesBase = null;
    delete state.baseRevision.rules;
    state.rulesDirty = false;
  }

  function applyRulesSnapshot(raw, { preserveRulesDraft = false } = {}) {
    const snap = normalizeRulesResponse(raw);
    state.remote = snap;
    state.loaded = true;
    state.loadError = null;
    state.dangerousCommandGuard = snap.dangerousCommandGuard;
    if (!preserveRulesDraft) {
      restoreRulesDraft();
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
      const raw = await ctx.core.request("agents.rules.get", undefined, { signal });
      if (disposed || !isCurrent()) return;
      const preserve = !discard;
      applyRulesSnapshot(raw, { preserveRulesDraft: preserve && state.rulesDirty });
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

  function handleSaveError(sectionKey, err, retry = saveRules, guardValue) {
    if (isConflictError(err)) {
      state.banner = conflictBanner({
        refresh: () => refreshAll({ discard: true }),
        latest: async () => {
          try {
            const raw = await ctx.core.request("agents.rules.get");
            if (disposed) return null;
            const snapshot = normalizeRulesResponse(raw);
            return { revision: snapshot.revision, value: sectionKey === "guard" ? snapshot.dangerousCommandGuard : snapshot.rules.map(serializeRuleRow) };
          } catch (cause) {
            if (!disposed) {
              state.banner = { tone: "error", title: "对比失败", message: errorMessage(cause) };
              render();
            }
            return null;
          }
        },
        draft: () => sectionKey === "guard" ? guardValue : state.rules.map(serializeRuleRow),
        retry,
      });
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err),
      };
    }
    if (sectionKey === "guard") state.guardNotice = null;
    if (sectionKey === "rules") state.rulesNotice = null;
  }

  async function toggleGuard(nextValue, forceRevision) {
    if (disposed || state.saving) return;
    const previous = state.dangerousCommandGuard;
    state.dangerousCommandGuard = Boolean(nextValue);
    beginSave("guard");
    state.banner = null;
    state.guardNotice = null;
    render();
    try {
      const base = forceRevision ? normalizeRulesResponse(await ctx.core.request("agents.rules.get")) : state.remote;
      if (disposed) return;
      if (!base?.revision || (forceRevision && base.revision !== forceRevision)) throw Object.assign(new Error("规则版本已更新"), { status: 409 });
      const sentRevision = base.revision;
      const res = await ctx.core.request("agents.rules.set", {
        revision: sentRevision,
        rules: base.rules.map(serializeRuleRow),
        dangerousCommandGuard: Boolean(nextValue),
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: state.rulesDirty });
      if (state.rulesDirty && state.baseRevision.rules === sentRevision && snap.revision) {
        state.baseRevision.rules = snap.revision;
      }
      notifyChange("rules", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.guardNotice = {
          tone: "success",
          text: snap.dangerousCommandGuard
            ? "危险命令防护已开启并读回核对，下一次权限判定立即生效。"
            : "危险命令防护已关闭并读回核对，下一次权限判定立即生效。",
        };
      }
    } catch (err) {
      if (disposed) return;
      state.dangerousCommandGuard = previous;
      handleSaveError("guard", err, revision => toggleGuard(nextValue, revision), nextValue);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }

  async function saveRules(forceRevision) {
    if (disposed || state.saving) return;
    if (!state.rulesDirty || state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)))) return;
    beginSave("rules");
    state.banner = null;
    state.rulesNotice = null;
    render();
    try {
      const serialized = state.rules.map(serializeRuleRow);
      const res = await ctx.core.request("agents.rules.set", {
        revision: forceRevision ?? state.baseRevision.rules ?? state.remote?.revision,
        rules: serialized,
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: false });
      notifyChange("rules", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.rulesNotice = {
          tone: "success",
          text: `已保存 ${serialized.length} 条权限规则并读回核对，下一次权限判定立即生效。`,
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("rules", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }

  function render() {
    if (disposed) return;
    disposeAllIn(contentDisposers);
    root.replaceChildren();

    root.append(renderSectionHeader(doc, kit, options, state, refreshAll, contentDisposers));

    if (state.loading && !state.loaded) {
      const loader = kit.createLoadingState({ label: "正在读取权限配置…" });
      contentDisposers.push(() => loader.dispose?.());
      root.append(loader);
      return;
    }

    if (state.loadError && !state.loaded) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "无法读取权限配置",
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

    // --- 1. Dangerous Command Guard Card ---
    const guardBody = doc.createElement("div");
    const guardHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const guardTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const guardTitle = createNode(doc, "h4", "ekdp-ac-card-title", "危险命令防护");
    const guardBadge = kit.createBadge({ label: TIMING.now.label, tone: TIMING.now.tone });
    guardBadge.title = TIMING.now.note;
    contentDisposers.push(() => guardBadge.dispose?.());
    guardTitleGroup.append(guardTitle, guardBadge);
    guardHead.append(guardTitleGroup);
    guardBody.append(guardHead);

    const guardSwitch = kit.createSwitch({
      checked: state.dangerousCommandGuard,
      label: "启用危险命令防护",
      description: "对已知危险命令先拦截询问，不会静默放行。切换即刻保存，不影响下方尚未保存的权限规则编辑。",
      disabled: Boolean(state.saving),
      onChange: (checked) => void toggleGuard(checked),
    });
    contentDisposers.push(() => guardSwitch.dispose?.());
    guardBody.append(guardSwitch);

    if (state.saving === "guard") {
      const status = createNode(doc, "span", "ekdp-ac-status", "正在保存危险命令防护设置…");
      guardBody.append(status);
    } else if (state.guardNotice) {
      const status = doc.createElement("span");
      status.className = `ekdp-ac-status is-${state.guardNotice.tone}`;
      status.setAttribute("role", "status");
      status.textContent = state.guardNotice.text;
      guardBody.append(status);
    }

    const guardCard = kit.createCard({ body: guardBody });
    guardCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => guardCard.dispose?.());
    root.append(guardCard);

    // --- 2. Tool Permission Rules Card ---
    const hasRuleIssue = () => state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)));

    const rulesBody = doc.createElement("div");
    const rulesHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const rulesTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const rulesTitle = createNode(doc, "h4", "ekdp-ac-card-title", "工具权限规则");
    const rulesBadge = kit.createBadge({ label: TIMING.now.label, tone: TIMING.now.tone });
    rulesBadge.title = TIMING.now.note;
    const rulesDirtyBadge = kit.createBadge({ label: "未保存", tone: "warning" });
    rulesDirtyBadge.style.display = state.rulesDirty ? "" : "none";
    contentDisposers.push(() => rulesBadge.dispose?.(), () => rulesDirtyBadge.dispose?.());
    rulesTitleGroup.append(rulesTitle, rulesBadge, rulesDirtyBadge);
    rulesHead.append(rulesTitleGroup);
    rulesBody.append(rulesHead);

    const rulesPurpose = createNode(doc, "p", "ekdp-ac-purpose", "规则按工具名或参数模式决定直接允许、先询问还是拒绝，从上往下，先匹配的规则生效。");
    rulesBody.append(rulesPurpose);

    const rulesToolbar = createNode(doc, "div", "ekdp-ac-toolbar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const rulesLabel = createNode(doc, "span", "ekdp-ac-toolbar-label", state.rules.length > 0 ? `规则列表（共 ${state.rules.length} 条）` : "规则列表");
    const addRuleBtn = kit.createButton({
      label: "添加规则",
      variant: "secondary",
      size: "sm",
      disabled: Boolean(state.saving),
      onClick: () => {
        state.rules = [
          ...state.rules,
          { id: nextRowId("rule"), decision: "ask", scope: "user", pattern: "", reason: "", rest: {} },
        ];
        refreshRulesDirty();
        state.rulesNotice = null;
        render();
      },
    });
    contentDisposers.push(() => addRuleBtn.dispose?.());
    rulesToolbar.append(rulesLabel, addRuleBtn);
    rulesBody.append(rulesToolbar);

    const rulesSaveBtn = kit.createButton({
      label: state.saving === "rules" ? "保存中…" : "保存权限规则",
      variant: "primary",
      size: "sm",
      loading: state.saving === "rules",
      disabled: Boolean(state.saving) || !state.rulesDirty || hasRuleIssue(),
      onClick: () => void saveRules(),
    });
    contentDisposers.push(() => rulesSaveBtn.dispose?.());

    const syncRulesLiveState = () => {
      rulesDirtyBadge.style.display = state.rulesDirty ? "" : "none";
      setButtonDisabled(rulesSaveBtn, Boolean(state.saving) || !state.rulesDirty || hasRuleIssue());
      updateFooter();
      updateSimulation();
    };

    const ruleRows = [];
    if (state.rules.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      const emptyEl = kit.createEmptyState({
        title: "暂无自定义权限规则",
        description: "未配置时沿用默认权限。试试 read 或 write(src/*)，然后在下方输入示例。",
      });
      contentDisposers.push(() => emptyEl.dispose?.());
      emptyWrap.append(emptyEl);
      rulesBody.append(emptyWrap);
    } else {
      const headRow = createNode(doc, "div", "ekdp-ac-rule-head");
      headRow.setAttribute("aria-hidden", "true");
      for (const label of ["决策", "模式表达式", "作用域", "说明", ""]) {
        const cell = doc.createElement("span");
        cell.textContent = label;
        headRow.append(cell);
      }
      rulesBody.append(headRow);

      const listEl = createNode(doc, "div", "ekdp-ac-rule-list ekdp-p-col");

      const scopeKeys = SCOPES.map((item) => item.value);
      const decisionKeys = DECISIONS.map((item) => item.value);

      for (const [index, rule] of state.rules.entries()) {
        const row = createNode(doc, "div", "ekdp-ac-rule-row");
        ruleRows.push(row);

        const decisionOptions = decisionKeys.includes(rule.decision)
          ? DECISIONS
          : [...DECISIONS, { value: rule.decision, label: `${rule.decision}（原值）` }];
        const scopeOptions = scopeKeys.includes(rule.scope)
          ? SCOPES
          : [...SCOPES, { value: rule.scope, label: `${rule.scope}（原值）` }];

        const decisionCell = createNode(doc, "div", "ekdp-ac-rule-decision");
        const decisionSelect = kit.createSelect({
          value: rule.decision,
          options: decisionOptions,
          disabled: Boolean(state.saving),
          ariaLabel: "权限决策",
          onChange: (val) => {
            rule.decision = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          },
        });
        contentDisposers.push(() => decisionSelect.dispose?.());
        decisionCell.append(decisionSelect);

        const initialIssue = validateRulePattern(rule.pattern);
        const extraKeys = Object.keys(rule.rest || {});
        const meta = createNode(doc, "div", "ekdp-ac-rule-meta ekdp-p-row ekdp-p-wrap");
        const issueEl = createNode(doc, "p", "ekdp-ac-issue");
        issueEl.hidden = !initialIssue;
        issueEl.textContent = initialIssue || "";
        if (extraKeys.length > 0) {
          const extraNote = createNode(doc, "span", "ekdp-ac-rule-extra", `保留扩展字段：${extraKeys.join("、")}`);
          meta.append(extraNote);
        }
        meta.append(issueEl);
        meta.hidden = extraKeys.length === 0 && !initialIssue;

        const patternCell = createNode(doc, "div", "ekdp-ac-rule-pattern");
        const patternInput = kit.createInput({
          value: rule.pattern,
          placeholder: "例如 bash(rm -rf*)",
          disabled: Boolean(state.saving),
          ariaLabel: "模式表达式",
          onInput: (val) => {
            rule.pattern = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            const nextIssue = validateRulePattern(val);
            issueEl.hidden = !nextIssue;
            issueEl.textContent = nextIssue || "";
            meta.hidden = extraKeys.length === 0 && !nextIssue;
            patternInput.classList.toggle("ekdp-ac-invalid-input", Boolean(nextIssue));
            if (nextIssue) patternInput.setAttribute("aria-invalid", "true");
            else patternInput.removeAttribute("aria-invalid");
            syncRulesLiveState();
          },
        });
        if (initialIssue) {
          patternInput.classList.add("ekdp-ac-invalid-input");
          patternInput.setAttribute("aria-invalid", "true");
        }
        contentDisposers.push(() => patternInput.dispose?.());
        patternCell.append(patternInput);

        const scopeCell = createNode(doc, "div", "ekdp-ac-rule-scope");
        const scopeSelect = kit.createSelect({
          value: rule.scope,
          options: scopeOptions,
          disabled: Boolean(state.saving),
          ariaLabel: "作用域",
          onChange: (val) => {
            rule.scope = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          },
        });
        contentDisposers.push(() => scopeSelect.dispose?.());
        scopeCell.append(scopeSelect);

        const reasonCell = createNode(doc, "div", "ekdp-ac-rule-reason");
        const reasonInput = kit.createInput({
          value: rule.reason,
          placeholder: "说明（可选）",
          disabled: Boolean(state.saving),
          ariaLabel: "规则说明",
          onInput: (val) => {
            rule.reason = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          },
        });
        contentDisposers.push(() => reasonInput.dispose?.());
        reasonCell.append(reasonInput);

        const delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ekdp-ac-icon-btn is-danger ekdp-ac-rule-remove";
        delBtn.disabled = Boolean(state.saving);
        delBtn.setAttribute("aria-label", "删除这条规则");
        delBtn.title = "删除这条规则";
        delBtn.append(createSvgIcon(doc, "trash"));
        const onDelete = () => {
          state.rules = state.rules.filter((item) => item.id !== rule.id);
          refreshRulesDirty();
          state.rulesNotice = null;
          render();
        };
        delBtn.addEventListener("click", onDelete);
        contentDisposers.push(() => delBtn.removeEventListener("click", onDelete));

        const controls = createNode(doc, "div", "ekdp-ac-rule-controls");
        for (const [offset, label] of [[-1, "上移"], [1, "下移"]]) {
          const move = kit.createButton({
            label, variant: "ghost", size: "sm",
            disabled: Boolean(state.saving) || !state.rules[index + offset],
            onClick: () => {
              const other = index + offset;
              [state.rules[index], state.rules[other]] = [state.rules[other], state.rules[index]];
              refreshRulesDirty();
              state.focusRule = { id: rule.id, offset };
              render();
            },
          });
          contentDisposers.push(() => move.dispose?.());
          controls.append(move);
          const nextOffset = state.rules[index + state.focusRule?.offset] ? state.focusRule?.offset : -state.focusRule?.offset;
          if (state.focusRule?.id === rule.id && nextOffset === offset) {
            queueMicrotask(() => { if (!disposed && move.isConnected) move.focus(); });
            state.focusRule = null;
          }
        }
        controls.append(delBtn);
        row.append(decisionCell, patternCell, scopeCell, reasonCell, controls, meta);

        listEl.append(row);
      }

      rulesBody.append(listEl);
    }

    const rulesHint = createNode(doc, "p", "ekdp-ac-hint", "模式表达式填写工具名，或「工具名(参数匹配)」，例如 read、bash(rm -rf*)、write(src/*)。");
    rulesBody.append(rulesHint);
    const simulationResult = createNode(doc, "p", "ekdp-ac-hint");
    simulationResult.setAttribute("role", "status");
    function updateSimulation() {
      const match = simulateRules(state.rules, state.simulation);
      for (const [index, row] of ruleRows.entries()) row.classList.toggle("is-rule-match", match?.index === index);
      if (!match) simulationResult.textContent = "只模拟列表中的规则。未命中时由宿主权限流程决定。";
      else if (match.error) simulationResult.textContent = `第 ${match.error.position + 1} 个字符：${match.error.message}`;
      else if (match.index < 0) simulationResult.textContent = "未命中，交由宿主权限流程。";
      else simulationResult.textContent = `命中第 ${match.index + 1} 条 · ${ { allow: "放行", ask: "确认", deny: "拦截" }[match.decision] ?? match.decision}`;
    }
    const simulationInput = kit.createInput({
      ariaLabel: "模拟命令或工具调用", placeholder: "例如 write(src/index.js)", value: state.simulation,
      onInput: value => { state.simulation = value; updateSimulation(); },
    });
    contentDisposers.push(() => simulationInput.dispose?.());
    rulesBody.append(createNode(doc, "h5", "ekdp-ac-card-title", "试一试权限规则"), simulationInput, simulationResult);
    updateSimulation();

    const rulesFootLeft = createNode(doc, "div", "ekdp-ac-foot-left ekdp-p-wrap");
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    rulesFootLeft.append(status);
    const rulesFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    const resetRulesBtn = kit.createButton({
      label: "放弃修改", variant: "ghost", size: "sm",
      onClick: () => {
        restoreRulesDraft();
        state.banner = null;
        state.rulesNotice = null;
        render();
      },
    });
    contentDisposers.push(() => resetRulesBtn.dispose?.());
    rulesFootRight.append(resetRulesBtn);
    function updateFooter() {
      const notice = state.rulesNotice;
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
      status.textContent = notice?.text ?? (state.rulesDirty ? "未保存" : "");
      setButtonDisabled(resetRulesBtn, Boolean(state.saving) || !state.rulesDirty);
    }
    updateFooter();
    rulesFootRight.append(rulesSaveBtn);

    const rulesFoot = createNode(doc, "div", "ekdp-ac-foot-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    rulesFoot.append(rulesFootLeft, rulesFootRight);

    const rulesCard = kit.createCard({ body: rulesBody, footer: rulesFoot });
    rulesCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => rulesCard.dispose?.());
    root.append(rulesCard);
  }

  mountDisposers.push(subscribeToChanges("rules", panelId, () => void refreshAll({ silent: true })));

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
