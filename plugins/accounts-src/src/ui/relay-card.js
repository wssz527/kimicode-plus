import { bindTheme, createNode, flushDisposers } from "./common.js";
import { relayQuotaLabel } from "../model/quota.js";
import { relayAccountName } from "../model/recovery.js";
import { formatError } from "../services/accounts.js";

export function mountRelayCard(ctx, styles, element, flow, actionsApi) {
  element ??= globalThis.document?.body;
  if (!element) return;
  const doc = element.ownerDocument;
  const kit = ctx.ui.kit;
  const releaseStyle = styles.acquire(element);
  const controls = [];
  const root = createNode(doc, "section", "ekdp-acc-root ekdp-acc-relay-card");
  root.dataset.ekdpAccRelay = "true";
  root.setAttribute("aria-label", "多账号撞限接力确认卡");
  element.append(root);
  const stopTheme = bindTheme(ctx, root);
  const track = (control) => {
    controls.push(control);
    return control;
  };
  const text = (tag, content, className = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  };
  const render = () => {
    flushDisposers(controls);
    const selecting = flow.phase === "confirm" && !flow.canQueue;
    const actions = createNode(doc, "div", "ekdp-acc-footer-actions");
    const button = (label, variant, onClick) => track(kit.createButton({ label, variant, size: "sm", onClick }));
    const head = createNode(doc, "div", "ekdp-acc-relay-head");
    const heading = text("h3", "多账号撞限接力确认卡", "ekdp-acc-heading");
    const closeBtn = createNode(doc, "button", "ekdp-acc-relay-close");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "收起接力";
    closeBtn.setAttribute("aria-label", "收起接力");
    const onClose = () => actionsApi.collapse();
    closeBtn.addEventListener("click", onClose);
    controls.push(() => closeBtn.removeEventListener("click", onClose));
    head.append(heading, closeBtn);
    const session = text("div", `撞限会话 · ${flow.entry.title || "当前对话"}`);
    if (flow.entry.sessionId) session.title = flow.entry.sessionId;
    const current = text("div", `撞限账号 · ${flow.source.name}`, "ekdp-acc-sub");
    const status = text("p", flow.message, `ekdp-acc-alert ekdp-acc-alert--${flow.tone || "info"}`);
    status.setAttribute("role", flow.tone === "danger" ? "alert" : "status");
    if (typeof ctx.sessions?.open === "function" && flow.entry.sessionId) {
      const sourceLink = text("button", `打开会话 · ${flow.entry.title || "当前对话"}`, "ekdp-acc-session-link");
      sourceLink.type = "button";
      sourceLink.setAttribute("aria-label", sourceLink.textContent);
      sourceLink.title = flow.entry.sessionId;
      const open = () => void Promise.resolve().then(() => ctx.sessions.open(flow.entry.sessionId)).catch(cause => {
        status.setAttribute("role", "alert");
        status.textContent = `无法打开原会话。${formatError(cause)}`;
      });
      sourceLink.addEventListener("click", open);
      controls.push(() => sourceLink.removeEventListener("click", open));
      session.replaceChildren(sourceLink);
    }
    const progress = text("div", "核对账号 → 切换 → 可选续跑", "ekdp-acc-sub");
    root.replaceChildren(head, session, current, progress);

    const quota = text("div", relayQuotaLabel(flow.candidate), "ekdp-acc-sub");
    if (selecting && flow.candidates.length > 1) {
      root.append(track(kit.createSelect({
        ariaLabel: "选择接力账号",
        value: flow.candidate.account.id,
        options: flow.candidates.map((item, i) => ({ value: item.account.id, label: `${i === 0 ? "推荐 · " : ""}${relayAccountName(item.account)}` })),
        onChange: (id) => {
          if (!actionsApi.canEdit()) return;
          flow.candidate = flow.candidates.find((item) => item.account.id === id) || flow.candidates[0];
          quota.textContent = relayQuotaLabel(flow.candidate);
        },
      })));
    } else {
      const label = flow.phase === "confirm" && !flow.canQueue ? "推荐接力账号" : "接力账号";
      root.append(text("div", `${label} · ${relayAccountName(flow.candidate.account)}`));
    }
    root.append(quota);

    if (selecting) {
      const confirmLabel = () => flow.autoContinue ? "确认切号并续跑" : "确认切号";
      const confirmButton = button(confirmLabel(), "primary", () => void actionsApi.confirm());
      const label = text("label", "", "ekdp-acc-relay-check");
      const checkbox = doc.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "ekdp-p-switch";
      checkbox.setAttribute("role", "switch");
      checkbox.checked = flow.autoContinue;
      const change = () => {
        if (!actionsApi.canEdit()) return;
        flow.autoContinue = checkbox.checked;
        const labelNode = confirmButton.querySelector(".ekdp-kit-btn-label") || confirmButton;
        labelNode.textContent = confirmLabel();
      };
      checkbox.addEventListener("change", change);
      controls.push(() => checkbox.removeEventListener("change", change));
      label.append(checkbox, text("span", "切号后自动无痕续跑原会话"));
      root.append(label);
      actions.append(button("忽略本次", "secondary", () => actionsApi.ignore()), confirmButton);
    } else if (flow.phase === "confirm" && flow.forceConfirmPending) {
      actions.append(
        button("返回", "secondary", () => actionsApi.cancelForceConfirm?.()),
        button("确认仍然立即切换", "secondary", () => void actionsApi.confirmForce?.()),
        button("排队等待空闲后切号", "primary", () => void actionsApi.confirm(true)),
      );
    } else if (flow.phase === "confirm") {
      actions.append(button("取消", "secondary", () => actionsApi.ignore()));
      if (flow.preflight?.canForceSwitch === true) {
        actions.append(button("仍然立即切换", "secondary", () => actionsApi.requestForceConfirm?.()));
      }
      actions.append(button("排队等待空闲后切号", "primary", () => void actionsApi.confirm(true)));
    } else if (flow.phase === "result") {
      actions.append(button("关闭", "secondary", () => actionsApi.collapse()));
      if (flow.retry || flow.keep) actions.append(button("放弃本次", "secondary", () => actionsApi.dismiss()));
      if (flow.retry) actions.append(button("重试续跑", "primary", () => void actionsApi.retry()));
    }
    root.append(status);

    if (flow.phase === "confirm") {
      const busyItems = Array.isArray(flow.preflight?.busySessions) ? flow.preflight.busySessions : [];
      const impactItems = Array.isArray(flow.preflight?.impactItems) ? flow.preflight.impactItems : [];
      const seenIds = new Set();
      const combinedItems = [];
      for (const item of [...busyItems, ...impactItems]) {
        if (!item) continue;
        const key = `${item.id || ""}:${item.reason || ""}`;
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        combinedItems.push(item);
      }
      if (combinedItems.length > 0) {
        const list = createNode(doc, "ul", "ekdp-acc-warnings");
        for (const item of combinedItems) {
          const suffix = item.impactOnly ? "（仅影响提示）" : "";
          list.append(text("li", `${item.title || item.id} · ${item.reason || "运行中"}${suffix}`));
        }
        root.append(list);
      }
      if (flow.canQueue) {
        if (flow.forceConfirmPending) {
          const confirmBox = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
          confirmBox.dataset.ekdpAccForceConfirm = "true";
          confirmBox.append(
            text("div", "二次确认：仍然立即切换", "ekdp-acc-busy-head"),
            text("p", `将从「${flow.source.name}」立即切换至「${relayAccountName(flow.candidate.account)}」，受影响的运行中会话后续步骤将改用新账号，进行中的流式请求不保证不受影响；待处理的官方交互或审批不会被预先批准或绕过。`, "ekdp-acc-note"),
          );
          root.append(confirmBox);
        } else {
          root.append(text("p", "建议选择「排队等待空闲后切号」；若选择立即切换，受影响会话后续步骤将改用新账号（首次不命中缓存），进行中的流式请求不保证不受影响，官方审批不会被预先批准。", "ekdp-acc-note"));
        }
      }
    }
    if (flow.backupWarning) root.append(text("p", flow.backupWarning, "ekdp-acc-note"));
    if (actions.children.length) root.append(actions);
  };
  render();
  return { render, dispose() {
    flushDisposers(controls);
    stopTheme();
    root.remove();
    releaseStyle();
  } };
}
