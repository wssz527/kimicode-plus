import { handlePrimary, deriveStatusSummary, ensureStyles, hasOwnSystemProxyResidue, mountExtBridgePanel } from "./panel.js";

export function mountGeneralSlotCard(ctx, container, store) {
  ensureStyles(container);
  let expanded = false;
  let unmountPanel = null;

  const wrapper = document.createElement("div");
  wrapper.className = "kcp-eb-root";
  container.replaceChildren(wrapper);

  const render = snap => {
    if (expanded) {
      if (!unmountPanel) {
        const panelHost = document.createElement("div");
        const collapseBar = document.createElement("div");
        collapseBar.className = "kcp-eb-row";
        const hint = document.createElement("span");
        hint.className = "kcp-eb-muted";
        hint.textContent = "浏览器扩展桥接详细配置";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kcp-eb-btn";
        btn.textContent = "收起";
        btn.addEventListener("click", () => {
          expanded = false;
          unmountPanel?.();
          unmountPanel = null;
          render(store.snapshot);
        });
        collapseBar.append(hint, btn);
        wrapper.replaceChildren(collapseBar, panelHost);
        unmountPanel = mountExtBridgePanel(ctx, panelHost, store);
      }
      return;
    }

    const data = snap.data;
    const summary = deriveStatusSummary(data);
    const busy = Boolean(snap.busy);
    const modelsCount = Array.isArray(data?.models) ? data.models.length : 0;

    const card = document.createElement("div");
    card.className = "kcp-eb-card";

    const head = document.createElement("div");
    head.className = "kcp-eb-head";

    const titleWrap = document.createElement("div");
    titleWrap.className = "kcp-eb-title-wrap";
    const title = document.createElement("h4");
    title.className = "kcp-eb-title";
    title.textContent = "浏览器扩展桥接";
    const badge = document.createElement("span");
    badge.className = "kcp-eb-badge";
    badge.dataset.tone = summary.tone;
    badge.textContent = summary.badge;
    titleWrap.append(title, badge);

    const actions = document.createElement("div");
    actions.className = "kcp-eb-actions";

    const primaryBtn = document.createElement("button");
    primaryBtn.type = "button";
    primaryBtn.className = `kcp-eb-btn ${summary.primaryStyle === "primary" ? "kcp-eb-btn--primary" : ""}`;
    primaryBtn.disabled = busy || snap.loading;
    primaryBtn.textContent = snap.busy === "takeover" ? "正在处理…" : summary.primaryLabel;
    primaryBtn.addEventListener("click", () => void handlePrimary(store, summary, data));

    const configBtn = document.createElement("button");
    configBtn.type = "button";
    configBtn.className = "kcp-eb-btn";
    configBtn.textContent = "配置模型与分流";
    configBtn.addEventListener("click", () => {
      expanded = true;
      render(store.snapshot);
    });

    const sp = data?.runtime?.systemProxy || {};
    let restoreBtn = null;
    if (data && (!data.enabled || sp.siblingOwner || sp.conflictPac) && hasOwnSystemProxyResidue(sp)) {
      restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "kcp-eb-btn";
      restoreBtn.disabled = busy;
      restoreBtn.textContent = snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流";
      restoreBtn.addEventListener("click", () => void store.restoreSysProxy());
    }

    actions.append(primaryBtn);
    if (restoreBtn) actions.append(restoreBtn);
    actions.append(configBtn);
    head.append(titleWrap, actions);

    const desc = document.createElement("p");
    desc.className = "kcp-eb-muted";
    desc.textContent = data
      ? `${summary.detail}（当前已发现 ${modelsCount} 个 Kimi Code 模型）`
      : summary.detail;

    card.append(head, desc);
    if (snap.banner) {
      const banner = document.createElement("div");
      banner.className = "kcp-eb-banner";
      banner.dataset.tone = snap.banner.tone;
      banner.textContent = snap.banner.text;
      card.append(banner);
    }
    wrapper.replaceChildren(card);
  };

  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    unmountPanel?.();
    unmountPanel = null;
    wrapper.remove();
  };
}
