import { normalizeModelOptions, resolveEffectiveDefaultModel } from "../../../build/shared/models.js";
import { PLUGIN_ID, ENTRY_ID, COMMAND_OPEN, COMMAND_CAPTURE, SYNC_EVENT, OFFICIAL_CONFIG_EVENT,
  ACTIVE_SESSION_EVENT, nextId } from "../model/identity.js";
import { HISTORY_LIMIT, EVAL_DEBOUNCE_MS } from "../model/limits.js";
import { matchProfileForDirectory, normalizeDirectoryPath } from "../model/path-match.js";
import { isPoolV2, normalizeProfile, validateProfile, computeProfileDiff, parseOptionalPositiveInt, validateRollbackTarget } from "../model/profile-diff.js";
import { readTimeoutMs as resolvePoolTimeoutMs } from "../model/timeout.js";
import { BROADCAST_ORIGIN_ID, broadcastConfigEvents, errorText, extractSessionCwd, getActiveSessionId, normalizeLiveConfigSnapshot } from "../services/config.js";
import { createProfileStorage, SETTINGS_KEY, HISTORY_KEY } from "../services/storage.js";
import { runApplySteps } from "../state/apply-transaction.js";
import { cloneProfileToDraft, draftToProfile } from "../state/editor.js";
import { displayBasename, formatDateTime, LAYERS_ICON_PATH, truncateText } from "../ui/common.js";
import { mountProfileBanner } from "../ui/banner.js";
import { createPanel } from "../ui/panel.js";

export { PLUGIN_ID, ENTRY_ID, COMMAND_OPEN, COMMAND_CAPTURE, resolveEffectiveDefaultModel, resolvePoolTimeoutMs };
export { isConflictError } from "../services/config.js";
export { normalizeDirectoryPath, isDirectoryMatch, matchProfileForDirectory } from "../model/path-match.js";
export { normalizeProfile, validateProfile, computeProfileDiff, resolvePoolTimeoutWrite, secondsToTimeoutMinutes,
  buildAgentPoolSetPayload, buildAgentRulesSetPayload, validateRollbackTarget,
  isPoolV2, normalizePoolProviders, samePoolProviders } from "../model/profile-diff.js";

