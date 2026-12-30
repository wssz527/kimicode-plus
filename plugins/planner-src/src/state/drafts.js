import { errorText } from '../services/planner-api.js';
import { normalizeSites, normalizeUrl } from '../services/site-adapters.js';
import { plannerSettings, planOptions } from '../model/plan.js';

export const DRAFT_BUDGET = 28_000;
export const DRAFT_KEYS = {
  local: 'planner.drafts.local',
  web: 'planner.drafts.web',
  legacy: 'planner.drafts',
};

export function draftWith(drafts, source, text) {
  return { web: String(drafts?.web || ''), local: String(drafts?.local || ''), [source]: String(text ?? '') };
}

export function boundDraft(value) {
  const text = String(value ?? '');
  const encoder = new TextEncoder();
  const size = input => encoder.encode(JSON.stringify(input)).length;
  const originalBytes = size(text);
  if (originalBytes <= DRAFT_BUDGET) return { text, bytes: originalBytes, omitted: 0 };

  // JSON escapes controls, quotes and isolated surrogates. Measure each Unicode
  // character as it will be serialized, excluding the surrounding quotes.
  let bytes = 2;
  let end = 0;
  let kept = 0;
  for (const character of text) {
    const next = bytes + size(character) - 2;
    if (next > DRAFT_BUDGET) break;
    bytes = next;
    end += character.length;
    kept++;
  }
  const omitted = [...text.slice(end)].length;
  return { text: text.slice(0, end), bytes, kept, omitted, originalBytes };
}

export async function restoreDrafts(storage, onIssue = () => {}) {
  const sources = ['local', 'web'];
  const [legacy, ...entries] = await Promise.allSettled([DRAFT_KEYS.legacy, ...sources.map(source => DRAFT_KEYS[source])].map(key => storage.get(key)));
  const drafts = { local: '', web: '' };
  const old = legacy.status === 'fulfilled' && legacy.value && typeof legacy.value === 'object' ? legacy.value : null;
  let verified = Boolean(old);
  await Promise.all(sources.map(async (source, index) => {
    const entry = entries[index];
    if (entry.status === 'fulfilled' && typeof entry.value === 'string') {
      drafts[source] = entry.value;
      return;
    }
    drafts[source] = String(old?.[source] || '');
    if (entry.status === 'rejected') {
      verified = false;
      onIssue(source, { error: '读取草稿失败：' + errorText(entry.reason) });
      return;
    }
    if (!old) {
      if (legacy.status === 'rejected') onIssue(source, { error: '读取旧草稿失败：' + errorText(legacy.reason) });
      return;
    }
    const bounded = boundDraft(drafts[source]);
    try {
      await storage.set(DRAFT_KEYS[source], bounded.text);
      if (await storage.get(DRAFT_KEYS[source]) !== bounded.text) throw new Error('新草稿读回不一致');
      if (bounded.omitted) onIssue(source, bounded);
    } catch (error) {
      verified = false;
      onIssue(source, { ...bounded, error: '迁移草稿失败：' + errorText(error) });
    }
  }));
  if (verified && typeof storage.delete === 'function') {
    try {
      await storage.delete(DRAFT_KEYS.legacy);
    } catch (error) {
      onIssue('local', { error: '新草稿已保存，清理旧草稿失败：' + errorText(error) });
    }
  }
  return drafts;
}

export function createPersistence(app) {
  const { ctx, storage, state, webAvailable, STORAGE_KEYS, actions } = app;
  const pending = new Map();
  const dirty = new Set();
  const revisions = { local: 0, web: 0 };
  let timer = null;

  function enqueue(key, value) {
    const prior = pending.get(key) || Promise.resolve();
    const next = prior.catch(() => {}).then(() => storage.set(key, value));
    pending.set(key, next);
    const release = () => { if (pending.get(key) === next) pending.delete(key); };
    void next.then(release, release);
    return next;
  }

  async function persist(key, value) {
    try {
      await enqueue(key, value);
    } catch (error) {
      ctx.log('warn', '规划插件未能保存 ' + key + '：' + errorText(error));
    }
  }

  function report(source, issue) {
    state.draftStatus[source] = issue;
    actions.renderDraftStatus();
  }

  function queueDrafts() {
    clearTimeout(timer);
    timer = setTimeout(flushDrafts, 400);
  }

  function flushDrafts() {
    clearTimeout(timer);
    timer = null;
    for (const source of dirty) {
      const revision = revisions[source];
      const bounded = boundDraft(state.drafts[source]);
      const reportLatest = issue => { if (revisions[source] === revision) report(source, issue); };
      void enqueue(DRAFT_KEYS[source], bounded.text).then(
        () => reportLatest(bounded.omitted ? bounded : null),
        error => reportLatest({ ...bounded, error: '保存草稿失败：' + errorText(error) }),
      );
    }
    dirty.clear();
  }

  function setDraft(source, text) {
    if (state.drafts[source] === text) return;
    state.drafts = draftWith(state.drafts, source, text);
    revisions[source]++;
    dirty.add(source);
  }

  function retryDraft(source) {
    dirty.add(source);
    flushDrafts();
  }

  async function restore() {
    const keys = [STORAGE_KEYS.sites, STORAGE_KEYS.lastWeb, STORAGE_KEYS.source, STORAGE_KEYS.settings];
    const [settled, drafts] = await Promise.all([
      Promise.allSettled(keys.map(key => storage.get(key))),
      restoreDrafts(storage, report),
    ]);
    const value = index => (settled[index].status === 'fulfilled' ? settled[index].value : undefined);
    const sites = value(0);
    if (Array.isArray(sites)) state.sites = normalizeSites(sites);
    const lastWeb = normalizeUrl(value(1));
    if (lastWeb) state.lastWebUrl = lastWeb;
    const source = value(2);
    if ((webAvailable && source === 'web') || source === 'local') state.source = source;
    state.drafts = drafts;
    const settings = value(3);
    if (settings && typeof settings === 'object') {
      Object.assign(state.local, plannerSettings({ ...settings, options: planOptions(settings.preset, settings.custom, settings.effort) }));
    }
  }

  return { persist, queueDrafts, flushDrafts, setDraft, retryDraft, restore };
}
