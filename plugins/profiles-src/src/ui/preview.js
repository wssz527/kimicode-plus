import { validateProfile } from "../model/profile-diff.js";
import { formatTimeout } from "../model/timeout.js";
import { el, createSvg, formatDateTime, ICONS, DECISION_LABELS, SCOPE_LABELS } from "./common.js";

export function createPreview({ state, renderListView, formatModelLabel, notifyUI, evaluateWorkspace,
  executeProfileApply, retryWithLatestBaseline, openEditEditor }) {
  function sameOrderedStrings(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function entryDesc(entry) {
    if (!entry || typeof entry !== "object") return "";
    if (typeof entry.desc === "string") return entry.desc;
    if (typeof entry.description === "string") return entry.description;
    return "";
  }

  function entryEffort(entry) {
    return typeof entry?.effort === "string" && entry.effort !== "" ? entry.effort : "";
  }

  function formatProviderList(list) {
    if (!Array.isArray(list)) return "未提供";
    return list.length === 0 ? "空" : list.join(", ");
  }

  function formatFollowMain(val) {
    if (val === true) return "开启";
    if (val === false) return "关闭";
    return "未提供";
  }

  function buildV2PoolDiffModel(agentPool, profilePool, currentPool) {
    const rawCurrentEntries = Array.isArray(agentPool.currentEntries)
      ? agentPool.currentEntries
      : (Array.isArray(currentPool.entries) ? currentPool.entries : []);
    const rawProfileEntries = Array.isArray(profilePool.entries) ? profilePool.entries : null;
    const isClearPool = profilePool.clearPool === true || agentPool.clearPool === true;
    const isProfileV2 = profilePool.poolVersion === 2 || agentPool.profilePoolVersion === 2;
    const entriesSpecified = !isClearPool && (typeof agentPool.entriesSpecified === "boolean"
      ? agentPool.entriesSpecified
      : rawProfileEntries !== null);
    const rawTargetEntries = Array.isArray(agentPool.targetEntries)
      ? agentPool.targetEntries
      : (isClearPool ? [] : (entriesSpecified ? rawProfileEntries : rawCurrentEntries));
    const currentEntries = rawCurrentEntries.filter(e => e && typeof e.key === "string" && e.key.trim());
    const targetEntries = rawTargetEntries.filter(e => e && typeof e.key === "string" && e.key.trim());

    const profileEntryMap = new Map();
    if (entriesSpecified && rawProfileEntries) {
      for (const item of rawProfileEntries) {
        if (item && typeof item.key === "string" && item.key.trim()) {
          profileEntryMap.set(item.key.trim(), item);
        }
      }
    }

    const currentMap = new Map();
    currentEntries.forEach((e, idx) => currentMap.set(e.key.trim(), { entry: e, idx }));
    const targetKeys = new Set();
    const entryDiffs = [];
    let entriesChanged = Boolean(agentPool.entriesChanged);

    if (isClearPool || entriesSpecified) {
      targetEntries.forEach((target, idx) => {
        const key = target.key.trim();
        targetKeys.add(key);
        const curInfo = currentMap.get(key);
        const cur = curInfo?.entry || null;
        const intentEntry = profileEntryMap.get(key);
        const hasIntentEntry = rawProfileEntries !== null && Boolean(intentEntry);
        const curDesc = cur ? entryDesc(cur).trim() : "";
        const tgtDesc = entryDesc(target).trim();
        const curEffort = cur ? entryEffort(cur) : "";
        const effortSource = hasIntentEntry ? intentEntry : (rawProfileEntries === null ? null : target);
        const effortProvided = Boolean(effortSource) && typeof effortSource.effort === "string";
        const effortVal = effortProvided ? effortSource.effort.trim() : "";
        const effortClear = effortProvided && effortVal === "";
        const tgtEffort = effortProvided ? effortVal : curEffort;

        const added = !cur;
        const moved = Boolean(curInfo) && curInfo.idx !== idx;
        const descChanged = Boolean(cur) && curDesc !== tgtDesc;
        const effortChanged = effortClear ? Boolean(curEffort) : (effortProvided && curEffort !== tgtEffort);
        const changed = added || moved || descChanged || effortChanged;
        if (changed) entriesChanged = true;

        entryDiffs.push({
          kind: added ? "added" : (changed ? "changed" : "same"),
          key,
          index: idx + 1,
          prevIndex: curInfo ? curInfo.idx + 1 : null,
          moved,
          curDesc,
          tgtDesc,
          descChanged,
          curEffort,
          tgtEffort,
          effortProvided,
          effortClear,
          effortChanged,
        });
      });

      currentEntries.forEach((cur, idx) => {
        const key = cur.key.trim();
        if (targetKeys.has(key)) return;
        entriesChanged = true;
        entryDiffs.push({
          kind: "removed",
          key,
          index: null,
          prevIndex: idx + 1,
          moved: false,
          curDesc: entryDesc(cur).trim(),
          tgtDesc: "",
          descChanged: false,
          curEffort: entryEffort(cur),
          tgtEffort: "",
          effortProvided: false,
          effortClear: false,
          effortChanged: false,
        });
      });
    }

    const followSpecified = !isClearPool && (typeof agentPool.followMainSpecified === "boolean"
      ? agentPool.followMainSpecified
      : (isProfileV2 && typeof profilePool.followMain === "boolean"));
    const curFollow = typeof agentPool.currentFollowMain === "boolean"
      ? agentPool.currentFollowMain
      : (typeof currentPool.followMain === "boolean" ? currentPool.followMain : undefined);
    const tgtFollow = followSpecified
      ? (typeof agentPool.targetFollowMain === "boolean" ? agentPool.targetFollowMain : profilePool.followMain)
      : undefined;
    const followChanged = isClearPool
      ? curFollow === true
      : (followSpecified && typeof tgtFollow === "boolean" && curFollow !== tgtFollow);

    const providersSpecified = !isClearPool && (typeof agentPool.providersSpecified === "boolean"
      ? agentPool.providersSpecified
      : (isProfileV2 && Array.isArray(profilePool.providers)));
    const curProviders = Array.isArray(agentPool.currentProviders)
      ? agentPool.currentProviders
      : (Array.isArray(currentPool.providers) ? currentPool.providers : undefined);
    const tgtProviders = providersSpecified
      ? (Array.isArray(agentPool.targetProviders) ? agentPool.targetProviders : profilePool.providers)
      : undefined;
    const providersChanged = isClearPool
      ? Boolean(curProviders && curProviders.length > 0)
      : (providersSpecified && Array.isArray(tgtProviders) && !sameOrderedStrings(curProviders ?? [], tgtProviders));

    const ruleSpecified = !isClearPool && (typeof agentPool.ruleSpecified === "boolean"
      ? agentPool.ruleSpecified
      : (isProfileV2 && typeof profilePool.rule === "string"));
    const curRule = typeof agentPool.currentRule === "string"
      ? agentPool.currentRule
      : (typeof currentPool.rule === "string" ? currentPool.rule : undefined);
    const tgtRule = ruleSpecified
      ? (typeof agentPool.targetRule === "string" ? agentPool.targetRule : profilePool.rule)
      : undefined;
    const ruleChanged = isClearPool
      ? Boolean(curRule)
      : (ruleSpecified && typeof tgtRule === "string" && (curRule ?? "") !== tgtRule);

    const curTimeoutMs = Number(agentPool.currentTimeoutMs ?? currentPool.timeoutMs) || 0;
    const clearTimeout = profilePool.clearTimeout === true || agentPool.clearTimeout === true;
    const tgtTimeoutMs = clearTimeout ? 0 : (agentPool.targetTimeoutMs ?? curTimeoutMs);
    const timeoutChanged = Boolean(agentPool.timeoutChanged) || (clearTimeout ? curTimeoutMs > 0 : tgtTimeoutMs !== curTimeoutMs);

    const curMaxSteps = Number(agentPool.currentMaxSteps ?? currentPool.maxStepsPerTurn ?? currentPool.maxSteps) || 0;
    const clearMaxSteps = profilePool.clearMaxSteps === true || agentPool.clearMaxSteps === true;
    const tgtMaxSteps = clearMaxSteps ? 0 : (agentPool.targetMaxSteps ?? null);
    const stepsChanged = Boolean(agentPool.stepsChanged) || (clearMaxSteps ? curMaxSteps > 0 : (tgtMaxSteps !== null && curMaxSteps !== tgtMaxSteps));

    const clearPoolChangesAnything = isClearPool
      && (currentEntries.length > 0 || curFollow === true || Boolean(curProviders && curProviders.length > 0) || Boolean(curRule));
    const anyChanged = clearPoolChangesAnything || entriesChanged || followChanged || providersChanged || ruleChanged || timeoutChanged || stepsChanged;

    return {
      isProfileV2,
      isClearPool,
      entriesSpecified,
      currentEntries,
      targetEntries,
      entryDiffs,
      entriesChanged,
      curFollow,
      tgtFollow,
      followChanged,
      curProviders,
      tgtProviders,
      providersChanged,
      curRule,
      tgtRule,
      ruleChanged,
      curTimeoutMs,
      tgtTimeoutMs,
      clearTimeout,
      timeoutChanged,
      curMaxSteps,
      tgtMaxSteps,
      clearMaxSteps,
      stepsChanged,
      anyChanged,
    };
  }

  function renderV2PoolContents(doc, row, hint, v2) {
    const nodes = [];
    if (v2.isClearPool) {
      nodes.push(row("清空范围", "清空整个模型池，含候选列表与全局设置"));
    } else if (!v2.entriesSpecified) {
      nodes.push(row("候选模型", v2.currentEntries.length > 0
        ? `保持当前，共 ${v2.currentEntries.length} 个`
        : "保持当前，目前为空"));
    } else if (v2.targetEntries.length === 0) {
      nodes.push(row("候选模型", v2.currentEntries.length > 0
        ? `将清空 ${v2.currentEntries.length} 个候选，不影响全局设置`
        : "清空候选列表，当前已为空"));
    } else if (v2.targetEntries.length === 1) {
      nodes.push(hint("只设一个候选时会自动选用该模型"));
    }

    if (v2.entryDiffs.length > 0) {
      const list = el(doc, "div", { class: "pf-diff-list" });
      for (const item of v2.entryDiffs) {
        const tone = item.kind === "added"
          ? "is-ok"
          : (item.kind === "removed" ? "is-danger" : (item.kind === "changed" ? "is-warn" : ""));
        const pillText = item.kind === "added"
          ? "将新增"
          : (item.kind === "removed" ? "将移除" : (item.kind === "changed" ? "将修改" : "已一致"));
        const posText = item.kind === "removed"
          ? `原 #${item.prevIndex}`
          : (item.moved ? `#${item.prevIndex} → #${item.index}` : `#${item.index}`);
        const card = el(doc, "div", { class: `pf-diff-entry${item.kind !== "same" ? ` is-${item.kind}` : ""}` }, [
          el(doc, "div", { class: "pf-diff-entry-head" }, [
            el(doc, "span", { class: "pf-diff-entry-key", text: `${posText} ${item.key}` }),
            el(doc, "span", { class: `pf-pill ${tone}`, text: pillText }),
          ]),
        ]);

        if (item.kind === "removed") {
          const meta = [];
          if (item.curDesc) meta.push(`用途：${item.curDesc}`);
          if (item.curEffort) meta.push(`思考档：${item.curEffort}`);
          if (meta.length > 0) card.append(el(doc, "span", { class: "pf-diff-meta", text: meta.join(" · ") }));
        } else if (item.kind === "added") {
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.tgtDesc || "未填"}` }));
          const effortText = !item.effortProvided
            ? "未设置"
            : (item.effortClear ? "清除档位" : item.tgtEffort);
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `思考档：${effortText}` }));
        } else {
          if (item.descChanged) {
            card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.curDesc || "未填"} → ${item.tgtDesc || "未填"}` }));
          } else if (item.tgtDesc) {
            card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.tgtDesc}（未变）` }));
          }
          let effortText;
          if (!item.effortProvided) {
            effortText = item.curEffort ? `沿用当前（${item.curEffort}）` : "沿用当前（未设置）";
          } else if (item.effortClear) {
            effortText = item.curEffort ? `清除（当前：${item.curEffort}）` : "清除（当前未设置）";
          } else if (item.effortChanged) {
            effortText = `${item.curEffort || "未设置"} → ${item.tgtEffort}`;
          } else {
            effortText = `${item.tgtEffort}（未变）`;
          }
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `思考档：${effortText}` }));
        }
        list.append(card);
      }
      nodes.push(list);
    }

    const followText = v2.isClearPool
      ? (v2.followChanged ? `${formatFollowMain(v2.curFollow)} → 关闭` : `${formatFollowMain(v2.curFollow)}（未变）`)
      : (typeof v2.tgtFollow !== "boolean"
        ? `保持当前，当前${formatFollowMain(v2.curFollow)}`
        : (v2.followChanged
          ? `${formatFollowMain(v2.curFollow)} → ${formatFollowMain(v2.tgtFollow)}`
          : `${formatFollowMain(v2.curFollow)}（未变）`));
    nodes.push(row("跟随主模型", followText));

    const providersText = v2.isClearPool
      ? (v2.providersChanged ? `${formatProviderList(v2.curProviders)} → 空` : `${formatProviderList(v2.curProviders)}（未变）`)
      : (!Array.isArray(v2.tgtProviders)
        ? `保持当前，当前${formatProviderList(v2.curProviders)}`
        : (v2.providersChanged
          ? `${formatProviderList(v2.curProviders)} → ${formatProviderList(v2.tgtProviders)}`
          : `${formatProviderList(v2.curProviders)}（未变）`));
    nodes.push(row("服务商", providersText, true));

    if (v2.isClearPool) {
      nodes.push(row("路由规则", v2.ruleChanged ? "将清空" : "空（未变）"));
      if (v2.ruleChanged && v2.curRule) {
        nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则，将被清空" }));
        nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule }));
      }
    } else if (typeof v2.tgtRule !== "string") {
      nodes.push(row("路由规则", `保持当前，当前${v2.curRule ? "已设置" : "为空"}`));
    } else if (v2.tgtRule === "") {
      nodes.push(row("路由规则", v2.curRule ? "将清空" : "空（未变）"));
      if (v2.curRule) {
        nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则，将被清空" }));
        nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule }));
      }
    } else if (!v2.ruleChanged) {
      nodes.push(row("路由规则", v2.curRule ? "已一致" : "空（未变）"));
    } else {
      nodes.push(row("路由规则", "将修改"));
      nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则" }));
      nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule || "（空）" }));
      nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "目标规则" }));
      nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.tgtRule }));
    }

    const curToText = v2.curTimeoutMs > 0 ? formatTimeout(v2.curTimeoutMs) : "未设置";
    const tgtToText = v2.clearTimeout ? "清除" : (v2.tgtTimeoutMs > 0 ? formatTimeout(v2.tgtTimeoutMs) : "未设置");
    nodes.push(row("超时", v2.timeoutChanged ? `${curToText} → ${tgtToText}` : `${curToText}（未变）`));

    const curStepsText = v2.curMaxSteps > 0 ? `${v2.curMaxSteps} 步` : "未设置";
    const tgtStepsText = v2.clearMaxSteps ? "清除" : (v2.tgtMaxSteps ? `${v2.tgtMaxSteps} 步` : "未改");
    nodes.push(row("最大步数", v2.stepsChanged ? `${curStepsText} → ${tgtStepsText}` : `${curStepsText}（未变）`));

    if (!v2.isProfileV2) {
      nodes.push(hint("此旧方案只同步候选列表与运行上限，不改动其他全局设置"));
    }
    nodes.push(hint("模型池、思考档位与超时于下次派生子代理生效；最大步数于下一轮生效。"));
    return nodes;
  }

  function renderPoolSummaryText(entries, defaultModel, timeoutMs, maxSteps, { includeDefault = true, keepEntries = false } = {}) {
    const parts = [];
    if (keepEntries) {
      parts.push("保持当前模型池");
    } else if (!entries || entries.length === 0) {
      parts.push(includeDefault ? "空池（子代理跟随调用方模型）" : "空列表（显式项为空）");
    } else {
      const list = entries.map((e, i) => {
        const desc = entryDesc(e);
        const eff = !includeDefault && entryEffort(e) ? ` [${entryEffort(e)}]` : "";
        return `${i + 1}. ${e.key}${desc && desc !== e.key ? ` (${desc})` : ""}${eff}`;
      }).join("，");
      parts.push(`${entries.length} 个模型：${list}`);
      if (includeDefault && defaultModel) parts.push(`默认：${defaultModel}`);
    }
    if (timeoutMs > 0) parts.push(`超时：${formatTimeout(timeoutMs)}`);
    if (maxSteps && maxSteps > 0) parts.push(`单轮上限：${maxSteps} 步`);
    return parts.join(" · ");
  }

  function renderDomainDiffs(doc, { defaultModel, agentPool, rules }, { profile = null, currentPool = {} } = {}) {
    const row = (label, text, mono = false) => el(doc, "div", { class: "pf-diff-row" }, [
      el(doc, "span", { class: "pf-diff-k", text: label }),
      el(doc, "span", { class: mono ? "pf-diff-v pf-mono" : "pf-diff-v", text }),
    ]);
    const hint = text => el(doc, "span", { class: "pf-hint", text });
    const card = (title, domain, disabledHint, contents, overrideChanged = null) => {
      const changed = overrideChanged === null ? domain.changed : overrideChanged;
      return el(doc, "div", { class: "pf-card" }, [
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "h4", { class: "pf-card-title", text: title }),
          el(doc, "span", {
            class: `pf-pill${domain.enabled ? changed ? " is-warn" : " is-ok" : ""}`,
            text: domain.enabled ? changed ? "将修改" : "已一致" : "本预设未启用",
          }),
        ]),
        domain.enabled ? el(doc, "div", { class: "pf-diff-box" }, contents()) : el(doc, "p", { class: "pf-hint", text: disabledHint }),
      ]);
    };
    const profilePool = profile?.agentPool && typeof profile.agentPool === "object" ? profile.agentPool : {};
    const isTargetV2 = profilePool.poolVersion === 2 || agentPool.poolVersion === 2;
    const isCurrentV2 = currentPool?.poolVersion === 2 || agentPool.poolVersion === 2;
    const v2Diff = isTargetV2 && agentPool.enabled ? buildV2PoolDiffModel(agentPool, profilePool, currentPool) : null;
    const keepTargetEntries = agentPool.clearPool !== true
      && (typeof agentPool.entriesSpecified === "boolean" ? !agentPool.entriesSpecified : !Array.isArray(profilePool.entries));
    const poolSummary = phase => renderPoolSummaryText(agentPool[`${phase}Entries`], agentPool[`${phase}Default`],
      agentPool[`${phase}TimeoutMs`], agentPool[`${phase}MaxSteps`], {
        includeDefault: !isCurrentV2,
        keepEntries: phase === "target" && keepTargetEntries,
      });
    return [
      card("默认模型", defaultModel, "未勾选此项，套用时保持本机默认模型不变。", () => [
        row("本机当前", formatModelLabel(defaultModel.current), true), row("预设目标", formatModelLabel(defaultModel.target), true),
      ]),
      card("子代理模型池与上限", agentPool, "未勾选此项，套用时保持子代理模型池与上限不变。", () => {
        if (v2Diff) return renderV2PoolContents(doc, row, hint, v2Diff);
        const nodes = [row("本机当前", poolSummary("current")), row("预设目标", poolSummary("target"))];
        if (isCurrentV2) {
          nodes.push(el(doc, "span", {
            class: "pf-diff-meta",
            text: `本机其余设置保持不变：跟随主模型 ${formatFollowMain(currentPool.followMain)} · 服务商 ${formatProviderList(currentPool.providers)} · 规则 ${currentPool.rule ? "已设置" : "空"}`,
          }));
          nodes.push(hint("当前为新版模型池，此旧预设不会改动其余全局设置。"));
        }
        nodes.push(hint("模型池与超时于下次派生子代理生效；最大步数于下一轮生效。"));
        return nodes;
      }, v2Diff ? v2Diff.anyChanged : null),
      card("权限规则与危险命令防护", rules, "未勾选此项，套用时保持权限规则不变。", () => {
        const ruleRows = rules.targetRules.slice(0, 8).map(rule => {
          const tone = rule.decision === "deny" ? "is-danger" : rule.decision === "allow" ? "is-ok" : "is-warn";
          return el(doc, "div", { class: "pf-rule-preview" }, [
            el(doc, "span", { class: `pf-pill ${tone}`, text: DECISION_LABELS[rule.decision] || rule.decision }),
            el(doc, "span", { class: "pf-pill", text: SCOPE_LABELS[rule.scope] || rule.scope }),
            el(doc, "span", { class: "pf-mono", text: rule.pattern }),
            rule.reason ? hint(`· ${rule.reason}`) : null,
          ]);
        });
        if (rules.targetRules.length > 8) ruleRows.push(hint(`其余 ${rules.targetRules.length - 8} 条规则将在套用时一并写入。`));
        const ruleDelta = rules.rulesChanged ? `（+${rules.addedCount} / -${rules.removedCount}）` : "（内容一致）";
        return [
          row("危险防护", `${rules.currentGuard ? "当前开启" : "当前关闭"} → ${rules.targetGuard ? "目标开启" : "目标关闭"}`),
          row("规则数量", `本机 ${rules.currentRules.length} 条 → 预设 ${rules.targetRules.length} 条${ruleDelta}`),
          ruleRows.length ? el(doc, "div", { class: "pf-sub-list" }, ruleRows) : null,
          hint("权限规则与危险命令防护在下一次权限判定立即生效。"),
        ];
      }),
    ];
  }

  function renderInspectView(doc, container, footer) {
    const profile = state.previewSnapshot?.profile ?? state.profiles.find(p => p.id === state.inspectProfileId);
    if (!profile) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }

    const diff = state.previewSnapshot?.profileId === profile.id ? state.previewSnapshot.diff : null;
    const activeRun = state.applyRun && state.applyRun.profileId === profile.id ? state.applyRun : null;
    const isRunning = Boolean(activeRun?.running);

    container.append(
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs is-ghost",
          disabled: isRunning,
          onClick: () => {
            state.view = "list";
            state.inspectProfileId = null;
            state.applyRun = null;
            state.previewSnapshot = null;
            notifyUI();
          },
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", {
          class: "pf-card-title",
          text: state.inspectMode === "apply" ? "确认套用预设" : "配置差异预览",
        }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: isRunning || state.liveLoading,
          text: state.liveLoading ? "刷新中…" : "刷新本机",
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
        }),
      ]),
    );

    // Profile summary header card
    const summaryCard = el(doc, "div", { class: "pf-card is-sunken" }, [
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "h4", { class: "pf-card-title", text: profile.name }),
        diff
          ? el(doc, "span", {
            class: `pf-pill ${diff.hasChanges ? "is-warn" : "is-ok"}`,
            text: diff.hasChanges ? `${diff.changedCount} 项将变更` : "与本机一致",
          })
          : el(doc, "span", { class: "pf-pill", text: "读取中…" }),
      ]),
      el(doc, "div", { class: "pf-path-line" }, [
        createSvg(doc, ICONS.folder, 12),
        el(doc, "span", { class: "pf-path-text", text: profile.directory, title: profile.directory }),
      ]),
      profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null,
    ]);
    summaryCard.append(el(doc, "p", { class: "pf-hint", text: "套用会修改本机全局配置。只有启用的项目会写入，切换项目不会自动还原。" }));
    container.append(summaryCard);

    if (state.liveError) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head" }, [
            el(doc, "span", { text: "无法读取本机当前配置" }),
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              text: "重试读取",
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
            }),
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: state.liveError }),
        ]),
      );
    }

    // Conflict or execution steps progress card
    const availableRollback = state.lastRollback && state.lastRollback.id === profile.id
      ? state.lastRollback
      : null;

    if (activeRun) {
      const retryOpts = activeRun.isRollback
        ? { retryFailedOnly: true, rollbackTarget: activeRun.rollbackTarget }
        : { retryFailedOnly: true };
      if (activeRun.hasConflict) {
        container.append(
          el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: "检测到配置版本冲突（409）" }),
            ]),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: "本机配置在预览后发生变更，后续步骤已停止。可刷新预览，再决定是否重试未完成步骤。",
            }),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                disabled: activeRun.running,
                text: "重新获取最新版本并重试",
                onClick: () => void retryWithLatestBaseline(profile.id, retryOpts),
              }),
            ]),
          ]),
        );
      } else if (activeRun.finished && activeRun.hasError) {
        container.append(
          el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
            el(doc, "div", { class: "pf-banner-head", text: activeRun.isRollback ? "部分回退步骤执行失败" : "部分步骤执行失败" }),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-primary",
                disabled: activeRun.running,
                text: "重试失败步骤",
                onClick: () => void executeProfileApply(profile.id, retryOpts),
              }),
            ]),
          ]),
        );
      } else if (activeRun.finished) {
        container.append(
          el(doc, "div", { class: "pf-banner is-ok", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head", text: activeRun.isRollback ? "已恢复到切换前的设置" : "项目方案已套用" }),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: activeRun.isRollback
                ? "已恢复到切换前的设置并核对生效。"
                : "所有勾选的设置均已按顺序生效。",
            }),
          ]),
        );
      }

      const runCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "h4", { class: "pf-card-title", text: activeRun.isRollback ? "撤销进度与结果" : "套用进度与结果" }),
        ...activeRun.steps.map(step => {
          const badgeTone = step.status === "ok"
            ? (step.readbackWarning ? "is-warn" : "is-ok")
            : step.status === "running"
              ? "is-accent"
              : step.status === "conflict" || step.status === "error" || step.status === "failed"
                ? "is-danger"
                : "";
          const badgeText = step.status === "ok"
            ? (step.readbackWarning ? "复核提醒" : "已生效")
            : step.status === "running"
              ? "执行中…"
              : step.status === "conflict"
                ? "配置已变化"
                : step.status === "error" || step.status === "failed"
                  ? "失败"
                  : step.status === "skipped" ? "未写入" : "待执行";
          return el(doc, "div", { class: "pf-step-row" }, [
            el(doc, "div", { class: "pf-step-top" }, [
              el(doc, "span", { text: step.label }),
              el(doc, "span", { class: `pf-pill ${badgeTone}`, text: badgeText }),
            ]),
            el(doc, "div", { class: "pf-step-detail", text: step.detail }),
          ]);
        }),
      ]);
      container.append(runCard);
    }

    if (availableRollback && !isRunning) {
      const rollbackParts = [];
      if (availableRollback.applyDefaultModel) rollbackParts.push(`默认模型 → ${availableRollback.defaultModel}`);
      if (availableRollback.applyAgentPool) {
        const rbPool = availableRollback.agentPool || {};
        const rbCount = Array.isArray(rbPool.entries) ? rbPool.entries.length : 0;
        rollbackParts.push(rbPool.timeoutOnly
          ? "子代理运行上限 → 恢复套用前设置"
          : (rbPool.poolVersion === 2 ? `子代理模型池 → ${rbCount} 个候选` : `子助手模型 → ${rbCount} 个`));
      }
      if (availableRollback.applyRules) rollbackParts.push(`工具权限 → ${availableRollback.dangerousCommandGuard ? "拦截开" : "拦截关"} / ${availableRollback.rules.length} 条`);
      if (rollbackParts.length > 0) {
        container.append(
          el(doc, "div", { class: "pf-banner is-warn", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: `已备份切换前的设置（${formatDateTime(availableRollback.capturedAt)}）` }),
            ]),
            el(doc, "p", { class: "pf-banner-msg", text: rollbackParts.join("；") }),
            state.confirmRollback
              ? el(doc, "div", { class: "pf-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs is-danger",
                  text: "确认撤销这次切换",
                  onClick: () => void executeProfileApply(profile.id, { rollbackTarget: availableRollback }),
                }),
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs",
                  text: "取消",
                  onClick: () => {
                    state.confirmRollback = false;
                    notifyUI();
                  },
                }),
              ])
              : el(doc, "div", { class: "pf-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs",
                  text: "撤销这次切换",
                  onClick: () => {
                    state.confirmRollback = true;
                    notifyUI();
                  },
                }),
              ]),
          ]),
        );
      }
    }

    if (diff) {
      const currentPool = state.previewSnapshot?.profileId === profile.id
        ? {
          poolVersion: state.previewSnapshot.poolVersion,
          entries: state.previewSnapshot.poolEntries,
          providers: state.previewSnapshot.poolProviders,
          followMain: state.previewSnapshot.poolFollowMain,
          rule: state.previewSnapshot.poolRule,
          defaultModel: state.previewSnapshot.poolDefaultModel,
          timeoutMs: state.previewSnapshot.poolTimeoutMs,
          maxStepsPerTurn: state.previewSnapshot.poolMaxStepsPerTurn,
        }
        : (state.live?.pool ?? {});
      container.append(...renderDomainDiffs(doc, diff, { profile, currentPool }));
    }

    const validationErrors = validateProfile(profile);
    if (validationErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "预设存在无效字段，暂不可套用" }),
          ...validationErrors.map(msg => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` })),
        ]),
      );
    }

    const canApply = Boolean(diff) && !isRunning && !state.liveLoading && !state.liveError && validationErrors.length === 0;
    footer.append(
      el(doc, "button", {
        type: "button",
        class: "pf-btn",
        disabled: isRunning,
        text: "编辑预设",
        onClick: () => openEditEditor(profile.id),
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        disabled: !canApply,
        text: isRunning
          ? "正在安全套用…"
          : (diff && !diff.hasChanges ? "再次确认套用" : "确认套用预设"),
        onClick: () => void executeProfileApply(profile.id, { retryFailedOnly: false }),
      }),
    );
  }

  return { renderInspectView };
}
