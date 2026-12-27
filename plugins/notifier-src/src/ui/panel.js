import PANEL_CSS from "../styles/notifier.css";
import { EVENT_TYPES } from "../model/events.js";
import { isWithinDndWindow, nextDndBoundary } from "../model/filter.js";
import { el, createSvg, observeHostTheme, ICONS } from "./dom.js";
import { createChannelPane } from "./channels.js";
import { createSoundsPane } from "./sounds.js";
import { createAuditPane } from "./audit.js";

export function createPanel(ctx, {
  state, bump, surfaces, channelActions, testSingleChannel, testAllEnabledChannels, clearAuditLog,
  refreshVaultStatus, setNotice, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio, stopSound,
  updateEventRule, saveFilterDraft, openPanel,
}) {
  return function renderSurface(container, { surface = "right-panel" } = {}) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.className = "ekdp-notifier-host";
    host.style.cssText = surface === "settings"
      ? "display:flex;flex-direction:column;width:100%;min-height:460px;"
      : "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%;";
    container.replaceChildren(host);

    host.classList.add("ekdp-notifier-host");
    const styleEl = doc.createElement("style");
    styleEl.textContent = PANEL_CSS;

    const shell = el(doc, "div", { class: `nt-shell ekdp-p-root ${surface === "settings" ? "is-settings" : ""}` });
    const headSlot = el(doc, "div", { class: "nt-head" });
    const tabsSlot = el(doc, "div", { class: "nt-tabs", role: "tablist", "aria-label": "推送与提示音分区" });
    const noticeWrap = el(doc, "div", { class: "nt-notice-wrap", hidden: true });
    const bodyEl = el(doc, "div", { class: "nt-body" });

    const channelsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel" });
    const rulesPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const soundsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const logsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });

    bodyEl.append(channelsPane, rulesPane, soundsPane, logsPane);
    shell.append(headSlot, tabsSlot, noticeWrap, bodyEl);
    host.append(styleEl, shell);

    const stopTheme = observeHostTheme(ctx, host);

    const renderedVersions = {
      header: -1,
      notice: -1,
      tabs: -1,
      channels: -1,
      vault: -1,
      rules: -1,
      sounds: -1,
      logs: -1,
    };

    const headerStatus = el(doc, "span", { class: "nt-pill", role: "status" });
    const testLabel = el(doc, "span", { text: "测试推送" });
    const testButton = el(doc, "button", { type: "button", class: "nt-btn is-xs", onClick: () => void testAllEnabledChannels() }, [
      createSvg(doc, ICONS.send, 12), testLabel,
    ]);
    headSlot.append(el(doc, "div", { class: "nt-head-left" }, [
      el(doc, "span", { class: "nt-head-icon" }, [createSvg(doc, ICONS.bell, 16)]),
      el(doc, "div", { class: "nt-title-wrap" }, [
        el(doc, "div", { class: "nt-title-row" }, [el(doc, "h2", { class: "nt-title", text: "消息推送与提示音" }), headerStatus]),
        el(doc, "span", { class: "nt-sub", text: "需要你批准或任务结束时提醒你" }),
      ]),
    ]), testButton);

    let rulesDndStatus;
    let dndTimer;
    let unmounted = false;
    let visible = container.hidden !== true;
    function renderHeader() {
      const { channels, filters } = state.config;
      const enabledCount = channels.filter(channel => channel.enabled).length;
      const inDnd = filters.dndEnabled && isWithinDndWindow(new Date(Date.now()), filters.dndStart, filters.dndEnd);
      const quiet = `静默时段中（${filters.dndStart}–${filters.dndEnd}）`;
      const channelStatus = enabledCount ? `已启用 ${enabledCount} 渠道` : "未启用渠道";
      headerStatus.className = `nt-pill ${inDnd ? "is-warn" : enabledCount ? "is-ok" : ""}`;
      headerStatus.textContent = [inDnd ? quiet : channelStatus, state.sending > 0 ? `发送中 ${state.sending}` : ""].filter(Boolean).join(" · ");
      if (rulesDndStatus) rulesDndStatus.hidden = !inDnd;
      testButton.disabled = state.testingAll || enabledCount === 0;
      testLabel.textContent = state.testingAll ? "测试中…" : "测试推送";
    }

    function scheduleDndRefresh() {
      clearTimeout(dndTimer);
      dndTimer = undefined;
      const { dndEnabled, dndStart, dndEnd } = state.config.filters;
      if (unmounted || !visible || container.hidden || doc.visibilityState === "hidden" || !dndEnabled) return;
      const now = Date.now();
      const next = nextDndBoundary(now, dndStart, dndEnd);
      if (next > now) dndTimer = setTimeout(() => {
        renderHeader();
        scheduleDndRefresh();
      }, next - now);
    }

    function onVisibilityChanged() {
      renderHeader();
      scheduleDndRefresh();
      if (visible && doc.visibilityState !== "hidden") void refreshVaultStatus();
    }

    function renderNotice() {
      if (!state.notice) {
        noticeWrap.hidden = true;
        noticeWrap.replaceChildren();
        return;
      }
      noticeWrap.hidden = false;
      const toneClass = state.notice.tone === "error"
        ? "is-error"
        : (state.notice.tone === "warn" ? "is-warn" : "is-ok");
      noticeWrap.replaceChildren(
        el(doc, "div", {
          class: `nt-notice ${toneClass}`,
          role: state.notice.tone === "error" ? "alert" : "status",
        }, [
          el(doc, "span", { text: state.notice.text }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-ghost is-xs",
            text: "关闭",
            onClick: () => setNotice("", ""),
          }),
        ]),
      );
    }

    function renderTabs() {
      const defs = [
        { id: "channels", label: "渠道", count: state.config.channels.length },
        { id: "rules", label: "规则", count: null },
        { id: "sounds", label: "提示音", count: state.blobs.items.length },
        { id: "logs", label: "日志", count: state.auditLog.length },
      ];
      tabsSlot.replaceChildren(
        ...defs.map(tab => el(doc, "button", {
          type: "button",
          class: "nt-tab",
          role: "tab",
          "aria-selected": state.activeTab === tab.id ? "true" : "false",
          onClick: () => {
            if (state.activeTab === tab.id) return;
            state.activeTab = tab.id;
            bump("tabs");
          },
        }, [
          tab.label,
          tab.count !== null ? el(doc, "span", { class: "nt-tab-count", text: String(tab.count) }) : null,
        ])),
      );
      channelsPane.hidden = state.activeTab !== "channels";
      rulesPane.hidden = state.activeTab !== "rules";
      soundsPane.hidden = state.activeTab !== "sounds";
      logsPane.hidden = state.activeTab !== "logs";
    }
    function filterField(draft, key, label, type, attrs = {}) {
      return el(doc, "label", { class: "nt-field" }, [
        el(doc, "span", { class: "nt-label", text: label }),
        el(doc, "input", { ...attrs, type, class: "nt-input", value: String(draft[key]),
          onInput: event => { draft[key] = event.target.value; } }),
      ]);
    }

    function renderRulesPane() {
      if (!state.filterDraft) {
        state.filterDraft = { ...state.config.filters };
      }
      const fDraft = state.filterDraft;
      rulesDndStatus = el(doc, "span", { class: "nt-pill is-warn", text: "当前生效", hidden: true });

      const eventCards = EVENT_TYPES.map(ev => {
        const rule = state.config.events[ev.id] || { webhook: true, sound: true, soundId: ev.defaultSound };
        return el(doc, "div", { class: "nt-card" }, [
          el(doc, "div", { class: "nt-card-top" }, [
            el(doc, "div", { class: "nt-card-title-row" }, [
              el(doc, "span", { class: "nt-card-title", text: ev.label }),
              ev.urgent ? el(doc, "span", { class: "nt-pill is-warn", text: "高优" }) : null,
            ]),
          ]),
          el(doc, "p", { class: "nt-hint", text: ev.desc }),
          el(doc, "div", { class: "nt-event-controls" }, [
            el(doc, "label", { class: "nt-switch nt-setting-row" }, [
              el(doc, "span", { class: "nt-setting-label", text: "发手机/群通知" }),
              el(doc, "input", {
                type: "checkbox",
                role: "switch",
                class: "ekdp-p-switch",
                checked: rule.webhook,
                onChange: e => { void updateEventRule(ev.id, { webhook: e.target.checked }); },
              }),
            ]),
            el(doc, "label", { class: "nt-switch nt-setting-row" }, [
              el(doc, "span", { class: "nt-setting-label", text: "播放提示音" }),
              el(doc, "input", {
                type: "checkbox",
                role: "switch",
                class: "ekdp-p-switch",
                checked: rule.sound,
                onChange: e => { void updateEventRule(ev.id, { sound: e.target.checked }); },
              }),
            ]),
          ]),
          el(doc, "div", { class: "nt-sound-pick" }, [
            el(doc, "select", {
              class: "nt-select",
              "aria-label": `${ev.label} 绑定提示音`,
              disabled: !rule.sound,
              value: rule.soundId,
              onChange: e => { void updateEventRule(ev.id, { soundId: e.target.value }); },
            }, buildSoundOptions(doc, rule.soundId)),
            el(doc, "button", {
              type: "button",
              class: "nt-btn is-xs",
              disabled: !rule.sound || rule.soundId === "none",
              onClick: () => { void previewSound(rule.soundId); },
            }, [createSvg(doc, ICONS.play, 11), "试听"]),
          ]),
        ]);
      });

      const filterCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "防刷屏设置" }),
        ]),
        el(doc, "div", { class: "nt-grid2 nt-setting-rows" }, [
          filterField(fDraft, "minTurnDurationSec", "回合完成最小耗时（秒）", "number", { min: "0", max: "3600" }),
          filterField(fDraft, "cooldownSec", "同会话同事件冷却（秒）", "number", { min: "0", max: "3600" }),
        ]),
        el(doc, "p", { class: "nt-hint", text: "短于最小耗时的普通问答不会触发「长任务回合完成」；冷却限制同一会话的完成、报错和恢复提醒。每项待审批交互都会提醒。" }),
      ]);

      const dndCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-card-top" }, [
          el(doc, "div", { class: "nt-card-title-row" }, [
            createSvg(doc, ICONS.moon, 14),
            el(doc, "h3", { class: "nt-sec-title", text: "静默时段（免打扰）" }),
            rulesDndStatus,
          ]),
          el(doc, "label", { class: "nt-switch" }, [
            el(doc, "span", { class: "nt-switch-text", text: fDraft.dndEnabled ? "已开启" : "已关闭" }),
            el(doc, "input", {
              type: "checkbox",
              role: "switch",
              class: "ekdp-p-switch",
              checked: fDraft.dndEnabled,
              onChange: e => { fDraft.dndEnabled = e.target.checked; bump("rules"); },
            }),
          ]),
        ]),
        el(doc, "div", { class: "nt-grid2 nt-setting-rows" }, [
          filterField(fDraft, "dndStart", "开始时间", "time", { disabled: !fDraft.dndEnabled }),
          filterField(fDraft, "dndEnd", "结束时间（支持跨午夜）", "time", { disabled: !fDraft.dndEnabled }),
        ]),
        el(doc, "label", { class: "nt-check-row" }, [
          el(doc, "input", {
            type: "checkbox",
            checked: fDraft.dndAllowUrgent,
            disabled: !fDraft.dndEnabled,
            onChange: e => { fDraft.dndAllowUrgent = e.target.checked; },
          }),
          "静默期内仅跳过普通完成/恢复通知，仍放行审批与报错",
        ]),
        state.filterFormError
          ? el(doc, "div", { class: "nt-test-res is-error", role: "alert", text: state.filterFormError })
          : null,
        el(doc, "div", { class: "nt-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary",
            text: "保存过滤与静默规则",
            onClick: () => { void saveFilterDraft(); },
          }),
        ]),
      ]);

      rulesPane.replaceChildren(
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "哪些情况需要提醒" }),
          el(doc, "span", { class: "nt-sec-sub", text: "4 类提醒场景" }),
        ]),
        ...eventCards,
        filterCard,
        dndCard,
      );
    }
    const { renderChannelsPane, syncVault, discardEditor } = createChannelPane({ doc, state, channelsPane, actions: channelActions, testSingleChannel, openPanel, previewSound, bump });
    const { buildSoundOptions, renderSoundsPane } = createSoundsPane({ doc, state, soundsPane, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio });
    const { renderLogsPane } = createAuditPane({ doc, state, logsPane, clearAuditLog });

    function sync() {
      if (renderedVersions.header !== state.versions.header) {
        renderedVersions.header = state.versions.header;
        renderHeader();
        scheduleDndRefresh();
      }
      if (renderedVersions.notice !== state.versions.notice) {
        renderedVersions.notice = state.versions.notice;
        renderNotice();
      }
      if (renderedVersions.tabs !== state.versions.tabs) {
        renderedVersions.tabs = state.versions.tabs;
        renderTabs();
      }
      if (renderedVersions.channels !== state.versions.channels) {
        renderedVersions.channels = state.versions.channels;
        renderChannelsPane();
      }
      if (renderedVersions.vault !== state.versions.vault) {
        renderedVersions.vault = state.versions.vault;
        syncVault();
      }
      if (renderedVersions.rules !== state.versions.rules) {
        renderedVersions.rules = state.versions.rules;
        renderRulesPane();
        renderHeader();
      }
      if (renderedVersions.sounds !== state.versions.sounds) {
        renderedVersions.sounds = state.versions.sounds;
        renderSoundsPane();
      }
      if (renderedVersions.logs !== state.versions.logs) {
        renderedVersions.logs = state.versions.logs;
        renderLogsPane();
      }
    }

    let observer;
    doc.addEventListener?.("visibilitychange", onVisibilityChanged);
    if (surface === "right-panel" && typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(([entry]) => {
        if (unmounted || visible === entry.isIntersecting) return;
        visible = entry.isIntersecting;
        onVisibilityChanged();
      });
      observer.observe(host);
    }
    const surfaceEntry = {
      sync,
      cleanup() {
        if (unmounted) return;
        unmounted = true;
        observer?.disconnect();
        doc.removeEventListener?.("visibilitychange", onVisibilityChanged);
        clearTimeout(dndTimer);
        surfaces.delete(surfaceEntry);
        if (discardEditor()) channelActions.cancelEditChannel();
        stopSound();
        stopTheme();
        host.remove();
      },
    };
    surfaces.add(surfaceEntry);
    sync();
    if (visible && doc.visibilityState !== "hidden") void refreshVaultStatus();

    return () => surfaceEntry.cleanup();
  }

}
