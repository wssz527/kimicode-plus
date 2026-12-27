import { cleanString, generateId, normalizeTags } from "../model/excerpt.js";
import { extractTemplateVariables, MAX_PROMPTS, renderTemplate } from "../state/prompts.js";
import { copyText } from "../services/clipboard.js";
import { createIcon, el } from "./dom.js";

function reportStorageLoadFailed(store) {
  if (typeof store.notifyStorageLoadFailed === "function") {
    store.notifyStorageLoadFailed();
  } else {
    store.setNotice("danger", store.storageLoadNotice, 0, {
      label: "重新加载",
      run: () => void store.reloadPersistedState?.(),
    });
  }
}

export function renderPromptEditor(doc, container, store) {
  const {
    state, notifyAll, mutatePrompts, setNotice, insertPromptText,
    submitVariableFill, copyVariableFill, cancelVariableFill,
  } = store;
  if (state.variableFill) {
    const vf = state.variableFill;
    const box = el(doc, "div", "ekdp-snip-form");
    box.appendChild(el(doc, "div", "ekdp-snip-card-title", `填写模板变量：${vf.title}`));
    for (const name of vf.vars) {
      const label = el(doc, "label", "ekdp-snip-label", name);
      const inp = el(doc, "input", "ekdp-snip-input");
      inp.placeholder = `输入 ${name}…`;
      inp.value = vf.values[name] || "";
      inp.addEventListener("input", () => {
        vf.values[name] = inp.value;
      });
      label.appendChild(inp);
      box.appendChild(label);
    }
    const row = el(doc, "div", "ekdp-snip-actions");
    const cancelBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "取消");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      if (typeof cancelVariableFill === "function") {
        cancelVariableFill(vf);
      } else if (state.variableFill === vf) {
        state.variableFill = null;
        notifyAll();
      }
    });
    const copyBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "复制");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", async () => {
      const rendered = renderTemplate(vf.body, vf.values);
      if (typeof copyVariableFill === "function") {
        await copyVariableFill(doc, vf, rendered);
      } else {
        const ok = await copyText(doc, rendered);
        setNotice(ok ? "ok" : "warn", ok ? "已复制填充后的提示词到剪贴板，可直接粘贴。" : "剪贴板写入受限，未能复制，已保留当前填写内容。");
      }
    });
    const goBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", "填充并插入输入框");
    goBtn.type = "button";
    goBtn.disabled = Boolean(vf.submitting);
    goBtn.addEventListener("click", async () => {
      if (vf.submitting || state.variableFill !== vf) return;
      const wasFocused = doc.activeElement === goBtn;
      const rendered = renderTemplate(vf.body, vf.values);
      const pending = submitVariableFill(doc, vf, rendered);
      if (vf.submitting) goBtn.disabled = true;
      try {
        await pending;
      } finally {
        if (goBtn.isConnected !== false) {
          goBtn.disabled = Boolean(vf.submitting);
          if (wasFocused && !vf.submitting && state.variableFill === vf && (!doc.activeElement || doc.activeElement === doc.body)) {
            goBtn.focus?.();
          }
        }
      }
    });
    row.append(cancelBtn, copyBtn, goBtn);
    box.appendChild(row);
    container.appendChild(box);
  }

  if (state.editingPrompt) {
    const draft = state.editingPrompt;
    const form = el(doc, "div", "ekdp-snip-form");
    form.appendChild(el(doc, "div", "ekdp-snip-card-title", draft.id ? "编辑提示词" : "新建提示词"));

    const titleLabel = el(doc, "label", "ekdp-snip-label", "标题");
    const titleInput = el(doc, "input", "ekdp-snip-input");
    titleInput.placeholder = "例如：并发竞态排查模板";
    titleInput.value = draft.title;
    titleInput.addEventListener("input", () => { draft.title = titleInput.value; });
    titleLabel.appendChild(titleInput);
    form.appendChild(titleLabel);

    const pair = el(doc, "div", "ekdp-snip-form-row");
    const catLabel = el(doc, "label", "ekdp-snip-label", "分类");
    const catInput = el(doc, "input", "ekdp-snip-input");
    catInput.placeholder = "审查 / 调试 / 交付";
    catInput.value = draft.category;
    catInput.addEventListener("input", () => { draft.category = catInput.value; });
    catLabel.appendChild(catInput);

    const tagsLabel = el(doc, "label", "ekdp-snip-label", "标签（逗号分隔）");
    const tagsInput = el(doc, "input", "ekdp-snip-input");
    tagsInput.placeholder = "review, go";
    tagsInput.value = draft.tagsText;
    tagsInput.addEventListener("input", () => { draft.tagsText = tagsInput.value; });
    tagsLabel.appendChild(tagsInput);
    pair.append(catLabel, tagsLabel);
    form.appendChild(pair);

    const bodyLabel = el(doc, "label", "ekdp-snip-label", "提示词正文（支持 {{变量名}} 占位符）");
    const bodyArea = el(doc, "textarea", "ekdp-snip-textarea");
    bodyArea.placeholder = "输入提示词内容，使用 {{模块名}} 可在插入前弹窗填空…";
    bodyArea.value = draft.body;
    bodyArea.addEventListener("input", () => { draft.body = bodyArea.value; });
    bodyLabel.appendChild(bodyArea);
    form.appendChild(bodyLabel);

    const actions = el(doc, "div", "ekdp-snip-actions");
    const cancelBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "取消");
    cancelBtn.type = "button";
    cancelBtn.disabled = Boolean(draft.saving);
    cancelBtn.addEventListener("click", () => {
      if (store.disposed || draft.saving) return;
      state.editingPrompt = null;
      notifyAll();
    });
    const saveBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", draft.saving ? "保存中…" : "保存");
    saveBtn.type = "button";
    saveBtn.disabled = Boolean(draft.saving);
    if (draft.saving) saveBtn.setAttribute("aria-busy", "true");
    saveBtn.addEventListener("click", async () => {
      if (store.disposed || draft.saving || state.editingPrompt !== draft) return;
      const title = cleanString(draft.title, 80);
      const body = String(draft.body ?? "").trim().slice(0, 8000);
      if (!title || !body) {
        setNotice("warn", "请填写提示词标题和正文。");
        return;
      }
      if (store.storageLoadFailed) {
        reportStorageLoadFailed(store);
        return;
      }
      if (store.storageReady === false) {
        setNotice("warn", "正在加载已保存的内容，请稍后再保存。");
        return;
      }
      draft.saving = true;
      saveBtn.disabled = true;
      cancelBtn.disabled = true;
      saveBtn.textContent = "保存中…";
      saveBtn.setAttribute("aria-busy", "true");
      let savedList = null;
      try {
        savedList = await mutatePrompts(list => {
          if (draft.id && !list.some(p => p.id === draft.id)) return null;
          const idx = list.findIndex(p => p.id === (draft.id || ""));
          // The draft was captured when the form opened; committed changes
          // that happened since (pin/unpin, uses) live only on the latest
          // list record. Overwrite only the fields the form actually edits.
          const existing = idx >= 0 ? list[idx] : null;
          const entry = {
            ...(existing ?? {}),
            id: existing?.id || draft.id || generateId("pr"),
            title,
            category: cleanString(draft.category, 24) || "通用",
            tags: normalizeTags(draft.tagsText),
            body,
            updatedAt: Date.now(),
            pinned: existing ? existing.pinned : Boolean(draft.pinned),
            useCount: existing ? (existing.useCount || 0) : (draft.useCount || 0),
          };
          const next = [...list];
          if (idx >= 0) {
            next[idx] = entry;
          } else {
            next.unshift(entry);
            if (next.length > MAX_PROMPTS) next.length = MAX_PROMPTS;
          }
          return next;
        });
      } catch {
        draft.saving = false;
        if (store.disposed) return;
        if (saveBtn.isConnected !== false) {
          saveBtn.disabled = false;
          cancelBtn.disabled = false;
          saveBtn.textContent = "保存";
          saveBtn.removeAttribute("aria-busy");
        }
        setNotice("danger", "保存失败，已保留编辑内容，请重试。");
        return;
      }
      draft.saving = false;
      if (store.disposed) return;
      if (saveBtn.isConnected !== false) {
        saveBtn.disabled = false;
        cancelBtn.disabled = false;
        saveBtn.textContent = "保存";
        saveBtn.removeAttribute("aria-busy");
      }
      if (store.storageLoadFailed) {
        reportStorageLoadFailed(store);
        return;
      }
      if (!Array.isArray(savedList)) {
        setNotice("danger", "未能保存，已保留编辑内容，请重试。");
        return;
      }
      if (draft.id && !savedList.some(p => p.id === draft.id)) {
        setNotice("warn", "该提示词已被删除，无法保存修改。");
        return;
      }
      if (state.editingPrompt === draft) {
        state.editingPrompt = null;
        notifyAll();
      }
      setNotice("ok", `已保存提示词「${title}」。`);
    });
    actions.append(cancelBtn, saveBtn);
    form.appendChild(actions);
    container.appendChild(form);
  }
}

