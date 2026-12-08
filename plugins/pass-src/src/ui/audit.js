import { el, svgIcon } from './dom.js';
import { KEY_ICON_PATH, CLOSE_ICON_PATH, TRASH_ICON_PATH, CHECK_ICON_PATH, ALERT_ICON_PATH } from './icons.js';
import { formatClock } from '../state/expiry.js';
import { MAX_AUDIT_ENTRIES } from '../services/guard-store.js';

export function renderAuditSection(doc, { state, clearAuditLog, notifyPanels }) {
  const filters = [
    { id: "all", label: "全部" },
    { id: "current", label: "当前会话" },
    { id: "blocked", label: "仅拦截" },
  ];

  const filtered = state.auditLog.filter(item => {
    if (state.auditFilter === "current") {
      return Boolean(state.currentSessionId && item.sessionId === state.currentSessionId);
    }
    if (state.auditFilter === "blocked") {
      return item.outcome === "blocked" || item.outcome === "error";
    }
    return true;
  });

  const outcomeMeta = {
    approved: { label: "已放行", cls: "is-success", icon: CHECK_ICON_PATH },
    blocked: { label: "已拦截", cls: "is-danger", icon: ALERT_ICON_PATH },
    issued: { label: "已开启", cls: "is-accent", icon: KEY_ICON_PATH },
    revoked: { label: "已关闭", cls: "", icon: CLOSE_ICON_PATH },
    expired: { label: "已到期", cls: "", icon: CLOSE_ICON_PATH },
    error: { label: "提交失败", cls: "is-warning", icon: ALERT_ICON_PATH },
  };

  const listBody = filtered.length === 0
    ? el(doc, "div", {
        class: "ekdp-ps-empty",
        text: state.auditLog.length === 0
          ? "还没有自动放行记录。开启临时免确认后，每次自动放行和拦截的命令都会实时记在这里（保留最近 50 条）。"
          : "当前筛选条件下没有记录。",
      })
    : el(doc, "div", { class: "ekdp-ps-audit-list" }, filtered.map(entry => {
        const meta = outcomeMeta[entry.outcome] || outcomeMeta.blocked;
        const badges = [
          el(doc, "span", { class: `ekdp-ps-tag ${meta.cls}`.trim(), text: meta.label }),
        ];
        if (entry.toolName) {
          badges.push(el(doc, "span", { class: "ekdp-ps-tag is-mono", text: entry.toolName }));
        }
        if (state.auditFilter !== "current" && entry.sessionTitle) {
          badges.push(el(doc, "span", { class: "ekdp-ps-tag", text: entry.sessionTitle }));
        }

        const rows = [
          el(doc, "div", { class: "ekdp-ps-audit-top" }, [
            el(doc, "div", { class: "ekdp-ps-audit-top-left" }, badges),
            el(doc, "span", { class: "ekdp-ps-audit-time", text: formatClock(entry.at) }),
          ]),
        ];
        if (entry.command) {
          rows.push(el(doc, "pre", { class: "ekdp-ps-audit-cmd", text: entry.command }));
        }
        if (entry.reason) {
          rows.push(el(doc, "p", { class: "ekdp-ps-audit-reason", text: entry.reason }));
        }
        return el(doc, "article", { class: `ekdp-ps-audit-item is-${entry.outcome}` }, rows);
      }));

  return el(doc, "section", { class: "ekdp-ps-section" }, [
    el(doc, "div", { class: "ekdp-ps-section-head" }, [
      el(doc, "h3", { class: "ekdp-ps-section-title" }, [
        "自动放行记录",
        el(doc, "span", { class: "ekdp-ps-tag", text: `${state.auditLog.length}/${MAX_AUDIT_ENTRIES}` }),
      ]),
      el(doc, "button", {
        type: "button",
        class: "ekdp-ps-btn is-xs",
        disabled: state.auditLog.length === 0,
        onClick: () => clearAuditLog(),
      }, [svgIcon(doc, TRASH_ICON_PATH, 12), "清空"]),
    ]),
    el(doc, "div", { class: "ekdp-ps-audit-controls" }, [
      el(doc, "div", { class: "ekdp-ps-filter-group" }, filters.map(f =>
        el(doc, "button", {
          type: "button",
          class: `ekdp-ps-filter-btn${state.auditFilter === f.id ? " is-active" : ""}`,
          "aria-pressed": String(state.auditFilter === f.id),
          text: f.label,
          onClick: () => {
            state.auditFilter = f.id;
            notifyPanels();
          },
        }),
      )),
    ]),
    listBody,
  ]);
}

