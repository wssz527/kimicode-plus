import { CHEVRON_DOWN_ICON, EXTERNAL_ICON, REFRESH_ICON, el, makeSvg, replacePreservingView } from "./dom.js";

const DEFAULT_TEMPLATE = "## 目标\n\n## 进展\n\n## 决定\n\n## 文件\n\n## 验证\n\n## 待办\n\n## 限制\n";
const errText = err => String(err?.message || err || "未知错误");
const utf8Bytes = s => (typeof TextEncoder === "function" ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length);

function validatePreview(input, res) {
  if (!res || typeof res !== "object" || res.error || res.ok === false || res.success === false) return "预览结果无效，已拒绝提交。";
  if (res.newSession !== true) return "预览未确认为新建会话，已拒绝。";
  if (String(res.targetId ?? "").trim() !== "") return "预览包含目标会话，不是新建会话，已拒绝。";
  if (res.mode !== input.mode) return "预览模式不一致，已拒绝。";
  if (typeof res.text !== "string" || res.text !== input.text) return "预览正文与当前内容不一致，已拒绝。";
  if (typeof res.bytes !== "number" || !Number.isFinite(res.bytes) || res.bytes !== utf8Bytes(input.text)) return "预览大小与正文不一致，已拒绝。";
  if ((res.cwd ?? "") !== (input.cwd ?? "") || res.model || res.title) return "预览目录与指定目录不一致，已拒绝。";
  return "";
}

