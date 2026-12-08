import { AUDIT_LIMIT } from "../state/audit.js";
import { EVENT_TYPE_MAP } from "../model/events.js";
import { el, formatDateTime, inlineConfirmation } from "./dom.js";

export function createAuditPane({ doc, state, logsPane, clearAuditLog }) {
    function renderLogsPane() {
      const head = el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "h3", { class: "nt-sec-title", text: `提醒与推送记录（最近 ${AUDIT_LIMIT} 条）` }),
        state.auditLog.length ? inlineConfirmation(doc, { button: "清空记录", prompt: "清空全部提醒记录？", confirm: "确认清空", run: clearAuditLog }) : null,
        state.auditError ? el(doc, "p", { class: "nt-hint", role: "alert", text: state.auditError }) : null,
      ]);

      if (state.auditLog.length === 0) {
        logsPane.replaceChildren(
          head,
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "还没有提醒记录" }),
            el(doc, "p", { text: "点右上角「测试推送」或触发对话提醒后，这里会记录触发时间、目标渠道与发送结果。" }),
          ]),
        );
        return;
      }

      const rows = state.auditLog.map(item => {
        const statusClass = item.status === "ok"
          ? "is-ok"
          : (item.status === "skipped" ? "is-warn" : "is-danger");
        const statusText = item.status === "ok"
          ? "成功"
          : (item.status === "skipped" ? "已跳过" : "失败");
        const evLabel = item.event === "test"
          ? "测试推送"
          : (EVENT_TYPE_MAP[item.event === "approval_pending" ? "approval_needed" : item.event]?.label || item.event);
        const kindLabel = item.kind === "sound"
          ? "播音"
          : (item.kind === "filter" ? "过滤" : "渠道推送");
        return el(doc, "div", { class: "nt-audit-row" }, [
          el(doc, "div", { class: "nt-audit-top" }, [
            el(doc, "div", { class: "nt-audit-tags" }, [
              el(doc, "span", { class: `nt-pill ${statusClass}`, text: statusText }),
              el(doc, "span", { class: "nt-pill", text: kindLabel }),
              el(doc, "span", { class: "nt-pill is-accent", text: evLabel }),
            ]),
            el(doc, "span", { class: "nt-sec-sub", text: `${formatDateTime(item.at)}${item.estimated ? "（估计）" : ""}` }),
          ]),
          el(doc, "div", { class: "nt-audit-target", text: item.target }),
          item.detail ? el(doc, "div", { class: "nt-audit-detail", text: item.detail }) : null,
        ]);
      });

      logsPane.replaceChildren(head, el(doc, "div", { class: "nt-list" }, rows));
    }

  return { renderLogsPane };
}
