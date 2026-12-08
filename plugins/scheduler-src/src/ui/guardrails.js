import { el } from './dom.js';

export function createGuardrails(doc, state, ctx, notify, refreshAll) {
  let guardrailsDraft = null;
  let maxConcurrentEdited = false;
  let minQuotaEdited = false;
  let saving = false;
  const edit = () => {
    guardrailsDraft = { maxConcurrent: concurrent.value, minQuotaPercent: quota.value };
    state.prefsNotice = "";
    update();
  };
  const concurrent = el(doc, "input", { type: "number", min: "1", max: "10", class: "sched-input",
    "aria-label": "全局并发上限", onInput: () => { maxConcurrentEdited = true; edit(); },
  });
  const quota = el(doc, "input", { type: "number", min: "0", max: "95", class: "sched-input",
    "aria-label": "额度跳过阈值（%）", onInput: () => { minQuotaEdited = true; edit(); },
  });
  const notice = el(doc, "span", { class: "sched-prefs-notice", role: "status" });
  const save = el(doc, "button", { type: "button", class: "sched-btn", text: "保存护栏", onClick: async () => {
    if (saving) return;
    saving = true;
    update();
    const draft = guardrailsDraft;
    try {
      await ctx.core.request("schedule.prefs", {
        maxConcurrent: Math.max(1, Math.min(10, Number(concurrent.value) || 2)),
        minQuotaPercent: Math.max(0, Math.min(95, Number(quota.value) || 0)),
      });
      if (draft === guardrailsDraft) {
        state.prefsNotice = "已保存";
        guardrailsDraft = null;
        maxConcurrentEdited = false;
        minQuotaEdited = false;
      }
      await refreshAll();
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      notify();
    } finally {
      saving = false;
      update();
    }
  } });
  const node = el(doc, "div", { class: "sched-guardrails-bar", "data-ekd-global-guardrails": "true" }, [
    el(doc, "div", { class: "sched-guardrails-group" }, [
      el(doc, "strong", { class: "sched-guardrails-title", text: "全局护栏" }),
      el(doc, "label", { class: "sched-guardrail-item" }, ["并发上限", concurrent]),
      el(doc, "label", { class: "sched-guardrail-item" }, ["额度低于", quota, "% 时跳过（0 为关闭）"]),
    ]),
    el(doc, "div", { class: "sched-guardrails-group" }, [notice, save]),
  ]);
  function update() {
    if (!maxConcurrentEdited) concurrent.value = String(state.prefs.maxConcurrent);
    if (!minQuotaEdited) quota.value = String(state.prefs.minQuotaPercent);
    notice.textContent = state.prefsNotice;
    save.disabled = saving;
  }
  return { node, update };
}
