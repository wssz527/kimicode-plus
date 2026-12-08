import { validateProfile } from "../model/profile-diff.js";
import { formatTimeout } from "../model/timeout.js";
import { el, createSvg, formatDateTime, ICONS, DECISION_LABELS, SCOPE_LABELS } from "./common.js";

export function createPreview({ state, renderListView, formatModelLabel, notifyUI, evaluateWorkspace,
  executeProfileApply, retryWithLatestBaseline, openEditEditor }) {
  function renderPoolSummaryText(entries, defaultModel, timeoutMs, maxSteps) {
    const parts = [];
    if (!entries || entries.length === 0) {
      parts.push("空池（子代理跟随调用方模型）");
    } else {
      const list = entries.map((e, i) => `${i + 1}. ${e.key}${e.desc && e.desc !== e.key ? ` (${e.desc})` : ""}`).join("，");
      parts.push(`${entries.length} 个模型：${list}`);
      if (defaultModel) parts.push(`默认：${defaultModel}`);
    }
    if (timeoutMs > 0) parts.push(`超时：${formatTimeout(timeoutMs)}`);
    if (maxSteps && maxSteps > 0) parts.push(`单轮上限：${maxSteps} 步`);
    return parts.join(" · ");
  }

  function renderDomainDiffs(doc, { defaultModel, agentPool, rules }) {
    const row = (label, text, mono = false) => el(doc, "div", { class: "pf-diff-row" }, [
      el(doc, "span", { class: "pf-diff-k", text: label }),
      el(doc, "span", { class: mono ? "pf-diff-v pf-mono" : "pf-diff-v", text }),
    ]);
    const hint = text => el(doc, "span", { class: "pf-hint", text });
    const card = (title, domain, disabledHint, contents) => el(doc, "div", { class: "pf-card" }, [
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "h4", { class: "pf-card-title", text: title }),
        el(doc, "span", {
          class: `pf-pill${domain.enabled ? domain.changed ? " is-warn" : " is-ok" : ""}`,
          text: domain.enabled ? domain.changed ? "将修改" : "已一致" : "本预设未启用",
        }),
      ]),
      domain.enabled ? el(doc, "div", { class: "pf-diff-box" }, contents()) : el(doc, "p", { class: "pf-hint", text: disabledHint }),
    ]);
    const poolSummary = phase => renderPoolSummaryText(agentPool[`${phase}Entries`], agentPool[`${phase}Default`],
      agentPool[`${phase}TimeoutMs`], agentPool[`${phase}MaxSteps`]);
    return [
      card("默认模型", defaultModel, "未勾选此项，套用时保持本机默认模型不变。", () => [
        row("本机当前", formatModelLabel(defaultModel.current), true), row("预设目标", formatModelLabel(defaultModel.target), true),
      ]),
      card("子代理模型池与上限", agentPool, "未勾选此项，套用时保持子代理模型池与上限不变。", () => [
        row("本机当前", poolSummary("current")), row("预设目标", poolSummary("target")),
        hint("模型池与超时于下次派生子代理生效；最大步数于下一轮生效。"),
      ]),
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
      if (availableRollback.applyAgentPool) rollbackParts.push(`子助手模型 → ${availableRollback.agentPool.entries.length} 个`);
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

    if (diff) container.append(...renderDomainDiffs(doc, diff));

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
