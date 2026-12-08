import { createNode, flushDisposers } from "./common.js";
import { formatError } from "../services/accounts.js";

export function createRelaySettings(doc, kit, relay) {
  const element = createNode(doc, "section", "ekdp-acc-row ekdp-acc-relay-settings");
  const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
  const heading = createNode(doc, "h4", "ekdp-acc-heading", "撞限接力");
  const status = createNode(doc, "div", "ekdp-acc-sub", "正在读取接力设置…");
  status.setAttribute("role", "status");
  const controls = createNode(doc, "div", "ekdp-acc-banner-actions");
  copy.append(heading, status);
  element.append(copy, controls);
  const disposers = [];
  let disposed = false;
  let prefs;
  let busy = false;

  function render() {
    if (disposed || !prefs) return;
    flushDisposers(disposers);
    controls.replaceChildren();
    for (const [key, label] of [["enabled", "撞限时提示接力"], ["autoContinueAfterSwitch", "默认勾选续跑"]]) {
      const toggle = kit.createSwitch({
        label,
        ariaLabel: label,
        checked: prefs[key],
        disabled: busy,
        onChange: checked => void run(async () => {
          await relay.savePref(key, checked);
          return "撞限接力设置已保存。";
        }),
      });
      disposers.push(toggle);
      controls.append(toggle);
    }
    const checkButton = kit.createButton({
      label: "立即检查撞限接力",
      size: "sm",
      disabled: busy,
      onClick: () => void run(async () => (await relay.check(true)).message || "检查已结束。"),
    });
    disposers.push(checkButton);
    controls.append(checkButton);
  }

  async function run(action) {
    if (disposed || busy) return;
    busy = true;
    status.textContent = "正在处理…";
    render();
    try {
      const message = await action();
      if (!disposed) status.textContent = message;
    } catch (cause) {
      if (!disposed) status.textContent = `接力设置未保存：${formatError(cause)}。可重新操作。`;
    } finally {
      busy = false;
      render();
    }
  }

  const stopPrefs = relay.subscribePrefs(saved => {
    prefs = saved;
    render();
  });
  async function loadPrefs() {
    flushDisposers(disposers);
    controls.replaceChildren();
    status.textContent = "正在读取接力设置…";
    try {
      const saved = await relay.getPrefs();
      if (disposed) return;
      prefs ??= saved;
      status.textContent = "遇到用量限制时，可换用还有额度的账号。";
      render();
    } catch (cause) {
      if (disposed) return;
      status.textContent = `暂时无法读取接力设置：${formatError(cause)}。`;
      const retry = kit.createButton({ label: "重试", size: "sm", onClick: () => void loadPrefs() });
      disposers.push(retry);
      controls.append(retry);
    }
  }
  void loadPrefs();
  return {
    element,
    dispose() {
      disposed = true;
      stopPrefs();
      flushDisposers(disposers);
      element.remove();
    },
  };
}