export function createQuickHandoff({ ctx }) {
  const s = { open: false, sourceId: "", sourceTitle: "", drifted: false, text: DEFAULT_TEMPLATE, cwd: "", cwdTouched: false, reading: false, busy: "", readSeq: 0, editGen: 0, preview: null, createdId: "", notice: null };
  let disposed = false, hostSection = null;

  const activeId = () => {
    try {
      const id = typeof ctx.sessions?.activeId === "function" ? ctx.sessions.activeId() : ctx.activeSessionId?.();
      return typeof id === "string" ? id.trim() : id == null ? "" : null;
    } catch { return null; }
  };
  const canHandoff = () => typeof ctx?.handoff?.preview === "function" && typeof ctx?.handoff?.commit === "function";
  const canRead = () => typeof ctx?.core?.request === "function";
  const invalidate = () => { s.preview = null; s.editGen += 1; };
  const redraw = () => { if (!disposed && hostSection?.isConnected) replacePreservingView(hostSection, build(hostSection.ownerDocument)); };
  const notify = (tone, text) => { s.notice = { tone, text }; redraw(); };
  const startOp = kind => { s.readSeq += 1; s.reading = false; s.busy = kind; s.preview = null; s.notice = null; s.createdId = ""; redraw(); };

  function lockSource(nextId) {
    if (s.busy) return;
    const changed = nextId !== s.sourceId;
    s.sourceId = nextId;
    s.drifted = false;
    if (!changed) return;
    s.sourceTitle = ""; s.readSeq += 1; s.reading = false; s.notice = null;
    if (!s.cwdTouched) s.cwd = "";
    invalidate();
  }

  function checkSource(action) {
    if (s.sourceId !== null && activeId() === s.sourceId) { s.drifted = false; return true; }
    s.drifted = true; s.preview = null;
    notify("error", `当前会话已切换，已停止${action}。请切回原会话，或点「使用当前会话」后重新预览。`);
    return false;
  }

  async function onReadSource() {
    if (disposed || s.reading || s.busy || !s.sourceId || !canRead() || !checkSource("读取来源")) return;
    const locked = s.sourceId, seq = ++s.readSeq;
    s.reading = true; s.notice = null; redraw();
    try {
      const view = await ctx.core.request("sessions.view", { id: locked });
      if (disposed || seq !== s.readSeq) return;
      s.reading = false;
      if (s.sourceId !== locked || activeId() !== locked) { s.drifted = true; s.preview = null; return notify("warn", "来源已切换，已忽略旧结果，草稿已保留。"); }
      const ids = [view?.session?.id, view?.session?.sessionId, view?.session?.session_id, view?.id, view?.sessionId, view?.session_id].map(v => String(v ?? "").trim()).filter(Boolean);
      if (!ids.length || ids.some(id => id !== locked)) return notify("error", "读取到的不是当前来源会话，已忽略。");
      const title = String(view?.session?.title ?? view?.session?.name ?? view?.title ?? "").trim();
      const cwd = String(view?.session?.cwd ?? view?.session?.workingDirectory ?? view?.session?.workdir ?? view?.cwd ?? "").trim();
      s.sourceTitle = title;
      if (cwd && !s.cwdTouched && cwd !== s.cwd) { s.cwd = cwd; invalidate(); }
      notify("ok", title || cwd ? "已读取来源标题和目录，未带入聊天正文。" : "未读到标题或目录，可手动填写。");
    } catch (err) {
      if (!disposed && seq === s.readSeq) { s.reading = false; notify("error", `读取来源失败，${errText(err)}`); }
    }
  }

  async function onPreview() {
    if (disposed || s.busy || !canHandoff() || !checkSource("预览交接")) return;
    const text = s.text.trim();
    const headers = new Set(DEFAULT_TEMPLATE.split("\n"));
    if (!text.split("\n").some(line => !headers.has(line.trim()))) return notify("error", "请先填写或粘贴交接正文。");
    const cwd = s.cwd.trim(), input = cwd ? { text, mode: "normal", cwd } : { text, mode: "normal" };
    const locked = s.sourceId, gen = s.editGen;
    startOp("preview");
    try {
      const res = await ctx.handoff.preview({ ...input });
      if (disposed) return;
      s.busy = "";
      if (s.sourceId !== locked || activeId() !== locked) { s.drifted = true; return notify("error", "来源已切换，本次预览已作废。"); }
      if (s.editGen !== gen || s.text.trim() !== input.text || s.cwd.trim() !== (input.cwd || "")) return notify("warn", "内容或目录已修改，预览已失效，请重新预览。");
      const mismatch = validatePreview(input, res);
      if (mismatch) return notify("error", mismatch);
      s.preview = { input: Object.freeze({ ...input }), res, sourceId: locked, editGen: gen };
      redraw();
    } catch (err) {
      if (!disposed) { s.busy = ""; notify("error", `预览失败，${errText(err)}`); }
    }
  }

  async function onCommit() {
    if (disposed || s.busy || !s.preview || !canHandoff() || !checkSource("创建新会话")) return;
    const snap = s.preview;
    if (snap.sourceId !== s.sourceId || snap.editGen !== s.editGen || snap.input.text !== s.text.trim() || (snap.input.cwd || "") !== s.cwd.trim()) {
      s.preview = null;
      return notify("warn", "内容已改动，请重新预览后再发送。");
    }
    startOp("commit");
    try {
      const receipt = await ctx.handoff.commit({ ...snap.input });
      if (disposed) return;
      s.busy = "";
      const sid = typeof receipt?.sessionId === "string" ? receipt.sessionId.trim() : "";
      const createdOk = receipt && !receipt.error && !receipt.deliveryUnknown && !receipt.delivery_unknown && receipt.ok !== false && receipt.success !== false
        && (receipt.session_id === undefined || receipt.session_id === sid) && (receipt.created === undefined || receipt.created === true);
      if (createdOk && sid && (!snap.sourceId || sid !== snap.sourceId)) {
        s.createdId = sid;
        notify("ok", "已创建新会话，可点击下方按钮打开。");
      } else if (receipt && typeof receipt === "object" && receipt.created === false) {
        notify("warn", "未创建新会话，未重复发送，请先核对会话列表。");
      } else {
        notify("warn", "无法确认是否已创建或送达，不会自动重发，请先核对会话列表，不要重复发送。");
      }
    } catch (err) {
      if (!disposed) { s.busy = ""; notify("warn", `未收到送达确认（${errText(err)}）。不会自动重发，请先核对会话列表，不要重复发送。`); }
    }
  }

  async function onCopy() {
    if (disposed) return;
    if (!s.text.trim()) return notify("error", "正文为空，无可复制内容。");
    try {
      const doc = hostSection?.ownerDocument, clip = doc?.defaultView?.navigator?.clipboard || globalThis.navigator?.clipboard;
      if (clip?.writeText) await clip.writeText(s.text);
      else throw new Error("请手动选择并复制正文");
      if (!disposed) notify("ok", "已复制交接正文。");
    } catch (err) { if (!disposed) notify("error", `复制失败，${errText(err)}`); }
  }

  async function onOpenCreated() {
    if (disposed || !s.createdId || typeof ctx?.sessions?.open !== "function") return;
    try { await ctx.sessions.open(s.createdId); } catch (err) { if (!disposed) notify("error", `打开新会话失败，${errText(err)}`); }
  }

  function build(doc) {
    const toggle = el(doc, "button", { type: "button", class: "rl-adv-toggle", "aria-expanded": String(s.open), "data-rl-focus": "qh-toggle", onClick: () => { s.open = !s.open; if (s.open && !s.bound) { s.bound = true; lockSource(activeId()); } redraw(); } }, [
      el(doc, "span", { class: "rl-section-title" }, ["交给新会话", el(doc, "span", { class: "rl-pill", text: "轻量" })]),
      el(doc, "span", { class: `rl-adv-chevron${s.open ? " is-open" : ""}` }, [makeSvg(doc, CHEVRON_DOWN_ICON, 14)]),
    ]);
    if (!s.open) return [toggle];
    const handoffReady = canHandoff(), committing = s.busy === "commit", drifted = s.drifted || s.sourceId === null || activeId() !== s.sourceId;
    const sourceText = s.sourceId ? `来源 ${s.sourceTitle ? `${s.sourceTitle}（${s.sourceId}）` : s.sourceId}` : "当前无会话，可直接编辑或粘贴旧方案。";
    const onEdit = fn => e => { const had = Boolean(s.preview); fn(e.target.value); invalidate(); if (had) redraw(); };
    const body = [
      el(doc, "div", { class: "rl-qh-meta" }, [
        el(doc, "div", { class: "rl-subtitle", text: sourceText }),
        el(doc, "div", { class: "rl-head-actions" }, [
          s.sourceId && canRead() ? el(doc, "button", { type: "button", class: "rl-btn mini", disabled: s.reading || Boolean(s.busy), onClick: onReadSource }, [makeSvg(doc, REFRESH_ICON, 11), s.reading ? "读取中…" : "读取来源信息"]) : null,
          drifted ? el(doc, "button", { type: "button", class: "rl-btn mini warn", disabled: Boolean(s.busy), text: "使用当前会话", onClick: () => { lockSource(activeId()); redraw(); } }) : null,
        ]),
      ]),
      !handoffReady ? el(doc, "div", { class: "rl-banner warn", text: "当前暂不支持直接交接，可先编辑并复制正文。" }) : null,
      s.notice ? el(doc, "div", { class: `rl-banner ${s.notice.tone}`, role: "status", text: s.notice.text }) : null,
      el(doc, "label", { class: "rl-field" }, [
        el(doc, "span", { class: "rl-label", text: "目标目录（可选）" }),
        el(doc, "input", { type: "text", class: "rl-input", value: s.cwd, disabled: committing, placeholder: "留空使用默认目录，或点上方读取来源", "data-rl-focus": "qh-cwd", onInput: onEdit(v => { s.cwd = v; s.cwdTouched = true; }) }),
      ]),
      el(doc, "label", { class: "rl-field" }, [
        el(doc, "span", { class: "rl-label" }, [
          "交接正文（可粘贴旧方案）",
          el(doc, "button", { type: "button", class: "rl-btn mini quiet", disabled: committing, text: "重置模板", onClick: () => { s.text = DEFAULT_TEMPLATE; invalidate(); redraw(); } }),
        ]),
        el(doc, "textarea", { class: "rl-textarea", value: s.text, disabled: committing, placeholder: "填写目标、进展、决定、文件、验证、待办、限制，或粘贴旧方案…", "data-rl-focus": "qh-text", "data-rl-scroll": "qh-text", onInput: onEdit(v => { s.text = v; }) }),
      ]),
      el(doc, "div", { class: "rl-head-actions" }, [
        handoffReady ? el(doc, "button", { type: "button", class: "rl-btn primary", disabled: Boolean(s.busy), text: s.busy === "preview" ? "预览中…" : (committing ? "创建中…" : "预览交接"), onClick: onPreview }) : null,
        el(doc, "button", { type: "button", class: handoffReady ? "rl-btn" : "rl-btn primary", disabled: committing, text: "复制正文", onClick: onCopy }),
      ]),
    ];
    if (s.preview) {
      const { input, res } = s.preview;
      body.push(el(doc, "div", { class: "rl-qh-confirm" }, [
        el(doc, "div", { class: "rl-section-head" }, [el(doc, "strong", { style: "font-size:12px", text: "确认发送" }), el(doc, "span", { class: "rl-pill accent", text: `新会话 · ${res.bytes} 字节` })]),
        res.title ? el(doc, "div", { class: "rl-qh-kv", text: `标题 ${res.title}` }) : null,
        el(doc, "div", { class: "rl-qh-kv", text: `目录 ${res.cwd || input.cwd || "默认目录"}` }),
        el(doc, "div", { class: "rl-qh-kv", text: `模型 ${res.model || "默认模型"}` }),
        el(doc, "pre", { class: "rl-preview-box", "data-rl-scroll": "qh-preview", text: res.text }),
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", { type: "button", class: "rl-btn ok", disabled: Boolean(s.busy), text: "创建并发送", onClick: onCommit }),
          el(doc, "button", { type: "button", class: "rl-btn quiet", disabled: Boolean(s.busy), text: "取消", onClick: () => { s.preview = null; redraw(); } }),
        ]),
      ]));
    }
    if (s.createdId) {
      const canOpen = typeof ctx?.sessions?.open === "function";
      body.push(el(doc, "div", { class: "rl-head-actions" }, [
        el(doc, "button", { type: "button", class: "rl-btn ok", disabled: !canOpen, title: s.createdId, onClick: onOpenCreated }, [makeSvg(doc, EXTERNAL_ICON, 12), canOpen ? "打开新会话" : `已创建 ${s.createdId}`]),
      ]));
    }
    return [toggle, el(doc, "div", { class: "rl-adv-body" }, body)];
  }

  return {
    render(doc) { hostSection = el(doc, "section", { class: "rl-section rl-qh" }, build(doc)); return hostSection; },
    dispose() { disposed = true; hostSection = null; },
  };
}