export function createPromptCard(doc, item, store) {
  const { state, notifyAll, mutatePrompts, setNotice, handleUsePrompt } = store;

  const card = el(doc, "article", "ekdp-snip-card");
  const head = el(doc, "div", "ekdp-snip-card-head");
  const left = el(doc, "div", "");
  left.appendChild(el(doc, "div", "ekdp-snip-card-title", item.title));
  const meta = el(doc, "div", "ekdp-snip-card-meta");
  meta.appendChild(el(doc, "span", "ekdp-snip-badge", item.category));
  const vars = extractTemplateVariables(item.body);
  if (vars.length > 0) {
    meta.appendChild(el(doc, "span", "ekdp-snip-badge ekdp-snip-badge--accent", `${vars.length} 个变量`));
  }
  for (const tag of item.tags.slice(0, 3)) {
    meta.appendChild(el(doc, "span", "ekdp-snip-badge", `#${tag}`));
  }
  left.appendChild(meta);
  head.appendChild(left);

  const pinBtn = el(doc, "button", `ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs${item.pinned ? " ekdp-snip-badge--accent" : ""}`);
  pinBtn.type = "button";
  pinBtn.title = item.pinned ? "取消置顶" : "置顶到输入框快捷菜单";
  pinBtn.appendChild(createIcon(doc, "pin", 13));
  let pinning = false;
  pinBtn.addEventListener("click", async () => {
    if (store.disposed || pinning) return;
    if (store.storageLoadFailed) {
      reportStorageLoadFailed(store);
      return;
    }
    pinning = true;
    pinBtn.disabled = true;
    try {
      await mutatePrompts(list => list.map(p => (p.id === item.id ? { ...p, pinned: !p.pinned } : p)));
      if (store.disposed) return;
      if (store.storageLoadFailed) {
        reportStorageLoadFailed(store);
        return;
      }
    } catch {
      if (store.disposed) return;
      setNotice("danger", "置顶未能保存，请稍后重试。");
    } finally {
      pinning = false;
      if (!store.disposed && pinBtn.isConnected !== false) pinBtn.disabled = false;
    }
  });
  head.appendChild(pinBtn);
  card.appendChild(head);

  card.appendChild(el(doc, "div", "ekdp-snip-preview", item.body));

  const actions = el(doc, "div", "ekdp-snip-actions");
  const insertBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs");
  insertBtn.type = "button";
  insertBtn.appendChild(createIcon(doc, "send", 12));
  insertBtn.appendChild(el(doc, "span", "", vars.length > 0 ? "填空插入" : "插入输入框"));
  insertBtn.addEventListener("click", () => handleUsePrompt(doc, item, { anchorEl: null }));

  const copyBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
  copyBtn.type = "button";
  copyBtn.appendChild(createIcon(doc, "copy", 12));
  copyBtn.appendChild(el(doc, "span", "", "复制"));
  copyBtn.addEventListener("click", async () => {
    if (store.disposed) return;
    const ok = await copyText(doc, item.body);
    if (store.disposed) return;
    setNotice(ok ? "ok" : "warn", ok ? "已复制提示词原文。" : "剪贴板写入受限。");
  });

  const editBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs");
  editBtn.type = "button";
  editBtn.title = "编辑";
  editBtn.appendChild(createIcon(doc, "edit", 13));
  editBtn.addEventListener("click", () => {
    if (store.disposed) return;
    if (state.variableFill?.notice && state.notice === state.variableFill.notice) {
      state.notice = null;
    }
    state.editingPrompt = {
      id: item.id,
      title: item.title,
      category: item.category,
      tagsText: item.tags.join(", "),
      body: item.body,
      pinned: item.pinned,
      useCount: item.useCount,
    };
    state.variableFill = null;
    notifyAll();
  });

  const delBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--danger ekdp-snip-btn--xs");
  delBtn.type = "button";
  delBtn.title = "删除";
  delBtn.appendChild(createIcon(doc, "trash", 13));
  let deleting = false;
  delBtn.addEventListener("click", async () => {
    if (store.disposed || deleting) return;
    if (store.storageLoadFailed) {
      reportStorageLoadFailed(store);
      return;
    }
    deleting = true;
    delBtn.disabled = true;
    let savedList = null;
    try {
      savedList = await mutatePrompts(list => list.filter(p => p.id !== item.id));
      if (store.disposed) return;
      if (store.storageLoadFailed) {
        reportStorageLoadFailed(store);
        return;
      }
      if (!Array.isArray(savedList)) {
        setNotice("danger", "删除未能完成，请稍后重试。");
        return;
      }
    } catch {
      if (store.disposed) return;
      setNotice("danger", "删除未能完成，请稍后重试。");
      return;
    } finally {
      deleting = false;
      if (!store.disposed && delBtn.isConnected !== false) delBtn.disabled = false;
    }
    if (state.editingPrompt?.id === item.id) {
      state.editingPrompt = null;
      notifyAll();
    }
    setNotice("ok", `已删除「${item.title}」。`);
  });

  actions.append(editBtn, delBtn, copyBtn, insertBtn);
  card.appendChild(actions);
  return card;
}
