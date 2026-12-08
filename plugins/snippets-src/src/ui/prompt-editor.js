import { cleanString, generateId, normalizeTags } from "../model/excerpt.js";
import { extractTemplateVariables, MAX_PROMPTS, renderTemplate } from "../state/prompts.js";
import { copyText } from "../services/clipboard.js";
import { createIcon, el } from "./dom.js";

export function renderPromptEditor(doc, container, store) {
  const { state, notifyAll, mutatePrompts, setNotice, insertPromptText } = store;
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
      state.variableFill = null;
      notifyAll();
    });
    const goBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", "填充并插入输入框");
    goBtn.type = "button";
    goBtn.addEventListener("click", () => {
      const rendered = renderTemplate(vf.body, vf.values);
      const pid = vf.promptId;
      const anchorEl = vf.anchorEl;
      state.variableFill = null;
      notifyAll();
      void insertPromptText(doc, rendered, pid, anchorEl);
    });
    row.append(cancelBtn, goBtn);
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
    cancelBtn.addEventListener("click", () => {
      state.editingPrompt = null;
      notifyAll();
    });
    const saveBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", "保存");
    saveBtn.type = "button";
    saveBtn.addEventListener("click", async () => {
      const title = cleanString(draft.title, 80);
      const body = String(draft.body ?? "").trim().slice(0, 8000);
      if (!title || !body) {
        setNotice("warn", "请填写提示词标题和正文。");
        return;
      }
      if (store.storageLoadFailed) {
        setNotice("danger", store.storageLoadNotice, 0);
        return;
      }
      try {
        const savedList = await mutatePrompts(list => {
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
        if (store.storageLoadFailed) {
          setNotice("danger", store.storageLoadNotice, 0);
          return;
        }
        if (draft.id && (!Array.isArray(savedList) || !savedList.some(p => p.id === draft.id))) {
          setNotice("warn", "该提示词已被删除，无法保存修改。");
          return;
        }
      } catch (err) {
        setNotice("danger", `保存提示词失败：${err?.message || err}`);
        return;
      }
      state.editingPrompt = null;
      notifyAll();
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
  pinBtn.addEventListener("click", async () => {
    if (store.storageLoadFailed) {
      setNotice("danger", store.storageLoadNotice, 0);
      return;
    }
    try {
      await mutatePrompts(list => list.map(p => (p.id === item.id ? { ...p, pinned: !p.pinned } : p)));
      if (store.storageLoadFailed) {
        setNotice("danger", store.storageLoadNotice, 0);
        notifyAll();
        return;
      }
    } catch (err) {
      setNotice("danger", `保存置顶状态失败：${err?.message || err}`);
      notifyAll();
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
    const ok = await copyText(doc, item.body);
    setNotice(ok ? "ok" : "warn", ok ? "已复制提示词原文。" : "剪贴板写入受限。");
  });

  const editBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs");
  editBtn.type = "button";
  editBtn.title = "编辑";
  editBtn.appendChild(createIcon(doc, "edit", 13));
  editBtn.addEventListener("click", () => {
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
  delBtn.addEventListener("click", async () => {
    if (store.storageLoadFailed) {
      setNotice("danger", store.storageLoadNotice, 0);
      return;
    }
    if (state.editingPrompt?.id === item.id) {
      state.editingPrompt = null;
    }
    try {
      await mutatePrompts(list => list.filter(p => p.id !== item.id));
      if (store.storageLoadFailed) {
        setNotice("danger", store.storageLoadNotice, 0);
        return;
      }
    } catch (err) {
      setNotice("danger", `删除提示词失败：${err?.message || err}`);
      return;
    }
    setNotice("ok", `已删除「${item.title}」。`);
  });

  actions.append(editBtn, delBtn, copyBtn, insertBtn);
  card.appendChild(actions);
  return card;
}
