import { CONFIG_KEY, MINI_KEY, STORAGE_EVENT, hydrateSettings, mergeConfigChanges, notifyStorage, updateStorage } from "./state/widget-config.js";

const RANGE_LABEL = { day: "24 小时", week: "7 天", month: "30 天" };
const DURATION_LABEL = { ttft: "TTFT", total: "上轮总耗时" };

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

export function renderSettings(ctx, element) {
  const style = document.createElement("style");
  style.textContent = MONITOR_SETTINGS_CSS;
  element.append(style);

  const wrap = node("div", "ekdp-mon-settings");
  const status = node("p", "ekdp-mon-note", "正在读取已保存的设置…");
  status.setAttribute("role", "status");
  const group = node("div", "ekdp-mon-group");
  group.hidden = true;
  wrap.append(node("p", "ekdp-mon-intro", "在聊天旁查看本会话用量、额度与重置时间。数据来自本机缓存指标与核心余额读取。"), group, status);
  element.append(wrap);

  let config;
  let miniEnabled = "0";
  let disposed = false;
  let saving = Promise.resolve();
  const synchronized = new Set();
  const ranges = new Map();
  const durations = new Map();

  function report(text, tone) {
    if (disposed) return;
    status.className = tone === "error" ? "ekdp-mon-error" : tone === "ok" ? "ekdp-mon-ok" : "ekdp-mon-note";
    status.textContent = text;
  }

  function enqueue(save) {
    saving = saving.then(() => { if (!disposed) return save(); });
  }

  async function saveConfig(mutate) {
    try {
      const stored = await updateStorage(ctx.storage, CONFIG_KEY, (current) => {
        const before = hydrateSettings(current);
        const after = structuredClone(before);
        mutate(after);
        return mergeConfigChanges(current ?? {}, before, after);
      }, async (value) => { await ctx.storage.set(CONFIG_KEY, value); });
      const next = hydrateSettings(stored);
      if (!disposed) {
        config = next;
        syncControls();
      }
      notifyStorage(CONFIG_KEY, stored);
      report("已保存", "ok");
    } catch (error) {
      report(`保存失败，仍在使用上次保存的设置：${error?.message || error}`, "error");
    }
  }

  function row(title, description, control) {
    const row = node("div", "ekdp-mon-row");
    const text = node("div", "ekdp-mon-row-text");
    text.append(node("strong", "", title), node("span", "ekdp-mon-note", description));
    row.append(text, control);
    return row;
  }

  function toggle(label, action) {
    const button = node("button", "ekdp-mon-switch");
    button.type = "button";
    button.setAttribute("role", "switch");
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => enqueue(action));
    return button;
  }

  const range = node("div", "ekdp-mon-seg");
  range.setAttribute("role", "group");
  range.setAttribute("aria-label", "消耗图默认窗口");
  for (const [value, label] of Object.entries(RANGE_LABEL)) {
    const button = node("button", "", label);
    button.type = "button";
    button.addEventListener("click", () => enqueue(() => saveConfig((next) => { next.modules.usageChart.chartRange = value; })));
    ranges.set(value, button);
    range.append(button);
  }
  const tidy = toggle("侧栏整理", () => saveConfig((next) => { next.modules.pet.sidebarTidy = !next.modules.pet.sidebarTidy; }));
  const mini = toggle("迷你模式", async () => {
    try {
      const next = await updateStorage(ctx.storage, MINI_KEY, (current) => current === "1" ? "0" : "1",
        (value) => ctx.storage.set(MINI_KEY, value));
      if (!disposed) {
        miniEnabled = next;
        syncControls();
      }
      notifyStorage(MINI_KEY, next);
      report("已保存", "ok");
    } catch (error) {
      report(`保存失败，仍在使用上次保存的设置：${error?.message || error}`, "error");
    }
  });
  const duration = node("div", "ekdp-mon-seg");
  duration.setAttribute("role", "group");
  duration.setAttribute("aria-label", "耗时口径");
  for (const [value, label] of Object.entries(DURATION_LABEL)) {
    const button = node("button", "", label);
    button.type = "button";
    button.addEventListener("click", () => enqueue(() => saveConfig((next) => {
      next.modules.speed.durationFormat = value;
      next.modules.duration.durationFormat = value;
    })));
    durations.set(value, button);
    duration.append(button);
  }
  group.append(
    row("消耗图默认窗口", "打开面板时图表显示的区间。", range),
    row("迷你模式", "保留宠物与额度条，点击面板可展开完整区。", mini),
    row("侧栏整理", "隐藏官方侧栏顶部的品牌标志，对齐新建对话行与折叠按钮。", tidy),
    row("耗时口径", "速度右上角与耗时模块默认显示首 Token 延迟（TTFT）或上轮总耗时。", duration)
  );

  function syncControls() {
    for (const [value, button] of ranges) button.setAttribute("aria-pressed", String(config?.modules.usageChart.chartRange === value));
    const currentDuration = config?.modules.speed?.durationFormat === "total" ? "total" : "ttft";
    for (const [value, button] of durations) button.setAttribute("aria-pressed", String(currentDuration === value));
    for (const [button, checked] of [[mini, miniEnabled === "1"], [tidy, config?.modules.pet.sidebarTidy === true]]) {
      button.setAttribute("aria-pressed", String(checked));
      button.setAttribute("aria-checked", String(checked));
    }
  }

  const onStorage = (event) => {
    const { key, value } = event.detail || {};
    if (key !== CONFIG_KEY && key !== MINI_KEY) return;
    synchronized.add(key);
    if (key === CONFIG_KEY) config = hydrateSettings(value);
    else miniEnabled = value === "1" ? "1" : "0";
    syncControls();
  };
  globalThis.addEventListener?.(STORAGE_EVENT, onStorage);
  void Promise.allSettled([ctx.storage.get(CONFIG_KEY), ctx.storage.get(MINI_KEY)]).then(([layout, mode]) => {
    if (disposed) return;
    if (!synchronized.has(CONFIG_KEY)) config = hydrateSettings(layout.value);
    if (!synchronized.has(MINI_KEY)) miniEnabled = mode.value === "1" ? "1" : "0";
    syncControls();
    group.hidden = false;
    const failure = [layout, mode].find((result) => result.status === "rejected");
    report(failure ? `读取设置失败，可在保存时重试：${failure.reason?.message || failure.reason}` : "", failure ? "error" : "");
  });

  return () => {
    disposed = true;
    globalThis.removeEventListener?.(STORAGE_EVENT, onStorage);
    style.remove();
    wrap.remove();
  };
}
