import { createIcon, el } from "./dom.js";
import { buildExportReport } from "../model/export-format.js";
import { formatDateTime, formatFullDateTime } from "../model/format.js";
import { copyTextWithFallback, downloadMarkdownFile, makeExportFilename } from "../services/export.js";
import { fitSnapshotToBudget, MAX_SNAPSHOTS, snapshotCountLabel } from "../services/snapshots.js";

export function renderSnapshotsTab(state, { ctx, render, showToast, saveCurrentSnapshot, openSnapshotDetail, deleteSnapshot, loadSnapshots }) {
    const frag = document.createDocumentFragment();

    if (state.viewingSnapshot) {
      const snap = state.viewingSnapshot;
      const topBar = el("div", "ekl-card-head");
      const backBtn = el("button", "ekl-btn ekl-btn--xs", "← 返回快照列表");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => {
        state.viewingSnapshot = null;
        render();
      });
      topBar.appendChild(backBtn);
      topBar.appendChild(el("span", "ekl-time", `保存于 ${formatFullDateTime(snap.savedAt)}`));
      frag.appendChild(topBar);

      const headerCard = el("div", "ekl-snap-item");
      headerCard.appendChild(el("div", "ekl-snap-title", snap.sessionTitle || snap.sessionId));
      if (snap.cwd) headerCard.appendChild(el("div", "ekl-time ekl-mono", snap.cwd));
      const st = snap.retainedCount ? snap.stats : {};
      const statsLine = el(
        "div",
        "ekl-snap-stats",
        snapshotCountLabel(snap),
      );
      headerCard.appendChild(statsLine);

      const actRow = el("div", "ekl-export-actions");
      const copyBtn = el("button", "ekl-btn ekl-btn--primary ekl-btn--xs");
      copyBtn.type = "button";
      copyBtn.appendChild(createIcon("copy", 12));
      copyBtn.appendChild(el("span", "", "复制 Markdown"));
      copyBtn.addEventListener("click", async () => {
        const res = await copyTextWithFallback(snap.markdown || "", ctx);
        showToast(res.ok ? "已复制快照 Markdown" : "请手动选中下方文本框复制", res.ok ? "success" : "warning");
      });
      actRow.appendChild(copyBtn);

      const dlBtn = el("button", "ekl-btn ekl-btn--xs");
      dlBtn.type = "button";
      dlBtn.appendChild(createIcon("download", 12));
      dlBtn.appendChild(el("span", "", "下载 .md"));
      dlBtn.addEventListener("click", async () => {
        const filename = makeExportFilename(snap.sessionTitle || "snapshot");
        const res = await downloadMarkdownFile(filename, snap.markdown || "", ctx);
        if (res.ok && res.confirmedPath) {
          showToast(`已保存到：${res.confirmedPath}`, "success");
        } else if (res.ok) {
          showToast(`已请求下载「${res.filename}」，是否保存成功取决于浏览器下载设置`, "success");
        } else {
          area.focus();
          area.select();
          showToast(`导出不可用（${res.error}），已选中预览文本供手动复制`, "warning");
        }
      });
      actRow.appendChild(dlBtn);

      headerCard.appendChild(actRow);
      frag.appendChild(headerCard);

      const area = el("textarea", "ekl-textarea");
      area.readOnly = true;
      area.value = snap.markdown || "";
      area.setAttribute("aria-label", "历史快照 Markdown 内容");
      frag.appendChild(area);
      return frag;
    }

    const headRow = el("div", "ekl-selection-bar");
    headRow.appendChild(el("span", "ekl-num", `本地快照存档（最多保留最近 ${MAX_SNAPSHOTS} 条）`));
    const saveNowBtn = el("button", "ekl-btn ekl-btn--primary ekl-btn--xs");
    saveNowBtn.type = "button";
    saveNowBtn.disabled = !state.ledger;
    saveNowBtn.appendChild(createIcon("save", 12));
    saveNowBtn.appendChild(el("span", "", "保存当前账本"));
    saveNowBtn.addEventListener("click", () => { void saveCurrentSnapshot(); });
    headRow.appendChild(saveNowBtn);
    frag.appendChild(headRow);

    if (!state.snapshotsLoaded) {
      const loading = el("div", "ekl-empty");
      loading.appendChild(el("div", "ekl-empty-title", "正在读取历史快照…"));
      frag.appendChild(loading);
      return frag;
    }

    if (state.snapshotsError) {
      const error = el("div", "ekl-toast ekl-toast--danger", state.snapshotsError);
      const retry = el("button", "ekl-btn", "重试");
      retry.type = "button";
      retry.addEventListener("click", () => { void loadSnapshots(); });
      error.appendChild(retry);
      frag.appendChild(error);
    }
    if (state.snapshots.length === 0 && !state.snapshotsError) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", "暂无历史验收快照"));
      empty.appendChild(el("div", "ekl-empty-desc", "整理并勾选当前会话的真实命令后，点击「保存快照」即可在此长期留档、回看与重新导出。"));
      frag.appendChild(empty);
      return frag;
    }

    const list = el("div", "ekl-list");
    for (const snap of state.snapshots) {
      const card = el("article", "ekl-snap-item");
      const top = el("div", "ekl-card-head");
      top.appendChild(el("div", "ekl-snap-title", snap.sessionTitle || snap.sessionId));
      top.appendChild(el("span", "ekl-time", formatDateTime(snap.savedAt)));
      card.appendChild(top);

      if (snap.cwd) {
        card.appendChild(el("div", "ekl-time ekl-mono ekl-cwd", snap.cwd));
      }

      const st = snap.retainedCount ? snap.stats : {};
      const statsRow = el("div", "ekl-snap-stats");
      if (snap.retainedCount?.commands) statsRow.appendChild(el("span", "ekl-badge ekl-badge--pass", `通过 ${st.passed}`));
      if ((st.failed ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--fail", `失败 ${st.failed}`));
      }
      if ((st.contradictedClaims ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--fail", `冲突自述 ${st.contradictedClaims}`));
      }
      if ((st.claimOnlyClaims ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--warn", `仅自述 ${st.claimOnlyClaims}`));
      }
      statsRow.appendChild(el("span", "ekl-time", snapshotCountLabel(snap)));
      card.appendChild(statsRow);

      const actRow = el("div", "ekl-snap-actions");
      const viewBtn = el("button", "ekl-btn ekl-btn--xs", "回看 / 导出");
      viewBtn.type = "button";
      viewBtn.addEventListener("click", () => { void openSnapshotDetail(snap.id); });
      actRow.appendChild(viewBtn);

      if (state.pendingDeleteSnapshotId === snap.id) {
        const confirmBtn = el("button", "ekl-btn ekl-btn--danger ekl-btn--xs", "确认删除");
        confirmBtn.type = "button";
        confirmBtn.addEventListener("click", () => { void deleteSnapshot(snap.id); });
        actRow.appendChild(confirmBtn);

        const cancelBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "取消");
        cancelBtn.type = "button";
        cancelBtn.addEventListener("click", () => {
          state.pendingDeleteSnapshotId = "";
          render();
        });
        actRow.appendChild(cancelBtn);
      } else {
        const delBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs");
        delBtn.type = "button";
        delBtn.appendChild(createIcon("trash", 12));
        delBtn.appendChild(el("span", "", "删除"));
        delBtn.addEventListener("click", () => {
          state.pendingDeleteSnapshotId = snap.id;
          render();
        });
        actRow.appendChild(delBtn);
      }

      card.appendChild(actRow);
      list.appendChild(card);
    }

    frag.appendChild(list);
    return frag;
  }


export function createExportView({ ctx, showToast, saveCurrentSnapshot }) {
  const node = el("section", "ekl-export-pane");
  const controls = el("div", "ekl-export-controls");
  const info = el("div", "ekl-selection-bar");
  const notice = el("p", "ekl-export-notice");
  notice.setAttribute("role", "status");
  controls.appendChild(info);
  controls.appendChild(notice);
  const toggleRow = el("div", "ekl-toggle-row");
  const actions = el("div", "ekl-export-actions");
  const preview = el("textarea", "ekl-textarea");
  preview.value = "";
  preview.setAttribute("aria-label", "Markdown 核对报告预览，可编辑");
  let model;
  let previousState;
  let report;
  let loadedMarkdown = "";
  let staleDraft = false;
  const previewTime = Date.now();

  function createOption(key, label) {
    const wrapper = el("label", "ekl-toggle-label");
    const input = el("input", "ekl-checkbox");
    input.type = "checkbox";
    input.addEventListener("change", () => {
      model[key] = input.checked;
      update(model);
    });
    wrapper.appendChild(input);
    wrapper.appendChild(el("span", "", label));
    toggleRow.appendChild(wrapper);
    return input;
  }
  const audit = createOption("includeClaimAudit", "包含勾选的声明核对");
  const output = createOption("includeFailureOutput", "附失败命令的输出摘录");
  controls.appendChild(toggleRow);

  function action(label, icon, handler, style = "") {
    const button = el("button", `ekl-btn${style}`);
    button.type = "button";
    button.appendChild(createIcon(icon, 13));
    button.appendChild(el("span", "", label));
    button.addEventListener("click", handler);
    actions.appendChild(button);
    return button;
  }
  const copy = action("复制 Markdown", "copy", async () => {
    if (staleDraft) return;
    const result = await copyTextWithFallback(preview.value, ctx);
    if (!result.ok) {
      preview.focus();
      preview.select();
    }
    showToast(result.ok ? "已复制核对报告" : "浏览器限制了剪贴板访问，已选中文字供手动复制", result.ok ? "success" : "warning");
  }, " ekl-btn--primary");
  const download = action("下载 .md 文件", "download", async () => {
    if (staleDraft) return;
    const filename = makeExportFilename(model.ledger.session.title);
    const result = await downloadMarkdownFile(filename, preview.value, ctx);
    if (!result.ok) {
      preview.focus();
      preview.select();
    }
    showToast(result.confirmedPath ? `已保存到 ${result.confirmedPath}`
      : (result.ok ? `已请求下载「${result.filename}」` : `导出失败（${result.error}），文字已选中`), result.ok ? "success" : "warning");
  });
  action("保存核对快照", "save", () => { void saveCurrentSnapshot(); });
  const reset = action("更新报告并替换编辑内容", "refresh", () => {
    setPreview(report.markdown);
    staleDraft = false;
    showStatus();
  });
  controls.appendChild(actions);
  node.appendChild(controls);
  node.appendChild(preview);

  function setPreview(markdown) {
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = preview;
    preview.value = markdown;
    loadedMarkdown = markdown;
    if (typeof preview.setSelectionRange === "function" && typeof selectionStart === "number") {
      preview.setSelectionRange(Math.min(selectionStart, markdown.length), Math.min(selectionEnd, markdown.length), selectionDirection);
    }
    preview.scrollTop = scrollTop || 0;
    preview.scrollLeft = scrollLeft || 0;
  }
  function showStatus() {
    const edited = preview.value !== loadedMarkdown;
    copy.disabled = staleDraft;
    download.disabled = staleDraft;
    reset.hidden = !edited;
    notice.textContent = staleDraft ? "勾选范围或取证结果已更新。编辑内容仍在，更新报告后可复制或下载。" : previewNotice;
  }
  let previewNotice = "";
  preview.addEventListener("input", () => {
    if (preview.value === loadedMarkdown && staleDraft) {
      setPreview(report.markdown);
      staleDraft = false;
    }
    showStatus();
  });

  function update(state) {
    model = state;
    const current = [state.ledger, [...state.selectedCommandIds].join("\0"), [...state.selectedClaimIds].join("\0"), state.includeClaimAudit, state.includeFailureOutput, state.hasMoreHistory];
    if (previousState?.every((value, index) => value === current[index])) return;
    previousState = current;
    report = buildExportReport({ ...state, exportedAt: previewTime });
    audit.checked = state.includeClaimAudit;
    output.checked = state.includeFailureOutput;
    info.textContent = `导出范围：已选 ${report.commands.length} / 共 ${state.ledger.commands.length} 条命令 · ${report.claims.length} 条声明`;
    const estimate = fitSnapshotToBudget({
      ...report, sessionId: state.ledger.session.id, sessionTitle: state.ledger.session.title,
      cwd: state.ledger.session.cwd, totalCommands: state.ledger.commands.length,
    });
    previewNotice = estimate.truncated ? `保存快照时会裁剪。${snapshotCountLabel(estimate)}。`
      : "快照保存按当前勾选项生成的核对内容。";
    if (preview.value === loadedMarkdown) {
      if (loadedMarkdown !== report.markdown) setPreview(report.markdown);
      staleDraft = false;
    } else staleDraft = loadedMarkdown !== report.markdown;
    showStatus();
  }
  return { node, update };
}
