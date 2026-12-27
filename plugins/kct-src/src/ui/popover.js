import { AUTO, TARGET_LANGUAGES, LANGUAGE_LABELS } from "../model/language.js";
import { SETTINGS_KEY, PROVIDERS, PROVIDER_LABELS, CREDENTIAL, messageOf } from "../state/settings.js";
import { customEndpoint, describeDestination } from "../services/providers.js";
import { clearTranslationCache } from "../services/cache-store.js";

function createSettingsPopover(ctx, engine, blocks) {
  let panel = null;
  let anchor = null;
  let singleBlock = false;
  let themeSub;

  function toggle(button, enhanced) {
    if (panel && anchor === button) {
      close();
      return;
    }
    open(button, enhanced);
  }

  function open(button, enhanced) {
    close();
    anchor = button;
    singleBlock = enhanced;
    panel = document.createElement("div");
    panel.className = "ekdp-kct-panel ekdp-p-root ekdp-p-card ekdp-p-col";
    panel.dataset.ekdpOwned = "1";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "思考内容翻译设置");
    anchor.setAttribute("aria-expanded", "true");
    const applyTheme = (theme) => {
      const scheme = theme?.scheme === "dark" ? "dark" : "light";
      panel.dataset.ekdpScheme = scheme;
      panel.dataset.colorScheme = scheme;
    };
    applyTheme(ctx.ui?.theme?.());
    themeSub = ctx.ui?.onThemeChange?.(applyTheme);
    (button.ownerDocument || document).body.appendChild(panel);
    render();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
  }

  function close(restoreFocus = false) {
    if (!panel) return;
    themeSub?.dispose?.();
    themeSub = undefined;
    panel.remove();
    panel = null;
    if (anchor?.isConnected) {
      anchor.setAttribute("aria-expanded", "false");
      if (restoreFocus) anchor.focus();
    }
    anchor = null;
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  }

  function closeFor(button) {
    if (anchor === button) close();
  }

  function refresh() {
    if (panel) render();
  }

  function dispose() {
    close();
  }

  function onPointerDown(event) {
    if (!panel) return;
    const target = event.composedPath?.()[0] ?? event.target;
    if (panel.contains(target) || anchor?.contains(target)) return;
    close();
  }

  function onKeyDown(event) {
    if (!panel || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }

  function place() {
    if (!panel) return;
    if (!anchor?.isConnected) {
      close();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(320, Math.max(240, window.innerWidth - 16));
    panel.style.width = `${width}px`;
    panel.style.visibility = "hidden";
    const height = panel.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - 6);
    }
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.visibility = "visible";
  }

  function render() {
    if (!panel) return;
    panel.replaceChildren();

    const heading = document.createElement("div");
    heading.className = "ekdp-kct-panel-head";
    const title = document.createElement("strong");
    title.textContent = "翻译设置";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "ekdp-kct-btn";
    closeButton.textContent = "关闭";
    closeButton.addEventListener("click", () => close(true));
    heading.append(title, closeButton);

    const note = document.createElement("p");
    note.className = "ekdp-kct-note";
    note.setAttribute("aria-live", "polite");

    async function apply(patch) {
      try {
        const latest = await ctx.storage.get(SETTINGS_KEY);
        const next = { ...engine.settings, ...latest, ...patch };
        delete next.endpointConfirmed;
        if (next.provider === "custom" && patch.customEndpoint) next.endpointConfirmed = true;
        await ctx.storage.set(SETTINGS_KEY, next);
        Object.assign(engine.settings, next);
        window.dispatchEvent(new CustomEvent("ekdp-kct:settings", { detail: { source: "inline" } }));
      } catch (error) {
        note.textContent = `保存失败：${messageOf(error)}`;
      }
    }

    const language = selectControl(
      [[AUTO, "跟随界面语言"], ...TARGET_LANGUAGES.map(code => [code, LANGUAGE_LABELS[code] ?? code])],
      engine.settings.targetLanguage,
      value => void apply({ targetLanguage: value }),
    );
    const provider = selectControl(
      PROVIDERS.map(value => [value, PROVIDER_LABELS[value]]),
      engine.settings.provider,
      value => {
        void apply({ provider: value }).then(render);
      },
    );

    const auto = document.createElement("label");
    auto.className = "ekdp-kct-check";
    const autoInput = document.createElement("input");
    autoInput.type = "checkbox";
    autoInput.className = "ekdp-p-switch";
    autoInput.setAttribute("role", "switch");
    autoInput.checked = engine.settings.autoTranslate !== false;
    autoInput.addEventListener("change", () => void apply({ autoTranslate: autoInput.checked }));
    auto.append(autoInput, document.createTextNode(" 展开后自动翻译"));

    panel.append(heading, field("目标语言", language), field("翻译服务", provider), auto);
    if (engine.settings.provider === "custom") panel.append(customFields(apply));

    const stats = document.createElement("p");
    stats.className = "ekdp-kct-note ekdp-kct-stats";
    const refreshStats = () => {
      stats.textContent =
        `${singleBlock ? 1 : blocks.size} 个思考块 · 缓存 ${engine.cacheCount()} 段 · ` +
        `${PROVIDER_LABELS[engine.settings.provider] ?? engine.settings.provider}`;
    };
    refreshStats();

    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "ekdp-kct-btn";
    clear.textContent = "清除翻译缓存";
    clear.addEventListener("click", async () => {
      clear.disabled = true;
      try {
        await clearTranslationCache(ctx.storage, "inline");
        clear.textContent = "缓存已清除";
        refreshStats();
      } catch (error) {
        stats.textContent = `清除缓存失败：${messageOf(error)}`;
      } finally {
        clear.disabled = false;
      }
    });

    const tools = document.createElement("div");
    tools.className = "ekdp-kct-panel-actions";
    tools.append(clear);

    const hint = document.createElement("p");
    hint.className = "ekdp-kct-note";
    hint.textContent = describeDestination(engine.settings);

    panel.append(tools, stats, hint, note);
    place();
  }

  function customFields(apply) {
    const wrap = document.createElement("div");
    wrap.className = "ekdp-kct-custom";

    const endpointInput = document.createElement("input");
    endpointInput.type = "url";
    endpointInput.className = "ekdp-kct-input";
    endpointInput.placeholder = "https://…/v1/chat/completions";
    endpointInput.value = engine.settings.customEndpoint || "";
    const endpointNote = document.createElement("p");
    endpointNote.className = "ekdp-kct-note";
    endpointNote.textContent = engine.settings.customEndpoint ? "" : "尚未填写端点，翻译会暂停。";
    endpointInput.addEventListener("change", () => {
      const raw = endpointInput.value.trim();
      if (raw && !customEndpoint({ customEndpoint: raw })) {
        endpointNote.textContent =
          "远程端点必须使用 HTTPS；本机地址可用 http://127.0.0.1、http://[::1] 或 http://localhost。";
        return;
      }
      endpointNote.textContent = raw ? "" : "尚未填写端点，翻译会暂停。";
      void apply({ customEndpoint: customEndpoint({ customEndpoint: raw }) }).then(render);
    });

    const modelInput = document.createElement("input");
    modelInput.type = "text";
    modelInput.className = "ekdp-kct-input";
    modelInput.placeholder = "模型名（可选）";
    modelInput.value = engine.settings.customModel || "";
    modelInput.addEventListener("change", () => void apply({ customModel: modelInput.value.trim() }));

    const credential = document.createElement("p");
    credential.className = "ekdp-kct-note";
    void refreshCredential(credential);

    const openSettings = document.createElement("button");
    openSettings.type = "button";
    openSettings.className = "ekdp-kct-btn";
    openSettings.textContent = "打开插件设置";
    openSettings.addEventListener("click", () => {
      if (!ctx.ui.openSettings) {
        credential.textContent = "当前宿主没有打开设置页的入口，请在插件列表里打开“思考内容翻译”。";
        return;
      }
      void ctx.ui.openSettings("plugins-ekd").catch(error => {
        credential.textContent = `无法打开设置页：${messageOf(error)}`;
      });
    });

    const endpointField = field("自定义端点（OpenAI 兼容）", endpointInput);
    endpointField.append(endpointNote);
    wrap.append(endpointField, field("模型名", modelInput), credential, openSettings);
    return wrap;
  }

  async function refreshCredential(node) {
    try {
      const result = await ctx.core.request("credentials.list");
      const entry = Array.isArray(result?.items) ? result.items.find(item => item?.name === CREDENTIAL) : null;
      node.textContent = entry?.stored
        ? entry.unlocked
          ? "密钥已保存，当前可用，插件不留存，按设置发给所选服务。"
          : "密钥已保存，当前已锁定，解锁后可用。"
        : "尚未保存密钥，多数自定义服务需要密钥。";
    } catch (error) {
      node.textContent = `无法读取密钥状态，${messageOf(error)}`;
    }
  }

  function field(labelText, control) {
    const wrap = document.createElement("label");
    wrap.className = "ekdp-kct-field";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    wrap.append(caption, control);
    return wrap;
  }

  function selectControl(options, value, onChange) {
    const select = document.createElement("select");
    select.className = "ekdp-kct-input";
    for (const [optionValue, label] of options) {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = label;
      select.append(option);
    }
    select.value = value;
    select.addEventListener("change", () => onChange(select.value));
    return select;
  }

  return { toggle, closeFor, refresh, dispose };
}

export { createSettingsPopover };
