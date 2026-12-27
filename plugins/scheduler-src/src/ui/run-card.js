import { RUN_STATUS_LABELS, FAILURE_KIND_LABELS, TRIGGER_LABELS } from '../model/schedule-rule.js';
import { el, formatDateTime } from './dom.js';

const openingRunsByState = new WeakMap();
const getOpeningRuns = state => openingRunsByState.get(state) || openingRunsByState.set(state, new Set()).get(state);
const formatErr = err => (err instanceof Error ? err.message : typeof err === "string" ? err : typeof err?.message === "string" ? err.message : "").trim();
const getFailure = res => res === false ? "返回失败" : res && typeof res === "object" && (res.ok === false || res.success === false || res.error) ? (formatErr(res.error) || formatErr(res) || "返回失败") : "";
const openErr = (err, unread) => `无法打开会话${err ? `（${err}）` : ""}${unread ? "，已保留未读状态" : ""}，请查看运行记录。`;
const markReadErr = err => `会话已打开，但标记已读失败${err ? `（${err}）` : ""}，未读状态可能尚未更新，请查看运行记录。`;

export function renderRunCard(doc, run, { ctx, state, refreshAll, notify, closeMainArea }) {
  const statusLabel = RUN_STATUS_LABELS[run.status] || run.status;
  let pillClass = "sched-pill";
  if (run.status === "completed") pillClass += " ok";
  else if (run.status === "awaiting_approval") pillClass += " warn";
  else if (run.status === "failed") pillClass += " danger";
  else if (run.status === "skipped" && (run.failureKind === "quota_insufficient" || run.failureKind === "concurrency_limit" || run.failureKind === "busy_timeout")) pillClass += " warn";
  else if (run.status === "running" || run.status === "queued") pillClass += " accent";

  const failureLabel = run.failureKind ? (FAILURE_KIND_LABELS[run.failureKind] || run.failureKind) : "";
  const failurePill = failureLabel
    ? el(doc, "span", {
        class: `sched-pill ${run.status === "failed" ? "danger" : "warn"}`,
        text: failureLabel,
      })
    : null;
  const archivedPill = run.archived
    ? el(doc, "span", { class: "sched-pill ok", text: "已归档" })
    : null;

  const meta = [
    el(doc, "div", {}, [
      el(doc, "strong", { text: "开始时间：" }),
      formatDateTime(run.startedAt),
      run.finishedAt ? ` → ${formatDateTime(run.finishedAt)}` : "",
    ]),
  ];
  if (run.sessionTitle) {
    meta.push(el(doc, "div", {}, [el(doc, "strong", { text: "会话：" }), run.sessionTitle]));
  }
  if (run.message) {
    meta.push(el(doc, "div", {}, [el(doc, "strong", { text: "说明：" }), run.message]));
  }
  if (run.archiveError) {
    meta.push(el(doc, "div", { class: "sched-meta-warn", text: run.archiveError }));
  }
  if (run.status === "awaiting_approval") {
    meta.push(el(doc, "div", { class: "sched-meta-warn", text: "等待人工批准：请点击「打开会话」前往处理。" }));
  }

  const openingRuns = getOpeningRuns(state);
  const actions = [];
  if (run.sessionId) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn primary",
      text: "打开会话",
      disabled: openingRuns.has(run.id),
      onClick: async (event) => {
        if (openingRuns.has(run.id)) return;
        openingRuns.add(run.id);
        const btn = event?.currentTarget;
        if (btn) btn.disabled = true;
        let errorText = "";
        let opened = false;
        try {
          if (typeof ctx?.sessions?.open !== "function") errorText = openErr("打开功能不可用", run.unread);
          else {
            const fail = getFailure(await ctx.sessions.open(run.sessionId));
            if (fail) errorText = openErr(fail, run.unread);
            else opened = true;
          }
          if (opened && run.unread) {
            try {
              const fail = getFailure(await ctx.core.request("schedule.markRead", { id: run.id, read: true, archive: false }));
              if (fail) errorText = markReadErr(fail);
            } catch (error) {
              errorText = markReadErr(formatErr(error));
            }
          }
          if (opened && !errorText) {
            closeMainArea();
            await refreshAll();
          }
        } catch (error) {
          errorText = opened ? (formatErr(error) || String(error)) : openErr(formatErr(error), run.unread);
        } finally {
          openingRuns.delete(run.id);
          if (btn) btn.disabled = false;
        }
        if (errorText) { state.error = errorText; notify(); }
      },
    }));
  }
  if (run.unread) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn",
      text: "标为已读",
      onClick: async () => {
        try {
          const res = await ctx.core.request("schedule.markRead", { id: run.id, read: true });
          await refreshAll();
          if (res?.archiveError) {
            state.error = res.archiveError;
            notify();
          }
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          notify();
        }
      },
    }));
  }
  if (run.mode === "new_session" && run.sessionId && !run.archived) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn",
      text: "归档会话",
      onClick: async () => {
        try {
          await ctx.core.request("schedule.archiveRun", { id: run.id });
          await refreshAll();
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          notify();
        }
      },
    }));
  }

  const highlighted = Boolean(state.highlightRunId && state.highlightRunId === run.id);
  return el(doc, "div", {
    class: `sched-card${run.unread ? " unread" : ""}${highlighted ? " highlighted" : ""}`,
    "data-ekd-run-id": run.id,
  }, [
    el(doc, "div", { class: "sched-card-top" }, [
      run.unread ? el(doc, "span", { class: "sched-unread-dot", title: "未读" }) : null,
      el(doc, "span", { class: "sched-card-title", text: run.taskName }),
      el(doc, "span", { class: "sched-pill", text: TRIGGER_LABELS[run.triggerKind] || run.triggerKind }),
      el(doc, "span", { class: pillClass, text: statusLabel }),
      failurePill,
      archivedPill,
    ]),
    el(doc, "div", { class: "sched-meta" }, meta),
    actions.length ? el(doc, "div", { class: "sched-actions" }, actions) : null,
  ]);
}