export async function activate(ctx) {
  let disposed = false;
  let panelHandle = null;
  let floatingHandle = null;
  let floatingRender = null;
  let evalTimer = null;
  let noticeTimer = null;
  let evalSeq = 0;
  let liveFetchSeq = 0;
  let modelFetchSeq = 0;
  let draftEpoch = 0;
  let inspectEpoch = 0;
  let liveRead = null;

  const panelRenderers = new Set();
  const subscriptions = [];
  let configChannel;
  const registeredCommands = [];
  const ignoredSessionKeys = new Set();
  const ignoredDirKeys = new Map();

  const state = {
    profiles: [],
    settings: { autoPrompt: true },
    history: [],
    models: [],
    modelIndex: new Map(),
    modelChoiceObservers: new Set(),
    settingsSaving: false,
    modelsError: null,
    live: null,
    liveLoading: false,
    liveError: null,
    liveFetchCwd: "",
    activeSessionId: getActiveSessionId(ctx),
    activeCwd: "",
    matched: null,
    matchedDiff: null,
    view: "list",
    editingId: null,
    editorSource: "new",
    draft: null,
    draftErrors: [],
    confirmDeleteId: null,
    inspectProfileId: null,
    inspectMode: "diff",
    previewSnapshot: null,
    applyRun: null,
    lastRollback: null,
    confirmRollback: false,
    notice: null,
    capturing: false,
  };

  const storage = createProfileStorage(ctx.storage, normalizeProfile, () => !disposed);
  const diffByProfile = new WeakMap();
  function cachedDiff(profile, live) {
    if (!profile || !live) return null;
    const revision = JSON.stringify([live.defaultModel, live.pool?.poolVersion, live.pool?.revision, live.rules?.revision]);
    const previous = diffByProfile.get(profile);
    if (previous && (previous.live === live || (live.pool?.revision && live.rules?.revision && previous.revision === revision))) return previous.diff;
    const diff = computeProfileDiff(profile, live);
    diffByProfile.set(profile, { live, revision, diff });
    return diff;
  }

  function setNotice(tone, text, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text ? { tone, text } : null;
    notifyUI("notice");
    if (text && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (disposed) return;
        state.notice = null;
        notifyUI("notice");
      }, ttlMs);
    }
  }

  async function loadStorage() {
    if (disposed || !ctx.storage?.get) return;
    const [profiles, settings, history] = await Promise.allSettled([
      storage.load(), ctx.storage.get(SETTINGS_KEY), ctx.storage.get(HISTORY_KEY),
    ]);
    if (disposed) return;
    if (profiles.status === "fulfilled") {
      state.profiles = profiles.value.profiles;
      if (profiles.value.migrationError) setNotice("warn", `旧方案仍可读取，迁移尚未完成：${errorText(profiles.value.migrationError)}`, 0);
    } else setNotice("danger", `读取项目方案失败：${errorText(profiles.reason)}`, 0);
    if (typeof settings.value?.autoPrompt === "boolean") state.settings = { autoPrompt: settings.value.autoPrompt };
    if (Array.isArray(history.value)) {
      state.history = history.value.filter(item => item && typeof item.profileName === "string").slice(0, HISTORY_LIMIT);
    }
  }

  async function savePromptSetting(next) {
    if (disposed || state.settingsSaving) return;
    const previous = state.settings;
    state.settings = { ...previous, autoPrompt: Boolean(next) };
    state.settingsSaving = true;
    notifyUI();
    try {
      await storage.saveSetting(state.settings);
      if (!disposed && next) void evaluateWorkspace({ refreshLive: true, silent: true });
    } catch (err) {
      if (disposed) return;
      state.settings = previous;
      setNotice("danger", `开关保存失败，已恢复为${previous.autoPrompt ? "开启" : "关闭"}：${errorText(err)}`);
    } finally {
      if (!disposed) {
        state.settingsSaving = false;
        notifyUI();
      }
    }
  }

  async function saveHistoryToStorage() {
    try { await storage.saveHistory(state.history.slice(0, HISTORY_LIMIT)); }
    catch (err) { if (!disposed) ctx.log?.("warn", `保存套用记录失败：${errorText(err)}`); }
  }

  function appendApplyHistory(record) {
    state.history = [record, ...state.history].slice(0, HISTORY_LIMIT);
    void saveHistoryToStorage();
  }

  async function fetchModels() {
    if (disposed) return state.models;
    const seq = ++modelFetchSeq;
    try {
      const raw = typeof ctx?.models?.list === "function"
        ? await ctx.models.list()
        : await ctx.core.request("models.list");
      if (disposed || seq !== modelFetchSeq) return state.models;
      state.models = normalizeModelOptions(raw);
      state.modelIndex = new Map(state.models.map(model => [model.key, model]));
      for (const update of state.modelChoiceObservers) update();
      state.modelsError = null;
    } catch (err) {
      if (disposed || seq !== modelFetchSeq) return state.models;
      state.modelsError = errorText(err);
    }
    return state.models;
  }

  async function fetchLiveConfig({ silent = false } = {}) {
    if (disposed) return state.live;
    const seq = ++liveFetchSeq;
    liveRead?.abort();
    const read = new AbortController();
    liveRead = read;
    const options = { signal: read.signal };
    const targetCwd = state.activeCwd;
    if (!silent) {
      state.liveLoading = true;
      notifyUI("background");
    }
    try {
      const [cfgRaw, poolRaw, rulesRaw] = await Promise.all([
        ctx.core.request("config.get", undefined, options),
        ctx.core.request("agents.pool.get", undefined, options),
        ctx.core.request("agents.rules.get", undefined, options),
      ]);
      if (disposed) return state.live;
      if (seq !== liveFetchSeq) return state.live;
      state.live = normalizeLiveConfigSnapshot(cfgRaw, poolRaw, rulesRaw);
      state.liveFetchCwd = targetCwd;
      state.liveError = null;
    } catch (err) {
      if (disposed) return state.live;
      if (seq !== liveFetchSeq) return state.live;
      state.liveError = errorText(err);
    } finally {
      if (!disposed && seq === liveFetchSeq) {
        state.liveLoading = false;
        if (liveRead === read) liveRead = null;
      }
    }
    return state.live;
  }

  async function resolveActiveSessionCwd(sessionIdHint = "") {
    const activeId = sessionIdHint || getActiveSessionId(ctx);
    state.activeSessionId = activeId;
    if (!activeId) {
      try {
        const listRes = await ctx.core.request("sessions.list");
        if (disposed) return "";
        const items = Array.isArray(listRes) ? listRes : (Array.isArray(listRes?.items) ? listRes.items : []);
        const activeItems = items.filter(item => !item?.archived);
        if (activeItems.length === 1) {
          return extractSessionCwd(activeItems[0]);
        }
      } catch {
        // ignore
      }
      return "";
    }
    try {
      const listRes = await ctx.core.request("sessions.list");
      if (disposed) return "";
      const items = Array.isArray(listRes) ? listRes : (Array.isArray(listRes?.items) ? listRes.items : []);
      const found = items.find(s => String(s?.id || s?.sessionId || s?.session_id || "").trim() === activeId);
      const fromList = extractSessionCwd(found);
      if (fromList) return fromList;
    } catch {
      // fall through to sessions.view
    }
    try {
      const viewRes = await ctx.core.request("sessions.view", { id: activeId });
      if (disposed) return "";
      const fromView = extractSessionCwd(viewRes);
      if (fromView) return fromView;
    } catch {
      // ignore view failure
    }
    return "";
  }

  function isPromptIgnored(profileId, sessionId, cwd) {
    const normCwd = normalizeDirectoryPath(cwd);
    if (sessionId && ignoredSessionKeys.has(`${sessionId}::${profileId}`)) return true;
    // 仅在会话 ID 缺失时使用带时限的目录级兜底，避免同一目录新建会话被误屏蔽。
    if (!sessionId && normCwd) {
      const entry = ignoredDirKeys.get(`${normCwd}::${profileId}`);
      if (entry && Date.now() < entry.until) return true;
      if (entry) ignoredDirKeys.delete(`${normCwd}::${profileId}`);
    }
    return false;
  }

  function ignorePrompt(profileId, sessionId, cwd) {
    if (sessionId) {
      ignoredSessionKeys.add(`${sessionId}::${profileId}`);
      if (ignoredSessionKeys.size > 128) ignoredSessionKeys.delete(ignoredSessionKeys.values().next().value);
      return;
    }
    const normCwd = normalizeDirectoryPath(cwd);
    if (normCwd) {
      ignoredDirKeys.set(`${normCwd}::${profileId}`, { until: Date.now() + 5 * 60 * 1000 });
      if (ignoredDirKeys.size > 64) ignoredDirKeys.delete(ignoredDirKeys.keys().next().value);
    }
  }

  function clearIgnoredForProfile(profileId) {
    const suffix = `::${profileId}`;
    for (const k of Array.from(ignoredSessionKeys)) {
      if (k.endsWith(suffix)) ignoredSessionKeys.delete(k);
    }
    for (const k of Array.from(ignoredDirKeys.keys())) {
      if (k.endsWith(suffix)) ignoredDirKeys.delete(k);
    }
  }

  function recomputeMatchFromState() {
    if (!state.activeCwd) {
      state.matched = null;
      state.matchedDiff = null;
      return;
    }
    const matched = matchProfileForDirectory(state.profiles, state.activeCwd);
    state.matched = matched;
    state.matchedDiff = matched && state.live ? cachedDiff(matched.profile, state.live) : null;
  }

  async function evaluateWorkspace({ sessionIdHint = "", refreshLive = true, silent = true, refreshPreview = false } = {}) {
    if (disposed || state.applyRun?.running) return;
    const seq = ++evalSeq;
    const cwd = await resolveActiveSessionCwd(sessionIdHint);
    if (disposed || seq !== evalSeq || state.applyRun?.running) return;
    state.activeCwd = cwd;

    const matched = cwd ? matchProfileForDirectory(state.profiles, cwd) : null;
    if (refreshLive && (matched || !state.live || panelRenderers.size > 0)) {
      await fetchLiveConfig({ silent });
      if (disposed || seq !== evalSeq || state.applyRun?.running) return;
      // 仅用户显式刷新（!silent || refreshPreview）才重建已打开确认预览的 CAS 基线；
      // 会话/配置事件触发的后台静默刷新严禁静默覆盖 previewSnapshot，避免把并发外改
      // 当成预期基线而静默覆写。
      if (!silent || refreshPreview) {
        const inspectId = state.inspectProfileId;
        if (inspectId && state.view === "inspect") {
          const inspectProfile = state.profiles.find(p => p.id === inspectId);
          if (inspectProfile) {
            state.previewSnapshot = freezePreviewSnapshot(inspectProfile, state.live, state.activeCwd);
            if (state.applyRun && state.applyRun.profileId === inspectId && !state.applyRun.running) {
              for (const step of state.applyRun.steps) {
                if (step.status === "conflict") {
                  step.status = "pending";
                  step.conflict = false;
                  step.detail = "已刷新基线，等待重试…";
                }
              }
            }
          }
        }
      }
    }
    recomputeMatchFromState();
    notifyUI("background");
  }

  function scheduleEvaluate(sessionIdHint = "", delayMs = EVAL_DEBOUNCE_MS) {
    if (disposed) return;
    if (evalTimer) clearTimeout(evalTimer);
    evalTimer = setTimeout(() => {
      evalTimer = null;
      void evaluateWorkspace({ sessionIdHint, refreshLive: true, silent: true });
    }, delayMs);
  }

  function disposeFloatingPrompt() {
    if (floatingHandle) {
      const handle = floatingHandle;
      floatingHandle = null;
      floatingRender = null;
      try { handle.dispose(); } catch {}
    }
  }

  function syncFloatingPrompt() {
    if (disposed) {
      disposeFloatingPrompt();
      return;
    }
    const matched = state.matched;
    const diff = state.matchedDiff;
    const panelOpen = Boolean(panelHandle?.open_);
    const inspectingMatched = state.view === "inspect" && state.inspectProfileId === matched?.profile?.id;
    const shouldShow = Boolean(
      state.settings.autoPrompt
      && matched
      && diff
      && diff.hasChanges
      && !panelOpen
      && !inspectingMatched
      && !isPromptIgnored(matched.profile.id, state.activeSessionId, state.activeCwd)
      && !(state.applyRun && state.applyRun.profileId === matched.profile.id && state.applyRun.running),
    );
    if (!shouldShow) {
      disposeFloatingPrompt();
      return;
    }
    const payload = {
      profile: matched.profile,
      matchType: matched.matchType,
      diff,
      cwd: state.activeCwd,
      sessionId: state.activeSessionId,
    };
    if (floatingHandle && floatingRender) {
      floatingRender(payload);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;

    const handle = ctx.ui.mount("floating", container => {
      if (disposed) return;
      const banner = mountProfileBanner(ctx, container, {
        alive: () => !disposed,
        showProfile(id, mode) { panelHandle?.open?.(); openInspectView(id, mode); },
        ignorePrompt, dismiss: disposeFloatingPrompt,
      });
      floatingRender = banner.render;
      banner.render(payload);
      return () => {
        if (floatingRender === banner.render) floatingRender = null;
        banner.dispose();
      };
    });
    if (disposed) handle?.dispose?.();
    else floatingHandle = handle;
  }

  function notifyUI(reason) {
    if (disposed) return;
    for (const render of panelRenderers) render(reason);
    syncFloatingPrompt();
  }

  function openNewEditor() {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再新建或编辑，以免丢失套用结果。", 5000);
      return;
    }
    draftEpoch += 1;
    inspectEpoch += 1;
    state.view = "edit";
    state.editingId = null;
    state.editorSource = "new";
    state.draftErrors = [];
    state.confirmDeleteId = null;
    state.applyRun = null;
    state.previewSnapshot = null;
    const cwd = state.activeCwd || "";
    const folderName = displayBasename(cwd);
    state.draft = cloneProfileToDraft({
      id: nextId("profile"),
      name: folderName ? `${folderName} 预设` : "",
      note: "",
      directory: cwd,
      matchMode: "prefix",
      applyDefaultModel: Boolean(state.live?.defaultModel || state.models[0]?.key),
      defaultModel: state.live?.defaultModel || state.models[0]?.key || "",
      applyAgentPool: false,
      agentPool: {
        poolVersion: 2,
        timeoutMs: null,
        maxSteps: null,
      },
      applyRules: false,
      dangerousCommandGuard: true,
      rules: [],
    });
    notifyUI();
    void fetchModels().then(() => notifyUI("background"));
  }

  function openEditEditor(profileId) {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再编辑，以免丢失套用结果。", 5000);
      return;
    }
    const target = state.profiles.find(p => p.id === profileId);
    if (!target) return;
    draftEpoch += 1;
    inspectEpoch += 1;
    state.view = "edit";
    state.editingId = target.id;
    state.editorSource = "edit";
    state.draftErrors = [];
    state.confirmDeleteId = null;
    state.applyRun = null;
    state.previewSnapshot = null;
    state.draft = cloneProfileToDraft(target);
    notifyUI();
    void fetchModels().then(() => notifyUI("background"));
  }

  async function captureCurrentConfigToEditor({ preserveIdentity = false } = {}) {
    if (disposed || state.capturing) return;
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再采集或新建，以免丢失套用结果。", 5000);
      return;
    }
    state.capturing = true;
    const captureDraft = state.draft;
    const captureEditingId = state.editingId;
    const captureView = state.view;
    const captureEpoch = draftEpoch;
    notifyUI();
    try {
      const captureSeq = ++liveFetchSeq;
      const [cfgRaw, poolRaw, rulesRaw, cwd] = await Promise.all([
        ctx.core.request("config.get"),
        ctx.core.request("agents.pool.get"),
        ctx.core.request("agents.rules.get"),
        resolveActiveSessionCwd(),
        fetchModels(),
      ]);
      if (disposed) return;
      if (captureSeq !== liveFetchSeq) return;
      state.activeCwd = cwd || state.activeCwd;
      const live = normalizeLiveConfigSnapshot(cfgRaw, poolRaw, rulesRaw);
      state.live = live;
      state.liveFetchCwd = state.activeCwd;
      state.liveError = null;
      recomputeMatchFromState();

      if (
        captureEpoch !== draftEpoch
        || state.draft !== captureDraft
        || state.editingId !== captureEditingId
        || (preserveIdentity && state.view !== "edit")
        || (!preserveIdentity && state.view !== captureView)
      ) {
        return;
      }

      const folderName = displayBasename(state.activeCwd);
      const keepDraft = preserveIdentity && state.draft;
      draftEpoch += 1;
      inspectEpoch += 1;
      state.view = "edit";
      if (!keepDraft) {
        state.editingId = null;
        state.editorSource = "capture";
      }
      state.draftErrors = [];
      state.confirmDeleteId = null;
      state.confirmRollback = false;
      state.applyRun = null;
      const hasPoolEntries = Array.isArray(poolRaw?.entries);
      state.draft = cloneProfileToDraft({
        id: keepDraft ? keepDraft.id : nextId("profile"),
        name: keepDraft ? keepDraft.name : (folderName ? `${folderName} 预设` : "当前配置预设"),
        note: keepDraft ? keepDraft.note : `采集自 ${formatDateTime(Date.now())}`,
        directory: keepDraft ? (keepDraft.directory || state.activeCwd || "") : (state.activeCwd || ""),
        matchMode: keepDraft ? keepDraft.matchMode : "prefix",
        applyDefaultModel: Boolean(live.defaultModel),
        defaultModel: live.defaultModel,
        applyAgentPool: true,
        agentPool: live.pool.poolVersion === 2
          ? {
            poolVersion: 2,
            ...(hasPoolEntries
              ? {
                entries: live.pool.entries.map(e => ({
                  key: e.key,
                  desc: e.desc,
                  effort: typeof e.effort === "string" ? e.effort : "",
                })),
              }
              : {}),
            ...(Array.isArray(live.pool.providers) ? { providers: [...live.pool.providers] } : {}),
            ...(typeof live.pool.followMain === "boolean" ? { followMain: live.pool.followMain } : {}),
            ...(typeof live.pool.rule === "string" ? { rule: live.pool.rule } : {}),
            timeoutMs: live.pool.timeoutMs > 0 ? live.pool.timeoutMs : null,
            maxSteps: live.pool.maxStepsPerTurn > 0 ? live.pool.maxStepsPerTurn : null,
          }
          : {
            ...(hasPoolEntries ? { entries: live.pool.entries.map(e => ({ key: e.key, desc: e.desc })) } : {}),
            defaultModel: live.pool.defaultModel,
            timeoutMs: live.pool.timeoutMs > 0 ? live.pool.timeoutMs : null,
            maxSteps: live.pool.maxStepsPerTurn > 0 ? live.pool.maxStepsPerTurn : null,
          },
        applyRules: true,
        dangerousCommandGuard: live.rules.dangerousCommandGuard,
        rules: live.rules.rules,
        createdAt: keepDraft ? keepDraft.createdAt : Date.now(),
      });
      setNotice("ok", keepDraft
        ? "已将本机当前配置重新填入表单（保留预设名称与目录绑定），确认后保存即可。"
        : "已采集当前默认模型、子代理模型池、权限规则与会话目录，确认后保存即可。");
    } catch (err) {
      if (disposed) return;
      setNotice("danger", `采集当前配置失败：${errorText(err)}`, 6000);
    } finally {
      if (!disposed) {
        state.capturing = false;
        notifyUI();
      }
    }
  }

  async function saveDraftProfile() {
    const draft = state.draft;
    const editingId = state.editingId;
    if (disposed || !draft || state.savingDraft === draft) return;
    const candidate = draftToProfile(draft);
    const errors = validateProfile(candidate);
    if (errors.length) {
      state.draftErrors = errors;
      notifyUI();
      return;
    }
    const normalized = normalizeProfile(candidate);
    state.savingDraft = draft;
    notifyUI("background");
    try {
      const saved = await storage.update(profiles => {
        if (!editingId) return [normalized, ...profiles];
        if (!profiles.some(item => item.id === editingId)) throw new Error("此方案已被删除，请另存为新方案");
        return profiles.map(item => item.id === editingId ? normalized : item);
      });
      if (disposed) return;
      state.profiles = saved;
      clearIgnoredForProfile(normalized.id);
      if (state.draft === draft && JSON.stringify(draftToProfile(draft), (key, value) => key === "updatedAt" ? undefined : value) ===
        JSON.stringify(candidate, (key, value) => key === "updatedAt" ? undefined : value)) {
        draftEpoch += 1;
        state.view = "list";
        state.editingId = null;
        state.draft = null;
        state.draftErrors = [];
      } else if (state.draft === draft) {
        draftEpoch += 1;
        state.editingId = normalized.id;
      }
      recomputeMatchFromState();
      setNotice("ok", `已保存方案《${normalized.name}》。`);
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `保存失败，草稿仍在：${errorText(err)}`, 7000);
    } finally {
      if (state.savingDraft === draft) state.savingDraft = null;
      if (!disposed) notifyUI("background");
    }
  }

  async function duplicateProfile(profileId) {
    try {
      let copy;
      const saved = await storage.update(profiles => {
        const index = profiles.findIndex(item => item.id === profileId);
        if (index < 0) throw new Error("方案已被删除");
        const source = profiles[index];
        copy = normalizeProfile({ ...source, id: nextId("profile"), name: `${source.name} (副本)`, createdAt: Date.now(), updatedAt: Date.now() });
        return [...profiles.slice(0, index + 1), copy, ...profiles.slice(index + 1)];
      });
      if (disposed) return;
      state.profiles = saved;
      recomputeMatchFromState();
      setNotice("ok", `已复制方案《${copy.name}》。`);
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `复制失败：${errorText(err)}`, 7000);
    }
  }

  async function deleteProfile(profileId) {
    if (disposed) return;
    try {
      const saved = await storage.update(profiles => profiles.filter(item => item.id !== profileId));
      if (disposed) return;
      state.profiles = saved;
      state.confirmDeleteId = null;
      clearIgnoredForProfile(profileId);
      if (state.inspectProfileId === profileId && !state.applyRun?.running) {
        inspectEpoch += 1;
        state.inspectProfileId = null;
        state.view = "list";
        state.applyRun = null;
      }
      recomputeMatchFromState();
      setNotice("ok", "已删除项目方案。");
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `删除失败：${errorText(err)}`, 7000);
    }
  }

  function openInspectView(profileId, mode = "diff") {
    const target = state.profiles.find(p => p.id === profileId);
    if (!target || state.applyRun?.running) return;
    draftEpoch += 1;
    inspectEpoch += 1;
    const openEpoch = inspectEpoch;
    state.view = "inspect";
    state.inspectProfileId = target.id;
    state.inspectMode = mode;
    state.confirmDeleteId = null;
    state.confirmRollback = false;
    if (!state.applyRun || state.applyRun.profileId !== target.id) {
      state.applyRun = null;
      state.previewSnapshot = null;
    }
    notifyUI();
    void Promise.all([fetchLiveConfig({ silent: false }), fetchModels()]).then(() => {
      if (disposed) return;
      recomputeMatchFromState();
      if (inspectEpoch === openEpoch && state.view === "inspect" && state.inspectProfileId === target.id && !state.applyRun?.running) {
        state.previewSnapshot = freezePreviewSnapshot(target, state.live, state.activeCwd);
      }
      notifyUI("background");
    });
  }

  // 打开确认预览时冻结不可变快照：套用全程只读该快照的基线与 revision，
  // 不中途读取可能被后台刷新覆盖的 state.live。
  function freezePreviewSnapshot(profile, live, cwd) {
    if (!live || state.liveError) return null;
    const snap = live;
    return {
      profileId: profile.id,
      profile: structuredClone(profile),
      diff: cachedDiff(profile, snap),
      directory: profile.directory || "",
      cwd: cwd || "",
      defaultModelBaseline: String(snap.defaultModel ?? ""),
      poolVersion: snap.pool?.poolVersion === 2 ? 2 : 1,
      poolRevision: typeof snap.pool?.revision === "string" ? snap.pool.revision : "",
      rulesRevision: typeof snap.rules?.revision === "string" ? snap.rules.revision : "",
      poolEntries: (Array.isArray(snap.pool?.entries) ? snap.pool.entries : []).map(e => ({
        key: e.key,
        desc: e.desc,
        ...(typeof e.effort === "string" ? { effort: e.effort } : {}),
      })),
      poolProviders: Array.isArray(snap.pool?.providers) ? [...snap.pool.providers] : [],
      poolFollowMain: typeof snap.pool?.followMain === "boolean" ? snap.pool.followMain : false,
      poolRule: typeof snap.pool?.rule === "string" ? snap.pool.rule : "",
      poolDefaultModel: snap.pool?.poolVersion === 2 ? "" : (typeof snap.pool?.defaultModel === "string" ? snap.pool.defaultModel : ""),
      poolTimeoutMs: Number.isFinite(Number(snap.pool?.timeoutMs)) && Number(snap.pool?.timeoutMs) > 0
        ? Math.round(Number(snap.pool?.timeoutMs))
        : 0,
      poolMaxStepsPerTurn: Number.isFinite(snap.pool?.maxStepsPerTurn) ? snap.pool.maxStepsPerTurn : 0,
      dangerousCommandGuard: typeof snap.rules?.dangerousCommandGuard === "boolean" ? snap.rules.dangerousCommandGuard : null,
      rules: (Array.isArray(snap.rules?.rules) ? snap.rules.rules : []).map(r => ({
        ...r,
        ...(r.rest ? { rest: { ...r.rest } } : {}),
      })),
      frozenAt: Date.now(),
    };
  }

  function buildInitialApplySteps(profile, { isRollback = false, diff = null } = {}) {
    const steps = [];
    const hasDefaultModelStep = Boolean(
      profile.applyDefaultModel
      && (isRollback ? typeof profile.defaultModel === "string" : Boolean(String(profile.defaultModel || "").trim())),
    );
    if (hasDefaultModelStep) {
      const targetText = String(profile.defaultModel || "").trim();
      steps.push({
        key: "defaultModel",
        label: "默认模型",
        status: "pending",
        detail: targetText ? `目标：${targetText}` : "目标：清空默认模型（恢复套用前未设置状态）",
        conflict: false,
        readbackWarning: false,
      });
    }
    if (profile.applyAgentPool) {
      const pool = profile.agentPool || {};
      const hasEntries = Array.isArray(pool.entries);
      const count = hasEntries ? pool.entries.length : 0;
      const hasGlobalPoolWrite = isPoolV2(pool) && (
        Array.isArray(pool.providers)
        || typeof pool.followMain === "boolean"
        || typeof pool.rule === "string"
      );
      const timeoutOnly = isRollback
        ? Boolean(pool.timeoutOnly)
        : Boolean(diff?.agentPool && !diff.agentPool.poolConfigChanged && (diff.agentPool.timeoutChanged || diff.agentPool.stepsChanged));
      let detail;
      if (timeoutOnly) {
        detail = isRollback ? "仅恢复运行上限，不改动模型池" : "仅更新运行上限，不改动模型池";
      } else if (isPoolV2(pool) && pool.clearPool === true) {
        detail = "清空整个模型池";
      } else if (isPoolV2(pool)) {
        detail = !hasEntries
          ? (hasGlobalPoolWrite ? "保持当前候选并更新全局设置" : "仅更新运行上限，不改动模型池")
          : (count === 0 ? "清空现有候选并更新其余设置" : `写入 ${count} 个候选并核对读回`);
      } else if (diff?.agentPool?.poolVersion === 2) {
        detail = !hasEntries
          ? "保持当前候选，不改动全局设置"
          : (count === 0 ? "清空现有候选，不改动全局设置" : `写入 ${count} 个候选并核对读回`);
      } else {
        detail = !hasEntries
          ? "保持当前模型池"
          : (count === 0 ? "清空模型池" : `写入 ${count} 个模型并核对读回`);
      }
      steps.push({
        key: "agentPool",
        label: "子代理模型池",
        status: "pending",
        detail,
        conflict: false,
        readbackWarning: false,
      });
    }
    if (profile.applyRules) {
      const count = profile.rules?.length || 0;
      steps.push({
        key: "rules",
        label: "权限规则与防护",
        status: "pending",
        detail: `危险命令防护：${profile.dangerousCommandGuard ? "开启" : "关闭"} · ${count} 条规则`,
        conflict: false,
        readbackWarning: false,
      });
    }
    return steps;
  }

  async function executeProfileApply(profileId, { retryFailedOnly = false, rollbackTarget = null } = {}) {
    if (disposed) return;
    const isRollback = Boolean(rollbackTarget);
    const frozen = state.previewSnapshot;
    const selected = isRollback ? rollbackTarget : (frozen?.profileId === profileId ? frozen.profile : null);
    if (!selected) {
      setNotice("warn", "请先刷新并检查配置差异，再确认套用。");
      return;
    }
    const profile = structuredClone(selected);
    if (!profile) return;
    if (state.applyRun?.running) return;

    if (isRollback) {
      // 回退前先校验快照完整性：关键原字段缺失或未知时拒绝执行，
      // 不默填 false 写回，也不谎报回退成功。
      const rollbackCheck = validateRollbackTarget(rollbackTarget);
      if (!rollbackCheck.ok) {
        setNotice("danger", `回退快照不完整，已拒绝回退以避免破坏性覆写：${rollbackCheck.missing.join("；")}`, 8000);
        return;
      }
    } else {
      const validationErrors = validateProfile(profile);
      if (validationErrors.length > 0) {
        setNotice("danger", `预设校验未通过：${validationErrors[0]}`, 6000);
        return;
      }
    }

    // 局部引用贯穿全部步骤：界面切换清空 state.applyRun 不影响执行中的 run，
    // 历史记录与回退信息全部落盘完成后才结束。
    const run = {
      profileId: profile.id,
      profileName: profile.name,
      isRollback,
      rollbackTarget: isRollback ? rollbackTarget : null,
      running: true,
      finished: false,
      hasConflict: false,
      hasError: false,
      startedAt: Date.now(),
      steps: [],
    };
    // 回退执行时把 rollbackTarget 合成为等效预览快照：defaultModelBaseline
    // 取套用前原值、revision 取套用成功后刷新的新基线（rulesExpectedRevision /
    // agentPool.expectedRevision），首次回退直接用新基线提交，不再撞 409。
    const rollbackPoolBaseline = isRollback ? (profile.appliedAgentPool || null) : null;
    const rollbackPoolSource = rollbackPoolBaseline || profile.agentPool || {};
    const previewSnapshot = isRollback
      ? {
        profileId: profile.id,
        directory: profile.directory || "",
        cwd: "",
        defaultModelBaseline: typeof profile.appliedDefaultModel === "string" ? profile.appliedDefaultModel : "",
        poolVersion: isPoolV2(rollbackPoolSource) ? 2 : 1,
        poolRevision: typeof profile.agentPool?.expectedRevision === "string" ? profile.agentPool.expectedRevision : "",
        rulesRevision: typeof profile.rulesExpectedRevision === "string" ? profile.rulesExpectedRevision : "",
        appliedPoolBaseline: rollbackPoolBaseline ? structuredClone(rollbackPoolBaseline) : null,
        poolEntries: Array.isArray(rollbackPoolSource.entries)
          ? rollbackPoolSource.entries.map(e => ({
            key: e.key,
            desc: e.desc,
            ...(typeof e.effort === "string" ? { effort: e.effort } : {}),
          }))
          : [],
        poolProviders: Array.isArray(rollbackPoolSource.providers) ? [...rollbackPoolSource.providers] : [],
        poolFollowMain: typeof rollbackPoolSource.followMain === "boolean" ? rollbackPoolSource.followMain : false,
        poolRule: typeof rollbackPoolSource.rule === "string" ? rollbackPoolSource.rule : "",
        poolDefaultModel: isPoolV2(rollbackPoolSource)
          ? ""
          : (typeof rollbackPoolSource.defaultModel === "string" ? rollbackPoolSource.defaultModel : ""),
        poolTimeoutMs: parseOptionalPositiveInt(rollbackPoolSource.timeoutMs ?? rollbackPoolSource.timeout_ms) || 0,
        poolMaxStepsPerTurn: parseOptionalPositiveInt(rollbackPoolSource.maxStepsPerTurn ?? rollbackPoolSource.maxSteps) || 0,
        dangerousCommandGuard: typeof profile.dangerousCommandGuard === "boolean" ? profile.dangerousCommandGuard : null,
        rules: Array.isArray(profile.rules) ? profile.rules.map(r => ({ ...r })) : [],
        frozenAt: Date.now(),
      }
      : state.previewSnapshot;
    let steps;
    const prevRun = (retryFailedOnly && state.applyRun && state.applyRun.profileId === profile.id && Boolean(state.applyRun.isRollback) === isRollback)
      ? state.applyRun
      : null;
    const prevRollbackCapture = (!isRollback && prevRun?.preApplyCapture) ? prevRun.preApplyCapture : null;

    if (prevRun) {
      steps = prevRun.steps.map(step => (
        step.status === "ok"
          ? step
          : {
            ...step,
            status: "pending",
            conflict: false,
            readbackWarning: false,
            detail: "等待重试…",
          }
      ));
    } else {
      steps = buildInitialApplySteps(profile, { isRollback, diff: isRollback ? null : previewSnapshot?.diff });
    }

    if (steps.length === 0) {
      setNotice("warn", isRollback ? "没有可回退的套用前配置项。" : "该预设未勾选任何可执行的配置项。");
      return;
    }

    const preApplyCapture = prevRollbackCapture || {
      profileId: profile.id,
      profileName: profile.name,
      directory: profile.directory || "",
      capturedAt: Date.now(),
      applyDefaultModel: false,
      defaultModel: "",
      defaultModelBaselineRevision: "",
      applyAgentPool: false,
      agentPool: {
        entries: [],
        defaultModel: "",
        timeoutMs: null,
        timeoutSeconds: null,
        maxSteps: null,
        clearTimeout: false,
        clearMaxSteps: false,
        expectedRevision: "",
      },
      applyRules: false,
      // 危险命令防护的原始布尔值可能为 false：绝不用 Boolean() 序列化或
      // 默认填 true/false 丢掉真实值，回退时原样写回。
      dangerousCommandGuard: null,
      rules: [],
      rulesExpectedRevision: "",
    };

    let appliedDefaultModel = (!isRollback && typeof prevRun?.appliedDefaultModel === "string")
      ? prevRun.appliedDefaultModel
      : "";
    let poolSyncRes = (!isRollback && prevRun?.poolSyncRes) ? prevRun.poolSyncRes : null;
    let rulesSyncRes = (!isRollback && prevRun?.rulesSyncRes) ? prevRun.rulesSyncRes : null;

    run.preApplyCapture = preApplyCapture;
    run.appliedDefaultModel = appliedDefaultModel;
    run.poolSyncRes = poolSyncRes;
    run.rulesSyncRes = rulesSyncRes;

    state.confirmRollback = false;
    state.applyRun = run;
    liveFetchSeq += 1;
    liveRead?.abort();
    liveRead = null;
    state.liveLoading = false;
    run.steps = steps;
    notifyUI();

    await runApplySteps({ request: (...args) => ctx.core.request(...args), alive: () => !disposed,
      progress: notifyUI, run, profile, preview: previewSnapshot, capture: preApplyCapture });
    if (disposed) return;
    ({ appliedDefaultModel, poolSyncRes, rulesSyncRes } = run);

    if (disposed) return;
    const finalSteps = run.steps;
    const anySucceeded = finalSteps.some(step => step.status === "ok");
    const hasConflict = finalSteps.some(s => s.status === "conflict");
    const hasError = finalSteps.some(s => s.status === "error" || s.status === "conflict" || s.status === "failed");
    const allOk = finalSteps.every(s => s.status === "ok") && finalSteps.length > 0 && !hasError;

    if (state.applyRun === run) {
      run.hasConflict = hasConflict;
      run.hasError = hasError;
    }

    if (!isRollback && anySucceeded) {
      const hasRollbackDomains =
        preApplyCapture.applyDefaultModel
        || preApplyCapture.applyAgentPool
        || preApplyCapture.applyRules;
      if (hasRollbackDomains) {
        // 套用成功后用写入返回的最新 revision 刷新回退基线，首次点击回退
        // 直接用新基线提交，不再因沿用套用前旧 revision 撞 409。
        const rollbackTarget = {
          id: profile.id,
          name: profile.name,
          directory: profile.directory || "",
          capturedAt: preApplyCapture.capturedAt,
          applyDefaultModel: finalSteps.some(s => s.key === "defaultModel" && s.status === "ok") && preApplyCapture.applyDefaultModel,
          defaultModel: preApplyCapture.defaultModel,
          appliedDefaultModel,
          applyAgentPool: finalSteps.some(s => s.key === "agentPool" && s.status === "ok") && preApplyCapture.applyAgentPool,
          agentPool: {
            ...preApplyCapture.agentPool,
            expectedRevision: poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision
              ? poolSyncRes.revision
              : preApplyCapture.agentPool.expectedRevision,
          },
          applyRules: finalSteps.some(s => s.key === "rules" && s.status === "ok") && preApplyCapture.applyRules,
          dangerousCommandGuard: preApplyCapture.dangerousCommandGuard,
          rules: preApplyCapture.rules,
          rulesExpectedRevision: rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision
            ? rulesSyncRes.revision
            : preApplyCapture.rulesExpectedRevision,
        };
        // M1：锁定套用完成后宿主返回的最新 revision（appliedRevision）。
        // 回退失败的「重试失败步骤」必须继续用该 revision 提交；套用与回退
        // 重试之间外部若已再改动配置，CAS 会如实报 409，绝不拉最新 revision
        // 盲写覆盖外部修改。
        if (poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision) {
          rollbackTarget.appliedPoolRevision = poolSyncRes.revision;
          rollbackTarget.appliedAgentPool = normalizeLiveConfigSnapshot(null, poolSyncRes, null).pool;
        }
        if (rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision) {
          rollbackTarget.appliedRulesRevision = rulesSyncRes.revision;
        }
        state.lastRollback = rollbackTarget;
      }
    } else if (isRollback && allOk) {
      state.lastRollback = null;
    }

    broadcastConfigEvents(poolSyncRes, rulesSyncRes, anySucceeded);
    await fetchLiveConfig({ silent: true });
    if (disposed) return;
    run.running = false;
    run.finished = true;
    recomputeMatchFromState();

    appendApplyHistory({
      id: nextId("hist"),
      at: Date.now(),
      profileId: profile.id,
      profileName: isRollback ? `回退《${profile.name}》套用前配置` : profile.name,
      directory: profile.directory,
      status: allOk ? "ok" : (anySucceeded ? "partial" : (hasConflict ? "conflict" : "error")),
      steps: finalSteps.map(s => ({
        key: s.key,
        label: s.label,
        status: s.status,
        detail: truncateText(s.detail, 140),
      })),
    });

    if (allOk) {
      setNotice("ok", isRollback
        ? `已回退至套用《${profile.name}》前的配置快照并完成读回校验。`
        : `预设《${profile.name}》已安全套用并完成读回校验。`);
    } else if (hasConflict) {
      const applied = finalSteps.filter(step => step.status === "ok").map(step => step.label).join("、");
      const stopped = finalSteps.filter(step => step.status !== "ok").map(step => step.label).join("、");
      setNotice("danger", `配置冲突，已停止后续写入。已核实生效：${applied || "无"}。未确认生效：${stopped}。`, 7000);
    } else if (hasError) {
      setNotice("danger", isRollback
        ? "部分配置回退失败或读回校验不通过，请查看各步骤详情并重试。"
        : "部分配置套用失败或读回校验不通过，请查看各步骤详情并重试。", 7000);
    }
    notifyUI();
  }

  async function retryWithLatestBaseline(profileId, retryOpts) {
    if (disposed || state.applyRun?.running) return;
    const startView = state.view;
    const startInspectId = state.inspectProfileId;
    const startRun = state.applyRun;
    const startEpoch = inspectEpoch;
    const isRollback = Boolean(retryOpts?.rollbackTarget);
    const effectiveRetryOpts = (
      !isRollback
      && retryOpts?.retryFailedOnly === undefined
      && startRun
      && startRun.profileId === profileId
      && !startRun.isRollback
      && startRun.steps.some(step => step.status === "ok" || step.writeAttempted)
    )
      ? { ...retryOpts, retryFailedOnly: true }
      : retryOpts;
    await fetchLiveConfig({ silent: false });
    if (
      disposed
      || state.applyRun?.running
      || state.view !== startView
      || state.inspectProfileId !== startInspectId
      || inspectEpoch !== startEpoch
      || state.applyRun !== startRun
    ) {
      return;
    }
    if (state.liveError || !state.live) {
      setNotice("danger", `刷新最新配置失败，已取消重试写入：${state.liveError || "未读取到配置"}`, 6000);
      notifyUI();
      return;
    }
    if (isRollback && state.live) {
      // M1：回退重试绝不把 expectedRevision 刷新为最新 revision——套用完成后
      // 记录的 appliedRevision 是回退 CAS 的唯一期望值。外部若已再改动配置，
      // 提交会如实撞 409，由用户显式确认，绝不静默覆盖。
      const target = effectiveRetryOpts.rollbackTarget;
      if (target.agentPool && typeof target.appliedPoolRevision === "string" && target.appliedPoolRevision) {
        target.agentPool.expectedRevision = target.appliedPoolRevision;
      }
      if (typeof target.appliedRulesRevision === "string" && target.appliedRulesRevision) {
        target.rulesExpectedRevision = target.appliedRulesRevision;
      }
    } else {
      const profile = state.profiles.find(p => p.id === profileId);
      if (!profile) return;
      if (state.live) {
        // 「重新获取最新版本并重试」显式刷新：以最新真实状态重建预览基线，
        // 未成功步骤在执行时会按新 revision 的实际原值刷新回退基线（M1）。
        state.previewSnapshot = freezePreviewSnapshot(profile, state.live, state.activeCwd);
      }
    }
    recomputeMatchFromState();
    notifyUI();
    await executeProfileApply(profileId, effectiveRetryOpts);
  }

  const { renderRightPanel } = createPanel({
    ctx, state, panelRenderers, alive: () => !disposed, notifyUI, setNotice, cachedDiff, evaluateWorkspace, openInspectView,
    openNewEditor, openEditEditor, captureCurrentConfigToEditor, saveDraftProfile, deleteProfile,
    duplicateProfile, savePromptSetting, saveHistoryToStorage, executeProfileApply, retryWithLatestBaseline,
  });

  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
  await loadStorage();
  if (disposed) return { status: "disposed", dispose };

  if (ctx?.rightPanel?.mount) {
    const mounted = ctx.rightPanel.mount({
      title: "项目配置方案",
      render: container => disposed ? undefined : renderRightPanel(container),
    });
    if (disposed) {
      mounted?.dispose?.();
      return { status: "disposed", dispose };
    }
    panelHandle = mounted;
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      const entry = ctx.entry.add({
          id: ENTRY_ID,
          title: "项目配置方案",
          icon: LAYERS_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            void Promise.all([
              evaluateWorkspace({ refreshLive: true, silent: false }),
              fetchModels(),
            ]).then(() => { if (!disposed) notifyUI("background"); });
          },
        });
      if (disposed) entry?.dispose?.();
      else subscriptions.push(entry);
    }
  }

  if (disposed) return { status: "disposed", dispose };
  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开项目配置方案",
        run: () => {
          panelHandle?.open?.();
          void Promise.all([
            evaluateWorkspace({ refreshLive: true, silent: false }),
            fetchModels(),
          ]).then(() => { if (!disposed) notifyUI("background"); });
          return { opened: Boolean(panelHandle) };
        },
      });
      if (disposed) {
        void ctx.commands.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
        return { status: "disposed", dispose };
      }
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }

    if (disposed) return { status: "disposed", dispose };
    try {
      await ctx.commands.register(COMMAND_CAPTURE, {
        title: "把当前设置存为项目方案",
        run: async () => {
          if (disposed) return { captured: false };
          panelHandle?.open?.();
          await captureCurrentConfigToEditor();
          return { captured: !disposed && state.view === "edit" };
        },
      });
      if (disposed) {
        void ctx.commands.unregister?.(COMMAND_CAPTURE)?.catch?.(() => {});
        return { status: "disposed", dispose };
      }
      registeredCommands.push(COMMAND_CAPTURE);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_CAPTURE} 失败：${errorText(err)}`);
    }
  }

  // 宿主仅向持有 metrics:read 的插件投递 activity 事件（capability.go eventScopeCapability），
  // 本插件未申请该能力，订阅恒被拒；改用会话切换事件（ACTIVE_SESSION_EVENT）与官方配置变更事件驱动评估。
  function onActiveSession(event) {
    if (disposed) return;
    const nextId = getActiveSessionId(ctx, event?.detail);
    scheduleEvaluate(nextId, EVAL_DEBOUNCE_MS);
  }

  function onConfigChanged(event) {
    if (disposed) return;
    if (event?.detail?.sourceId === PLUGIN_ID) return;
    if (event?.data?.originId && event.data.originId === BROADCAST_ORIGIN_ID) return;
    scheduleEvaluate("", 350);
  }

  if (disposed) return { status: "disposed", dispose };
  globalThis.addEventListener?.(ACTIVE_SESSION_EVENT, onActiveSession);
  globalThis.addEventListener?.(OFFICIAL_CONFIG_EVENT, onConfigChanged);
  globalThis.addEventListener?.(SYNC_EVENT, onConfigChanged);
  if (typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    configChannel = new window.BroadcastChannel("kimicode-plus.config-refresh");
    configChannel.onmessage = onConfigChanged;
  }

  void Promise.all([
    fetchModels(),
    evaluateWorkspace({ refreshLive: true, silent: true }),
  ]);

  function dispose() {
    if (disposed) return;
    disposed = true;
    liveRead?.abort();
    liveRead = null;
    if (evalTimer) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    globalThis.removeEventListener?.(ACTIVE_SESSION_EVENT, onActiveSession);
    globalThis.removeEventListener?.(OFFICIAL_CONFIG_EVENT, onConfigChanged);
    globalThis.removeEventListener?.(SYNC_EVENT, onConfigChanged);
    configChannel?.close();
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    disposeFloatingPrompt();
    if (panelHandle) {
      const handle = panelHandle;
      panelHandle = null;
      try { handle.dispose(); } catch {}
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
    panelRenderers.clear();
    ignoredSessionKeys.clear();
    ignoredDirKeys.clear();
    state.lastRollback = null;
  }

  return { status: "active", dispose };
}
