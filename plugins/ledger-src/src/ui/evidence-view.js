import { createIcon, el } from "./dom.js";
import { COMMAND_CATEGORIES, CATEGORY_LABEL_MAP, VERIFICATION_CATEGORIES } from "../model/command-classify.js";
import { formatExitLabel, formatVerdictBadgeText, buildSelectedCommandsExport } from "../model/export-format.js";
import { truncateLine, formatDateTime, formatDuration } from "../model/format.js";
import { copyTextWithFallback, downloadMarkdownFile, makeCommandScriptFilename } from "../services/export.js";

export function renderSummaryCards(stats) {
    const wrap = el("section", "");
    const grid = el("div", "ekl-summary-grid");

    const c1 = el("div", `ekl-stat-card${stats.passed > 0 ? " is-pass" : ""}`);
    c1.appendChild(el("div", "ekl-stat-label", "真实通过命令"));
    c1.appendChild(el("div", `ekl-stat-value${stats.passed > 0 ? " is-pass" : ""}`, String(stats.passed)));
    c1.appendChild(el("div", "ekl-stat-sub ekl-num", `共 ${stats.totalCommands} 条命令记录`));
    grid.appendChild(c1);

    const c2 = el("div", `ekl-stat-card${stats.failed > 0 ? " is-fail" : ""}`);
    c2.appendChild(el("div", "ekl-stat-label", "真实失败命令"));
    c2.appendChild(el("div", `ekl-stat-value${stats.failed > 0 ? " is-fail" : ""}`, String(stats.failed)));
    c2.appendChild(el("div", "ekl-stat-sub", stats.failed > 0 ? "存在非 0 退出或报错" : "无失败命令"));
    grid.appendChild(c2);

    const c3 = el("div", `ekl-stat-card${stats.confirmedClaims > 0 ? " is-pass" : ""}`);
    c3.appendChild(el("div", "ekl-stat-label", "证据支持"));
    c3.appendChild(el("div", `ekl-stat-value${stats.confirmedClaims > 0 ? " is-pass" : ""}`, String(stats.confirmedClaims)));
    c3.appendChild(el("div", "ekl-stat-sub", "有真实通过命令支撑"));
    grid.appendChild(c3);

    const riskClass = stats.contradictedClaims > 0 ? " is-fail" : (stats.claimOnlyClaims > 0 ? " is-warn" : "");
    const c4 = el("div", `ekl-stat-card${riskClass}`);
    c4.appendChild(el("div", "ekl-stat-label", "声明存疑"));
    c4.appendChild(el("div", `ekl-stat-value${riskClass}`, String(stats.unverifiedOrContradictedClaims)));
    c4.appendChild(el("div", "ekl-stat-sub ekl-num", `冲突 ${stats.contradictedClaims} · 证据不足 ${stats.claimOnlyClaims}`));
    grid.appendChild(c4);

    wrap.appendChild(grid);

    if (stats.unknown > 0 || stats.running > 0) {
      const strip = el("div", "ekl-unknown-strip");
      strip.style.marginTop = "8px";
      strip.appendChild(createIcon("alert", 14));
      const parts = [];
      if (stats.unknown > 0) parts.push(`${stats.unknown} 条命令结果未明确`);
      if (stats.running > 0) parts.push(`${stats.running} 条命令仍在运行`);
      strip.appendChild(el("span", "", `${parts.join("，")}；未计入“真实通过命令”，请展开原始输出人工复核。`));
      wrap.appendChild(strip);
    }

    return wrap;
  }

export function renderTabs(stats, state, render) {
    const nav = el("nav", "ekl-tabs");
    nav.setAttribute("role", "tablist");

    const tabs = [
      { id: "commands", label: "真实命令", count: stats ? stats.totalCommands : 0, alert: stats && stats.failed > 0 ? "fail" : "" },
      {
        id: "claims",
        label: "自述对照",
        count: stats ? stats.totalClaims : 0,
        alert: stats && stats.contradictedClaims > 0 ? "fail" : (stats && stats.claimOnlyClaims > 0 ? "warn" : ""),
      },
      { id: "export", label: "导出预览", count: state.selectedCommandIds.size, alert: "" },
      { id: "snapshots", label: "历史快照", count: state.snapshots.length, alert: "" },
    ];

    for (const item of tabs) {
      const btn = el("button", `ekl-tab${state.activeTab === item.id ? " is-active" : ""}`);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(state.activeTab === item.id));
      btn.appendChild(el("span", "", item.label));
      const badge = el("span", "ekl-tab-count", String(item.count));
      if (item.id === "export") badge.dataset.exportCount = "true";
      btn.appendChild(badge);
      if (item.alert) {
        btn.appendChild(el("span", `ekl-tab-dot${item.alert === "warn" ? " is-warn" : ""}`));
      }
      btn.addEventListener("click", () => {
        state.activeTab = item.id;
        if (item.id !== "snapshots") state.viewingSnapshot = null;
        render();
      });
      nav.appendChild(btn);
    }

    return nav;
  }

