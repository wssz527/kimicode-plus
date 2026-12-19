import { el, svgIcon, applyThemeToElement } from './dom.js';
import { KEY_ICON_PATH, SHIELD_ICON_PATH, CLOSE_ICON_PATH, REFRESH_ICON_PATH } from './icons.js';
import { EXPIRING_SOON_MS, formatRemaining, formatClock } from '../state/expiry.js';
import { PRESETS, PRESET_ORDER, DURATION_OPTIONS, sanitizeCustomPrefixes } from '../model/policy.js';
import { isAbsolutePath, isRootPath, normalizePath, isWindowsPath } from '../model/path.js';
import { renderAuditSection } from './audit.js';
import { shortWorkdir } from './toolbar.js';

export function createPanel({ ctx, state, styleRegistry, themedRoots, countdownViews, panelRenderers,
  isDisposed, storageStatus, storeUncertain, issueInProgress, getActivePass, revokePass, sessionMetaCache,
  issuePassForCurrentSession, notifyPanels, persistFormPrefs, passes, fetchSessionMeta, checkSessionApprovals,
  pendingRevocations, syncRevocation, notifyAllUI, clearAuditLog }) {
  function renderActiveHero(doc, pass, nowMs) {
    const remainingMs = Math.max(0, pass.expiresAt - nowMs);
    const totalMs = Math.max(1000, pass.expiresAt - pass.issuedAt);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isExpiring = remainingMs <= EXPIRING_SOON_MS;

    const autoRuleTags = [];
    const manualRuleTags = [];
    for (const pid of pass.presets) {
      const preset = PRESETS[pid];
      if (!preset) continue;
      if (preset.requiresConfirmation) {
        manualRuleTags.push(el(doc, "span", {
          class: "ekdp-ps-tag is-warning",
          "data-ekdp-pass-manual-rule": pid,
          text: `${preset.label}（不自动放行）`,
        }));
      } else {
        autoRuleTags.push(el(doc, "span", {
          class: "ekdp-ps-tag is-success",
          "data-ekdp-pass-auto-rule": pid,
          text: preset.label,
        }));
      }
    }
    for (const prefix of pass.customPrefixes) {
      autoRuleTags.push(el(doc, "span", {
        class: "ekdp-ps-tag is-mono is-accent",
        "data-ekdp-pass-auto-rule": "custom",
        text: prefix,
      }));
    }
    if (!autoRuleTags.length) {
      autoRuleTags.push(el(doc, "span", { class: "ekdp-ps-tag", text: "无自动放行规则" }));
    }

    return el(doc, "section", {
      class: `ekdp-ps-hero${isExpiring ? " is-expiring" : ""}`,
      "data-ekdp-pass-hero": "true",
    }, [
      el(doc, "div", { class: "ekdp-ps-hero-top" }, [
        el(doc, "div", { class: "ekdp-ps-hero-clock-wrap" }, [
          el(doc, "div", { class: "ekdp-ps-hero-badge-row" }, [
            el(doc, "span", {
              class: `ekdp-ps-tag ${isExpiring ? "is-warning" : "is-success"}`,
              "data-ekdp-pass-hero-badge": "true",
              text: isExpiring ? "即将到期" : "当前会话生效中",
            }),
            el(doc, "span", {
              class: "ekdp-ps-tag",
              text: `${pass.durationMinutes} 分钟`,
            }),
          ]),
          el(doc, "div", {
            class: "ekdp-ps-hero-timer",
            "data-ekdp-pass-hero-timer": "true",
            text: formatRemaining(remainingMs),
          }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-btn is-danger",
          onClick: () => void revokePass(pass.sessionId),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13), "立即关闭"]),
      ]),
      el(doc, "div", { class: "ekdp-ps-progress-track", "data-ekdp-pass-progress-track": "true", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) }, [
        el(doc, "div", {
          class: "ekdp-ps-progress-fill",
          "data-ekdp-pass-progress": "true",
          style: `width: ${pct.toFixed(1)}%`,
        }),
      ]),
      el(doc, "div", { class: "ekdp-ps-hero-stats" }, [
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "已自动放行" }),
          el(doc, "span", { class: "ekdp-ps-stat-value is-success", "data-ekdp-pass-approved": "true", text: `${pass.approvedCount} 次` }),
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "安全拦截" }),
          el(doc, "span", { class: `ekdp-ps-stat-value${pass.blockedCount > 0 ? " is-warning" : ""}`, "data-ekdp-pass-blocked": "true", text: `${pass.blockedCount} 次` }),
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "到期作废" }),
          el(doc, "span", { class: "ekdp-ps-stat-value", text: formatClock(pass.expiresAt) }),
        ]),
      ]),
      el(doc, "div", { class: "ekdp-ps-session-card" }, [
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定会话" }),
          el(doc, "span", { class: "ekdp-ps-meta-val", title: `${pass.sessionTitle} (${pass.sessionId})`, text: pass.sessionTitle }),
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定目录" }),
          el(doc, "span", { class: "ekdp-ps-meta-val is-mono", title: pass.cwd, text: pass.cwd }),
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "生效规则" }),
          el(doc, "div", { class: "ekdp-ps-tags", "data-ekdp-pass-active-rules": "true" }, autoRuleTags),
        ]),
        ...(manualRuleTags.length > 0 ? [
          el(doc, "div", { class: "ekdp-ps-meta-row" }, [
            el(doc, "span", { class: "ekdp-ps-meta-label", text: "仍需手动确认" }),
            el(doc, "div", { class: "ekdp-ps-tags", "data-ekdp-pass-manual-rules": "true" }, manualRuleTags),
          ]),
        ] : []),
      ]),
      el(doc, "div", { class: "ekdp-ps-scope-box" }, [
        el(doc, "span", { class: "ekdp-ps-scope-icon" }, [svgIcon(doc, SHIELD_ICON_PATH, 14)]),
        el(doc, "div", {}, [
          "仅对当前会话有效，到期自动失效，不修改全局配置。Shell 链式/管道/重定向、高危命令、写文件工具及越界路径一律硬熔断并交回人工审批。",
        ]),
      ]),
    ]);
  }

  function renderIssueForm(doc, sessionId) {
    const sessionLabel = el(doc, "span", { class: "ekdp-ps-meta-val" });
    const cwdLabel = el(doc, "span", { class: "ekdp-ps-meta-val is-mono" });
    const feedback = el(doc, "p", { class: "ekdp-ps-hint", role: "status" });
    const scope = el(doc, "p", { class: "ekdp-ps-hint" });
    let debounceTimer = null;
    let editing = false;
    const customTextarea = el(doc, "textarea", {
      class: "ekdp-ps-textarea", rows: "3", value: state.form.customText,
      placeholder: "每行一条，例如 rg -n 或 git --no-pager remote -v",
      "aria-label": "自定义安全命令前缀",
      onInput: event => {
        state.form.customText = event.target.value;
        editing = true;
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          editing = false;
          const cwd = sessionMetaCache.get(sessionId)?.cwd || "";
          state.form.customCheck = sanitizeCustomPrefixes(state.form.customText, cwd ? { windows: isWindowsPath(cwd) } : {});
          void persistFormPrefs();
          notifyPanels();
        }, 240);
        update();
      },
    });
    const presets = PRESET_ORDER.map(id => {
      const preset = PRESETS[id];
      const manualOnly = Boolean(preset.requiresConfirmation);
      const input = el(doc, "input", { type: "checkbox", onChange: event => {
        if (event.target.checked) state.form.presets.add(id);
        else state.form.presets.delete(id);
        void persistFormPrefs();
        notifyPanels();
      } });
      const label = el(doc, "label", {
        class: `ekdp-ps-preset-item${manualOnly ? " is-manual-only" : ""}`,
        "data-ekdp-pass-preset": id,
        ...(manualOnly ? { "data-ekdp-pass-manual-only": "true" } : {}),
      }, [input,
        el(doc, "div", { class: "ekdp-ps-preset-body" }, [
          el(doc, "div", { class: "ekdp-ps-preset-top" }, [
            el(doc, "span", { class: "ekdp-ps-preset-name", text: preset.label }),
            ...(manualOnly
              ? [el(doc, "span", { class: "ekdp-ps-tag is-warning", text: "仅作范围记录 · 不会自动放行" })]
              : [el(doc, "span", { class: "ekdp-ps-tag is-success", text: "自动放行" })]),
          ]),
          el(doc, "span", { class: "ekdp-ps-preset-desc", text: preset.summary }),
        ]),
      ]);
      return { id, manualOnly, input, label };
    });
    const autoPresetNodes = presets.filter(item => !item.manualOnly).map(item => item.label);
    const manualPresetNodes = presets.filter(item => item.manualOnly).map(item => item.label);
    const durations = DURATION_OPTIONS.map(mins => ({ mins, button: el(doc, "button", {
      type: "button", class: "ekdp-ps-dur-btn", text: `${mins} 分钟`, onClick: () => {
        state.form.durationMinutes = mins;
        void persistFormPrefs();
        notifyPanels();
      },
    }) }));
    const issueLabel = el(doc, "span", {});
    const issue = el(doc, "button", { type: "button", class: "ekdp-ps-btn is-primary",
      "data-ekdp-pass-issue-btn": "true", onClick: () => void issuePassForCurrentSession(),
    }, [svgIcon(doc, KEY_ICON_PATH, 14), issueLabel]);
    const row = (label, value) => el(doc, "div", { class: "ekdp-ps-meta-row" }, [el(doc, "span", { class: "ekdp-ps-meta-label", text: label }), value]);
    const node = el(doc, "section", { class: "ekdp-ps-section" }, [
      el(doc, "p", { class: "ekdp-ps-hint", text: "在这个会话和目录内，选几类操作临时免点允许。当前没有生效中的通行证。" }),
      el(doc, "div", { class: "ekdp-ps-session-card" }, [row("当前会话", sessionLabel), row("绑定目录", cwdLabel)]),
      el(doc, "div", { class: "ekdp-ps-card", "data-ekdp-pass-form": "true" }, [
        el(doc, "p", { class: "ekdp-ps-field-label", text: "可自动放行（只读范围）" }),
        el(doc, "div", { class: "ekdp-ps-preset-list", "data-ekdp-pass-auto-presets": "true" }, autoPresetNodes),
        el(doc, "p", { class: "ekdp-ps-field-label", text: "仅作范围记录 · 仍需逐次确认（不会自动放行）" }),
        el(doc, "div", { class: "ekdp-ps-preset-list", "data-ekdp-pass-manual-presets": "true" }, manualPresetNodes),
        el(doc, "p", { class: "ekdp-ps-field-label", text: "自定义只读前缀（可选）" }), customTextarea, feedback,
        el(doc, "p", { class: "ekdp-ps-field-label", text: "通行证有效期" }),
        el(doc, "div", { class: "ekdp-ps-dur-grid" }, durations.map(duration => duration.button)), scope, issue,
      ]),
    ]);
    function update() {
      const meta = sessionMetaCache.get(sessionId);
      sessionLabel.textContent = meta?.title || (sessionId ? `会话 ${sessionId.slice(0, 8)}` : "未选中会话");
      cwdLabel.textContent = meta?.cwd || (state.loadingSession ? "读取中…" : "未检测到工作目录");
      cwdLabel.title = meta?.cwd || "";
      for (const { id, input, label } of presets) {
        input.checked = state.form.presets.has(id);
        label.classList.toggle("is-checked", input.checked);
      }
      for (const { mins, button } of durations) {
        const selected = mins === state.form.durationMinutes;
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      }
      const { valid, rejected } = state.form.customCheck;
      const readonly = state.form.presets.has("readonly");
      const hasScope = readonly || valid.length > 0;
      const busy = issueInProgress.has(sessionId);
      const error = rejected.map(({ line, reason }) => `「${line}」${reason}`).slice(0, 3).join("；");
      feedback.textContent = editing ? "检查自定义规则…" : error || (valid.length ? `已识别 ${valid.length} 条只读规则` : "");
      feedback.classList.toggle("is-danger", !editing && Boolean(error));
      issue.disabled = storageStatus() !== "ready" || editing || busy || !hasScope || !sessionId || !isAbsolutePath(meta?.cwd) || isRootPath(normalizePath(meta?.cwd));
      issueLabel.textContent = busy ? "签发中…" : `开启临时免确认（${state.form.durationMinutes} 分钟）`;
      scope.textContent = [readonly && "文件查看、代码搜索和 Git 只读查询", valid.length && `自定义 ${valid.length} 条只读前缀`,
        "测试和构建可能执行项目脚本，仍需逐次确认。"].filter(Boolean).join(" · ");
    }
    return { node, update, dispose: () => clearTimeout(debounceTimer) };
  }

  function renderPanelSurface(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);
    const root = doc.createElement("div");
    root.className = "ekdp-ps-root ekdp-p-root";
    applyThemeToElement(root, ctx.ui?.theme?.());
    element.replaceChildren(root);
    themedRoots.add(root);

    const heading = el(doc, "div", {});
    const notices = el(doc, "div", {});
    const editor = el(doc, "div", {});
    const audit = el(doc, "div", {});
    root.append(heading, el(doc, "div", { class: "ekdp-ps-body" }, [notices, editor, audit]));
    let form;
    let auditLog;
    let auditFilter;
    let auditSession;
    let viewId;
    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const activePass = getActivePass(sid, now);
      const meta = sid ? sessionMetaCache.get(sid) : null;
      const isExpiring = activePass ? (activePass.expiresAt - now <= EXPIRING_SOON_MS) : false;

      const subtitle = activePass
        ? `${activePass.sessionTitle} · ${shortWorkdir(activePass.cwd)}`
        : (meta ? `${meta.title}${meta.cwd ? ` · ${shortWorkdir(meta.cwd)}` : ""}` : (sid ? `会话 ${sid.slice(0, 8)}` : "未选中会话"));

      const head = el(doc, "header", { class: "ekdp-ps-head" }, [
        el(doc, "div", { class: "ekdp-ps-head-left" }, [
          el(doc, "span", {
            class: `ekdp-ps-head-icon${activePass ? (isExpiring ? " is-expiring" : " is-active") : ""}`,
          }, [svgIcon(doc, KEY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ps-head-text" }, [
            el(doc, "h2", { class: "ekdp-ps-title", text: "临时免确认" }),
            el(doc, "p", { class: "ekdp-ps-subtitle", title: meta?.cwd || activePass?.cwd || "", text: subtitle }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-icon-btn",
          title: "刷新当前对话信息并检查待确认命令",
          "aria-label": "刷新",
          disabled: !sid || state.loadingSession,
          onClick: () => {
            if (!sid) return;
            void fetchSessionMeta(sid, { silent: false }).then(res => {
              if (!isDisposed() && passes.has(sid)) {
                void checkSessionApprovals(sid, res?.view || null);
              }
            });
          },
        }, [svgIcon(doc, REFRESH_ICON_PATH, 14)]),
      ]);

      const bodyChildren = [];
      for (const pending of pendingRevocations.values()) {
        if (pending.tombstone.sessionId !== sid || !pending.failed) continue;
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: "撤销未写入共享存储" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-btn is-xs is-danger",
              text: "重试同步",
              disabled: pending.syncing,
              onClick: () => {
                void syncRevocation(pending);
                notifyAllUI();
              },
            }),
          ]),
        );
      }
      if (state.notice) {
        bodyChildren.push(
          el(doc, "div", { class: `ekdp-ps-notice is-${state.noticeTone}` }, [
            el(doc, "span", { text: state.notice }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-icon-btn",
              "aria-label": "关闭提示",
              onClick: () => {
                state.notice = "";
                notifyPanels();
              },
            }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
          ]),
        );
      }
      if (state.sessionError) {
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: state.sessionError }),
          ]),
        );
      }

      if (storageStatus() !== "ready" || storeUncertain()) {
        const text = storageStatus() === "unsupported"
          ? `${state.legacyPass ? "发现旧版通行证。" : ""}当前宿主缺少存储 CAS。请升级宿主，审批先在聊天中手动完成。`
          : "共享存储状态未确认，自动放行已暂停。请重试刷新或在聊天中手动审批。";
        bodyChildren.push(el(doc, "div", { class: "ekdp-ps-notice is-danger", role: "status", text }));
      }
      heading.replaceChildren(head);
      notices.replaceChildren(...bodyChildren);
      const nextView = activePass?.passId || `form:${sid}`;
      if (viewId !== nextView) {
        viewId = nextView;
        form?.dispose();
        form = null;
        countdownViews.delete(root);
        if (activePass) {
          const hero = renderActiveHero(doc, activePass, now);
          editor.replaceChildren(hero);
          const timer = hero.querySelector("[data-ekdp-pass-hero-timer]");
          const badge = hero.querySelector("[data-ekdp-pass-hero-badge]");
          const progress = hero.querySelector("[data-ekdp-pass-progress]");
          const track = hero.querySelector("[data-ekdp-pass-progress-track]");
          const approved = hero.querySelector("[data-ekdp-pass-approved]");
          const blocked = hero.querySelector("[data-ekdp-pass-blocked]");
          countdownViews.set(root, (pass, nowMs) => {
            const remaining = Math.max(0, pass.expiresAt - nowMs);
            const expiring = remaining <= EXPIRING_SOON_MS;
            const pct = Math.min(100, remaining / Math.max(1000, pass.expiresAt - pass.issuedAt) * 100);
            if (timer) timer.textContent = formatRemaining(remaining);
            if (progress) progress.style.width = `${pct.toFixed(1)}%`;
            track?.setAttribute("aria-valuenow", String(Math.round(pct)));
            hero.classList.toggle("is-expiring", expiring);
            if (badge) {
              badge.textContent = expiring ? "即将到期" : "当前会话生效中";
              badge.classList.toggle("is-warning", expiring);
              badge.classList.toggle("is-success", !expiring);
            }
            if (approved) approved.textContent = `${pass.approvedCount} 次`;
            if (blocked) {
              blocked.textContent = `${pass.blockedCount} 次`;
              blocked.classList.toggle("is-warning", pass.blockedCount > 0);
            }
          });
        } else {
          form = renderIssueForm(doc, sid);
          editor.replaceChildren(form.node);
        }
      }
      form?.update();
      if (activePass) countdownViews.get(root)?.(activePass, now);
      if (auditLog !== state.auditLog || auditFilter !== state.auditFilter || auditSession !== sid) {
        auditLog = state.auditLog;
        auditFilter = state.auditFilter;
        auditSession = sid;
        audit.replaceChildren(renderAuditSection(doc, { state, clearAuditLog, notifyPanels }));
      }
    };

    panelRenderers.add(draw);
    draw();
    if (state.currentSessionId && !sessionMetaCache.has(state.currentSessionId)) {
      void fetchSessionMeta(state.currentSessionId, { silent: false });
    }

    return () => {
      panelRenderers.delete(draw);
      themedRoots.delete(root);
      countdownViews.delete(root);
      form?.dispose();
      root.remove();
      removeStyle();
    };
  }

  return renderPanelSurface;
}
