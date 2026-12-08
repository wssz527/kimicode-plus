import { createIcon, el } from "./dom.js";
import { truncateLine } from "../model/format.js";

export function renderHeader(state, { followActiveSession, openSelectedSessionInHost, fetchSessionList, refreshCurrentSession, switchToSession }) {
    const header = el("header", "ekl-header");

    const topRow = el("div", "ekl-header-top");
    const titleGroup = el("div", "ekl-title-group");
    const iconBox = el("span", "ekl-title-icon");
    iconBox.appendChild(createIcon("ledger", 14));
    titleGroup.appendChild(iconBox);
    titleGroup.appendChild(el("span", "ekl-title", "实测核对"));

    const livePill = el("span", "ekl-live-pill");
    const dot = el("span", `ekl-live-dot${state.loadingSessionData || state.loadingSessions ? " is-loading" : ""}`);
    livePill.appendChild(dot);
    livePill.appendChild(el("span", "", state.loadingSessionData || state.loadingSessions ? "同步中" : "会话记录"));
    titleGroup.appendChild(livePill);
    topRow.appendChild(titleGroup);

    const actions = el("div", "ekl-header-actions");

    const followBtn = el("button", "ekl-btn ekl-btn--icon");
    followBtn.type = "button";
    followBtn.title = "跟随当前活跃会话";
    followBtn.setAttribute("aria-label", "跟随当前活跃会话");
    followBtn.appendChild(createIcon("target", 14));
    followBtn.addEventListener("click", () => { void followActiveSession(); });
    actions.appendChild(followBtn);

    const openBtn = el("button", "ekl-btn ekl-btn--icon");
    openBtn.type = "button";
    openBtn.title = "在宿主中定位该会话";
    openBtn.setAttribute("aria-label", "在宿主中定位该会话");
    openBtn.disabled = !state.selectedSessionId;
    openBtn.appendChild(createIcon("open", 14));
    openBtn.addEventListener("click", () => { void openSelectedSessionInHost(); });
    actions.appendChild(openBtn);

    const refreshBtn = el("button", "ekl-btn ekl-btn--icon");
    refreshBtn.type = "button";
    refreshBtn.title = "刷新会话列表与当前记录";
    refreshBtn.setAttribute("aria-label", "刷新");
    refreshBtn.disabled = state.loadingSessionData || state.loadingSessions;
    refreshBtn.appendChild(createIcon("refresh", 14));
    refreshBtn.addEventListener("click", () => {
      void fetchSessionList().then(() => refreshCurrentSession({ preserveHistory: false }));
    });
    actions.appendChild(refreshBtn);

    topRow.appendChild(actions);
    header.appendChild(topRow);

    const sessionRow = el("div", "ekl-session-row");
    const select = el("select", "ekl-select");
    select.setAttribute("aria-label", "选择要核验的会话");

    const optionsList = state.sessions.slice();
    if (state.selectedSessionId && !optionsList.some(s => s.id === state.selectedSessionId)) {
      optionsList.unshift({
        id: state.selectedSessionId,
        title: state.ledger?.session?.title || state.selectedSessionId,
      });
    }

    if (optionsList.length === 0) {
      const opt = el("option", "", state.loadingSessions ? "正在读取会话列表…" : "暂无可用会话");
      opt.value = "";
      select.appendChild(opt);
      select.disabled = true;
    } else {
      for (const s of optionsList) {
        const opt = document.createElement("option");
        opt.value = s.id;
        const isCurrent = s.id === state.activeSessionId;
        const title = String(s.title || s.id).trim();
        opt.textContent = `${isCurrent ? "[当前] " : ""}${truncateLine(title, 48)}`;
        if (s.id === state.selectedSessionId) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener("change", () => {
        void switchToSession(select.value);
      });
    }
    sessionRow.appendChild(select);
    header.appendChild(sessionRow);

    header.appendChild(el("p", "ekl-intro", "点开就知道 AI 刚才说的「我测过了」到底跑了哪些命令、有没有真通过。"));
    const guide = el("details", "ekl-header-guide");
    guide.open = state.guideOpen;
    guide.addEventListener("toggle", () => { state.guideOpen = guide.open; });
    guide.appendChild(el("summary", "", "三种核对结果怎么看？"));
    const examples = [
      ["pass", "证据支持", "对应测试确实跑过，退出码明确为 0。"],
      ["fail", "存在矛盾", "AI 说通过，但对应命令实际失败。"],
      ["warn", "证据不足", "没有回执、只跑了局部测试，或后台和包装器盖住了退出码。"],
    ];
    for (const [tone, label, detail] of examples) {
      const row = el("p", "ekl-guide-example");
      row.appendChild(el("span", `ekl-badge ekl-badge--${tone}`, label));
      row.appendChild(el("span", "", detail));
      guide.appendChild(row);
    }
    header.appendChild(guide);

    if (state.ledger) {
      const metaBar = el("div", "ekl-meta-bar");
      const cwdEl = el("span", "ekl-cwd ekl-mono", state.ledger.session.cwd || `会话 ${state.ledger.session.id}`);
      cwdEl.title = state.ledger.session.cwd || state.ledger.session.id;
      metaBar.appendChild(cwdEl);

      const rightMeta = el("span", "ekl-num", `已扫描 ${state.ledger.messageCount} 条记录 · ${state.historyPages.length || 1} 页`);
      metaBar.appendChild(rightMeta);
      header.appendChild(metaBar);
    }

    return header;
  }