export function renderCommandsTab(ledger, state, { ctx, showToast, render, loadOlderHistory, updateExportCount }, content, commandList) {
    const toolbar = el("div", "ekl-toolbar");

    const guide = el("section", "ekl-workflow-guide");
    guide.appendChild(el("strong", "", "先筛选查看，再勾选要复用的命令"));
    guide.appendChild(el("p", "", "筛选只改变显示。复制或下载会按原执行顺序汇总全部勾选的命令；含 Windows 命令或工作路径时仅导出纯文本复核。"));
    const reportLink = el("button", "", "需要结果、输出和自述对照？去「导出预览」生成核对报告 →");
    reportLink.type = "button";
    reportLink.addEventListener("click", () => {
      state.activeTab = "export";
      render();
    });
    guide.appendChild(reportLink);
    toolbar.appendChild(guide);

    const catRow = el("div", "ekl-chip-row");
    const catDefs = [{ id: "all", label: "全部类型" }, ...COMMAND_CATEGORIES];
    for (const cat of catDefs) {
      const count = cat.id === "all"
        ? ledger.commands.length
        : ledger.commands.filter(c => c.categories.includes(cat.id)).length;
      const chip = el("button", `ekl-chip${state.categoryFilter === cat.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.appendChild(el("span", "", cat.label));
      chip.appendChild(el("span", "ekl-num", String(count)));
      chip.addEventListener("click", () => {
        state.categoryFilter = cat.id;
        render();
      });
      catRow.appendChild(chip);
    }
    toolbar.appendChild(catRow);

    const verdictRow = el("div", "ekl-chip-row");
    const verdictDefs = [
      { id: "all", label: "全部状态" },
      { id: "passed", label: "通过" },
      { id: "failed", label: "失败" },
      { id: "unknown", label: "未知/运行中" },
    ];
    for (const v of verdictDefs) {
      const chip = el("button", `ekl-chip${state.verdictFilter === v.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.textContent = v.label;
      chip.addEventListener("click", () => {
        state.verdictFilter = v.id;
        render();
      });
      verdictRow.appendChild(chip);
    }
    toolbar.appendChild(verdictRow);

    const selBar = el("div", "ekl-selection-bar");
    const count = el("span", "ekl-num");
    count.setAttribute("aria-live", "polite");
    selBar.appendChild(count);

    const selActions = el("div", "ekl-selection-actions");

    const selectAllBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "全选");
    selectAllBtn.type = "button";
    selectAllBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.map(c => c.id));
      updateSelection(true);
    });
    selActions.appendChild(selectAllBtn);

    const selectRealOnlyBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "只选实际跑过的命令");
    selectRealOnlyBtn.type = "button";
    selectRealOnlyBtn.title = "选中全部实际跑过的命令并取消口头说法勾选";
    selectRealOnlyBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.map(c => c.id));
      state.selectedClaimIds.clear();
      updateSelection(true);
      showToast("已清除声明的勾选", "info");
    });
    selActions.appendChild(selectRealOnlyBtn);

    const selectVerifBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "仅选构建/测试");
    selectVerifBtn.type = "button";
    selectVerifBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.filter(c => c.isVerification).map(c => c.id));
      updateSelection(true);
    });
    selActions.appendChild(selectVerifBtn);

    const clearSelBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "清空");
    clearSelBtn.type = "button";
    clearSelBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds.clear();
      updateSelection(true);
    });
    selActions.appendChild(clearSelBtn);

    selBar.appendChild(selActions);
    toolbar.appendChild(selBar);

    const batchActions = el("div", "ekl-batch-actions");
    const copySelectedBtn = el("button", "ekl-btn ekl-btn--primary");
    copySelectedBtn.type = "button";
    copySelectedBtn.appendChild(createIcon("copy", 13));
    const copyLabel = el("span");
    copySelectedBtn.appendChild(copyLabel);
    copySelectedBtn.addEventListener("click", async () => {
      const plan = buildSelectedCommandsExport(ledger.commands, state.selectedCommandIds, { sessionCwd: ledger.session.cwd });
      if (!plan.content) return;
      const selectedCount = plan.commands.length;
      const res = await copyTextWithFallback(plan.content, ctx);
      const copiedText = plan.windowsNative ? `已按原顺序复制 ${selectedCount} 条命令纯文本，仅供人工复核` : `已按原顺序复制 ${selectedCount} 条命令`;
      const failedText = plan.windowsNative ? "无法直接写入剪贴板，请下载命令文本或逐条复制" : "无法直接写入剪贴板，请下载 .sh 或逐条复制";
      showToast(res.ok ? copiedText : failedText, res.ok ? "success" : "warning");
    });
    batchActions.appendChild(copySelectedBtn);

    const downloadScriptBtn = el("button", "ekl-btn");
    downloadScriptBtn.type = "button";
    downloadScriptBtn.title = "仅汇总命令，不会自动执行；运行前请核对工作目录与命令状态";
    downloadScriptBtn.appendChild(createIcon("download", 13));
    const downloadLabel = el("span", "", "下载已选命令");
    downloadScriptBtn.appendChild(downloadLabel);
    downloadScriptBtn.addEventListener("click", async () => {
      const plan = buildSelectedCommandsExport(ledger.commands, state.selectedCommandIds, { sessionCwd: ledger.session.cwd });
      if (!plan.content) return;
      const filename = makeCommandScriptFilename(ledger.session.title, plan.extension);
      const res = await downloadMarkdownFile(filename, plan.content, ctx);
      const successText = plan.windowsNative
        ? `已请求下载纯文本复核「${filename}」，不会生成可执行 .sh，也不会自动运行`
        : `已请求下载「${filename}」，脚本不会自动执行`;
      showToast(res.ok ? successText : `导出不可用：${res.error}；可先点击「复制已选命令」`, res.ok ? "success" : "warning");
    });
    batchActions.appendChild(downloadScriptBtn);
    const exportHint = el("span", "ekl-time", "含注释与状态 · 不自动执行");
    batchActions.appendChild(exportHint);
    toolbar.appendChild(batchActions);
    content.toolbar.replaceChildren(toolbar);

    function updateSelection(alignCheckboxes = false) {
      const selected = state.selectedCommandIds.size;
      const plan = selected > 0
        ? buildSelectedCommandsExport(ledger.commands, state.selectedCommandIds, { sessionCwd: ledger.session.cwd })
        : null;
      const windowsText = plan?.windowsNative === true;
      count.textContent = `已勾选 ${selected} / ${ledger.commands.length} 条用于导出`;
      copyLabel.textContent = windowsText ? `复制已选 ${selected} 条命令文本` : `复制已选 ${selected} 条命令`;
      downloadLabel.textContent = selected === 0
        ? "下载已选命令"
        : (windowsText ? "下载命令文本复核 (.txt)" : "下载已选命令 (.sh)");
      downloadScriptBtn.title = windowsText
        ? "所选记录含 Windows 命令或工作路径，仅导出纯文本供人工复核，不生成 .sh，也不会自动运行"
        : "仅汇总命令，不会自动执行；运行前请核对工作目录与命令状态";
      exportHint.textContent = windowsText
        ? "含 Windows 命令/路径 · 仅纯文本复核 · 不自动运行"
        : "含注释与状态 · 不自动执行";
      copySelectedBtn.disabled = downloadScriptBtn.disabled = selected === 0;
      updateExportCount();
      if (alignCheckboxes) {
        for (const [id, { checkbox }] of commandList.cards) checkbox.checked = state.selectedCommandIds.has(id);
      }
    }

    const filtered = ledger.commands.filter(cmd => {
      if (state.categoryFilter !== "all" && !cmd.categories.includes(state.categoryFilter)) return false;
      if (state.verdictFilter === "passed" && cmd.verdict !== "passed") return false;
      if (state.verdictFilter === "failed" && cmd.verdict !== "failed") return false;
      if (state.verdictFilter === "unknown" && cmd.verdict !== "unknown" && cmd.verdict !== "running") return false;
      return true;
    });

    content.footer.replaceChildren();
    const cards = new Map();
    if (filtered.length === 0) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", ledger.commands.length === 0 ? "还没看到工具命令记录" : "当前筛选条件下无匹配命令"));
      empty.appendChild(
        el(
          "div",
          "ekl-empty-desc",
          ledger.commands.length === 0
            ? (state.hasMoreHistory
              ? "最近加载的记录里没有命令行执行记录，点下方「载入更早历史」可以往前多查一些。"
              : "AI 实际运行过构建、测试或检查命令后，会在这里逐条列出真实结果方便你核对。")
            : "换个分类或状态筛选，就能看到其他命令记录。",
        ),
      );
      content.footer.appendChild(empty);
    } else {
      // Show newest executions first for quick verification inspection.
      const ordered = filtered.slice().reverse();
      for (const cmd of ordered) {
        const signature = JSON.stringify([cmd.evidenceKey, cmd.outputPreview, cmd.outputTruncated, cmd.outputWarning,
          cmd.at, cmd.durationMs, cmd.scopeTargets, state.expandedCommandIds.has(cmd.id)]);
        const old = commandList.cards.get(cmd.id);
        if (old?.signature === signature) {
          old.checkbox.checked = state.selectedCommandIds.has(cmd.id);
          old.selectionChanged = updateSelection;
          cards.set(cmd.id, old);
          continue;
        }
        const card = el("article", `ekl-card${cmd.verdict === "failed" ? " is-failed" : ""}`);

        const head = el("div", "ekl-card-head");
        const headLeft = el("div", "ekl-card-head-left");

        const cb = el("input", "ekl-checkbox");
        cb.type = "checkbox";
        cb.checked = state.selectedCommandIds.has(cmd.id);
        cb.setAttribute("aria-label", `勾选命令 ${truncateLine(cmd.command, 40)}`);
        const row = { signature, card, checkbox: cb, selectionChanged: updateSelection };
        cb.addEventListener("change", () => {
          state.userTouchedSelection = true;
          if (cb.checked) state.selectedCommandIds.add(cmd.id);
          else state.selectedCommandIds.delete(cmd.id);
          row.selectionChanged();
        });
        headLeft.appendChild(cb);

        const badgeClass =
          cmd.verdict === "passed"
            ? "ekl-badge--pass"
            : (cmd.verdict === "failed" ? "ekl-badge--fail" : "ekl-badge--warn");
        const verdictBadge = el("span", `ekl-badge ${badgeClass}`, formatVerdictBadgeText(cmd));
        if (cmd.inferred && cmd.verdict === "passed") {
          verdictBadge.title = "原始输出未附数字退出码，依据工具无错完成状态判定";
        }
        headLeft.appendChild(verdictBadge);

        for (const catId of cmd.categories) {
          const catBadge = el(
            "span",
            `ekl-badge ${VERIFICATION_CATEGORIES.has(catId) ? "ekl-badge--accent" : "ekl-badge--neutral"}`,
            CATEGORY_LABEL_MAP[catId] || catId,
          );
          headLeft.appendChild(catBadge);
        }

        head.appendChild(headLeft);

        const timeBits = [];
        const dur = formatDuration(cmd.durationMs);
        if (dur) timeBits.push(dur);
        const ts = formatDateTime(cmd.at);
        if (ts !== "--") timeBits.push(ts);
        if (timeBits.length > 0) {
          head.appendChild(el("span", "ekl-time", timeBits.join(" · ")));
        }
        card.appendChild(head);

        const cmdBox = el("div", "ekl-cmd-box");
        cmdBox.appendChild(el("div", "ekl-cmd-code", cmd.command));

        const copyCmdBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--icon");
        copyCmdBtn.type = "button";
        copyCmdBtn.title = "复制原始命令";
        copyCmdBtn.setAttribute("aria-label", "复制原始命令");
        copyCmdBtn.appendChild(createIcon("copy", 13));
        copyCmdBtn.addEventListener("click", async () => {
          const res = await copyTextWithFallback(cmd.command, ctx);
          showToast(res.ok ? "已复制命令" : "无法直接写入剪贴板，请手动选中复制", res.ok ? "success" : "warning");
        });
        cmdBox.appendChild(copyCmdBtn);
        card.appendChild(cmdBox);
        if (cmd.exitReason) card.appendChild(el("div", "ekl-command-note", formatExitLabel(cmd)));
        if (cmd.scope === "targeted") card.appendChild(el("div", "ekl-command-note", `执行范围：${cmd.scopeTargets.join("、")}`));
        if (cmd.targets.length) card.appendChild(el("div", "ekl-command-note", `Make 目标：${cmd.targets.join("、")}`));
        if (cmd.outputWarning) card.appendChild(el("div", "ekl-command-note", "输出含告警词，结果以结构化退出码为准。"));

        const foot = el("div", "ekl-card-foot");
        const metaInfo = [cmd.toolName];
        if (cmd.cwd) metaInfo.push(truncateLine(cmd.cwd, 36));
        foot.appendChild(el("span", "ekl-time ekl-mono", metaInfo.join(" · ")));

        const hasOutput = Boolean(cmd.outputPreview && cmd.outputPreview.trim());
        const expanded = state.expandedCommandIds.has(cmd.id);
        const toggleBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs");
        toggleBtn.type = "button";
        toggleBtn.disabled = !hasOutput;
        toggleBtn.appendChild(createIcon(expanded ? "chevronDown" : "chevronRight", 12));
        toggleBtn.appendChild(
          el(
            "span",
            "",
            !hasOutput
              ? "无输出内容"
              : (expanded ? "收起输出摘要" : `展开输出摘要${cmd.outputTruncated ? "（已截断）" : ""}`),
          ),
        );
        toggleBtn.addEventListener("click", () => {
          if (state.expandedCommandIds.has(cmd.id)) state.expandedCommandIds.delete(cmd.id);
          else state.expandedCommandIds.add(cmd.id);
          render();
        });
        foot.appendChild(toggleBtn);
        card.appendChild(foot);

        if (expanded && hasOutput) {
          const pre = el("pre", "ekl-output-pre", cmd.outputPreview);
          card.appendChild(pre);
        }

        cards.set(cmd.id, row);
      }
    }

    if (state.hasMoreHistory) {
      const moreRow = el("div", "ekl-load-more-row");
      const moreBtn = el("button", "ekl-btn");
      moreBtn.type = "button";
      moreBtn.disabled = state.loadingMoreHistory;
      moreBtn.appendChild(createIcon("history", 13));
      moreBtn.appendChild(el("span", "", state.loadingMoreHistory ? "正在载入更早历史…" : "载入更早历史"));
      moreBtn.addEventListener("click", () => { void loadOlderHistory(); });
      moreRow.appendChild(moreBtn);
      content.footer.appendChild(moreRow);
    }

    for (const [id, row] of commandList.cards) {
      if (cards.get(id) !== row) row.card.remove();
    }
    let anchor = content.list.firstElementChild;
    for (const { card } of cards.values()) {
      if (card === anchor) anchor = anchor.nextElementSibling;
      else if (anchor) content.list.insertBefore(card, anchor);
      else content.list.appendChild(card);
    }
    content.list.hidden = cards.size === 0;
    commandList.cards = cards;
    updateSelection();
  }

export function renderClaimsTab(ledger, state, { render }) {
    const frag = document.createDocumentFragment();

    const banner = el("div", "ekl-notice-banner");
    banner.appendChild(createIcon("alert", 15));
    banner.appendChild(
      el(
        "span",
        "",
        "模型口头宣称「测试通过 / 构建成功」不等于真实通过。下方每条结论均与同回合及前序真实命令退出码交叉核对。",
      ),
    );
    frag.appendChild(banner);

    const filterRow = el("div", "ekl-chip-row");
    const filters = [
      { id: "all", label: "全部自述", count: ledger.claims.length },
      { id: "contradicted", label: "存在矛盾", count: ledger.stats.contradictedClaims },
      { id: "claim_only", label: "证据不足", count: ledger.stats.claimOnlyClaims },
      { id: "confirmed", label: "证据支持", count: ledger.stats.confirmedClaims },
    ];
    for (const f of filters) {
      const chip = el("button", `ekl-chip${state.claimFilter === f.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.appendChild(el("span", "", f.label));
      chip.appendChild(el("span", "ekl-num", String(f.count)));
      chip.addEventListener("click", () => {
        state.claimFilter = f.id;
        render();
      });
      filterRow.appendChild(chip);
    }
    frag.appendChild(filterRow);

    const visibleCheckboxes = new Map();
    const selectedLabel = el("span", "ekl-num");
    selectedLabel.setAttribute("aria-live", "polite");
    const updateSelectedLabel = () => { selectedLabel.textContent = `已勾选 ${state.selectedClaimIds.size} / ${ledger.claims.length} 条声明用于导出`; };
    function syncSelection() {
      updateSelectedLabel();
      for (const [id, checkbox] of visibleCheckboxes) checkbox.checked = state.selectedClaimIds.has(id);
    }
    updateSelectedLabel();
    if (ledger.claims.length > 0) {
      const claimSelBar = el("div", "ekl-selection-bar");
      claimSelBar.appendChild(selectedLabel);
      const claimSelActions = el("div", "ekl-selection-actions");

      const allClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "全选");
      allClaimsBtn.type = "button";
      allClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds = new Set(ledger.claims.map(c => c.id));
        syncSelection();
      });
      claimSelActions.appendChild(allClaimsBtn);

      const riskClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "仅选风险项");
      riskClaimsBtn.type = "button";
      riskClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds = new Set(ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id));
        syncSelection();
      });
      claimSelActions.appendChild(riskClaimsBtn);

      const clearClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "清空");
      clearClaimsBtn.type = "button";
      clearClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds.clear();
        syncSelection();
      });
      claimSelActions.appendChild(clearClaimsBtn);

      claimSelBar.appendChild(claimSelActions);
      frag.appendChild(claimSelBar);
    }

    const filtered = ledger.claims.filter(c => state.claimFilter === "all" || c.status === state.claimFilter);

    if (filtered.length === 0) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", ledger.claims.length === 0 ? "当前没有待核对的测试声明" : "当前筛选下无匹配条目"));
      empty.appendChild(
        el(
          "div",
          "ekl-empty-desc",
          ledger.claims.length === 0
            ? "助手回复中尚未出现「测试通过」「构建成功」「verified」等结论性声明。"
            : "切换上方筛选查看其他核验状态。",
        ),
      );
      frag.appendChild(empty);
      return frag;
    }

    // Sort contradicted -> claim_only -> confirmed, newest first within each tier.
    const tierOrder = { contradicted: 0, claim_only: 1, confirmed: 2 };
    const sorted = filtered.slice().sort((a, b) => {
      const diff = (tierOrder[a.status] ?? 9) - (tierOrder[b.status] ?? 9);
      return diff !== 0 ? diff : b.seq - a.seq;
    });

    const list = el("div", "ekl-list");
    for (const cl of sorted) {
      const cardTone =
        cl.status === "contradicted"
          ? " is-contradicted"
          : (cl.status === "claim_only" ? " is-claim-only" : " is-confirmed");
      const card = el("article", `ekl-card${cardTone}`);

      const head = el("div", "ekl-card-head");
      const headLeft = el("div", "ekl-card-head-left");

      const cb = el("input", "ekl-checkbox");
      cb.type = "checkbox";
      cb.checked = state.selectedClaimIds.has(cl.id);
      cb.setAttribute("aria-label", "导出时包含此自述记录");
      cb.addEventListener("change", () => {
        state.userTouchedSelection = true;
        if (cb.checked) state.selectedClaimIds.add(cl.id);
        else state.selectedClaimIds.delete(cl.id);
        updateSelectedLabel();
      });
      visibleCheckboxes.set(cl.id, cb);
      headLeft.appendChild(cb);

      if (cl.status === "contradicted") {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--fail", "存在矛盾"));
      } else if (cl.status === "claim_only") {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--warn", "证据不足"));
      } else {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--pass", "证据支持"));
      }

      for (const dom of cl.domains) {
        const label = dom === "any" ? "综合验收" : (CATEGORY_LABEL_MAP[dom] || dom);
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--neutral", label));
      }
      head.appendChild(headLeft);

      const ts = formatDateTime(cl.at);
      if (ts !== "--") head.appendChild(el("span", "ekl-time", ts));
      card.appendChild(head);

      card.appendChild(el("div", "ekl-claim-quote", `「${cl.text}」`));

      const reasonTone =
        cl.status === "contradicted"
          ? " is-contradicted"
          : (cl.status === "claim_only" ? " is-claim-only" : "");
      card.appendChild(el("div", `ekl-claim-reason${reasonTone}`, cl.reason));

      if (Array.isArray(cl.evidenceCommands) && cl.evidenceCommands.length > 0) {
        for (const ev of cl.evidenceCommands) {
          const evBox = el("div", "ekl-cmd-box");
          evBox.appendChild(el("div", "ekl-cmd-code", ev.command));
          const evBadgeTone = ev.verdict === "passed" ? "ekl-badge--pass" : (ev.verdict === "failed" ? "ekl-badge--fail" : "ekl-badge--warn");
          evBox.appendChild(el("span", `ekl-badge ${evBadgeTone}`, formatExitLabel(ev)));
          card.appendChild(evBox);
        }
      }

      list.appendChild(card);
    }

    frag.appendChild(list);
    return frag;
  }

