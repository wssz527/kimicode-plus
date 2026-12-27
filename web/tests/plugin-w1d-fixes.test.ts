import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

type Dispose = () => void;
type Theme = { scheme: "light" | "dark" };

function pluginFile(plugin: string, file = "renderer.js") {
  return new URL(`../../../../plugins/${plugin}/${file}`, import.meta.url);
}

function decodeStringLiteral(literal: string) {
  const quote = literal[0];
  let out = "";
  for (let i = 1; i < literal.length - 1; i += 1) {
    const ch = literal[i]!;
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i += 1;
    const esc = literal[i];
    if (esc === "n") out += "\n";
    else if (esc === "r") out += "\r";
    else if (esc === "t") out += "\t";
    else if (esc === "\\" || esc === quote || esc === "'" || esc === '"') out += esc;
    else out += `\\${esc ?? ""}`;
  }
  return out;
}

function source(plugin: string, file?: string) {
  const raw = readFileSync(pluginFile(plugin, file), "utf8");
  const decoded: string[] = [raw];
  const literalRe = /^var\s+\w+_default\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*');$/gm;
  for (const match of raw.matchAll(literalRe)) {
    decoded.push(decodeStringLiteral(match[1]!));
  }
  return decoded.join("\n");
}

function rule(css: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, "m"));
  assert.ok(match, `missing CSS rule for ${selector}`);
  return Object.fromEntries(match[1]!.split(";").filter(value => value.trim()).map(value => {
    const colon = value.indexOf(":");
    return [value.slice(0, colon).trim(), value.slice(colon + 1).trim()];
  }));
}

class Element extends FakeElement {
  getRootNode() {
    let root: FakeElement = this;
    while (root.parentElement) root = root.parentElement;
    return root instanceof ShadowRoot ? root : root.ownerDocument;
  }

  appendChild(child: FakeElement) {
    this.append(child);
    return child;
  }
}

class ShadowRoot extends FakeElement {
  constructor(doc: Document) {
    super("#shadow-root");
    this.ownerDocument = doc;
    this.setConnected(true);
  }
}

class Document extends FakeDocument {
  defaultView = { ShadowRoot };

  override createElement(tag: string) {
    const element = new Element(tag);
    element.ownerDocument = this;
    return element;
  }

  createTextNode(text: string) {
    const node = this.createElement("#text");
    node.textContent = text;
    return node;
  }
}

function mountTarget(doc: Document, root = doc.body) {
  const element = doc.createElement("div");
  root.append(element);
  return element;
}

for (const [plugin, selector] of [["agent-config", ".ekdp-ac-page"], ["cache-guard", ".ekdp-cg-root"]]) {
  test(`${plugin} injects settings CSS per mount root and releases it after the last panel`, async t => {
    const { renderSettings } = await import(pluginFile(plugin!).href) as {
      renderSettings(ctx: unknown, target: FakeElement): Dispose | Promise<Dispose>;
    };
    const doc = new Document();
    const shadow = new ShadowRoot(doc);
    const otherShadow = new ShadowRoot(doc);
    const loading = new Promise<never>(() => {});
    const ctx = {
      core: { request: () => loading },
      ui: { kit: {
        createButton: () => doc.createElement("button"),
        createLoadingState: () => doc.createElement("p"),
      } },
    };
    const mount = async (root: FakeElement) => {
      const target = mountTarget(doc, root);
      const dispose = await renderSettings(ctx, target);
      t.after(dispose);
      assert.ok(target.querySelector(selector!));
      return dispose;
    };
    const disposeFirst = await mount(shadow);
    const sharedStyle = shadow.querySelector("style");
    assert.ok(sharedStyle?.textContent.includes(selector!));
    assert.equal(doc.head.querySelector("style"), null);

    const disposeSecond = await mount(shadow);
    const disposeOther = await mount(otherShadow);
    const disposeLight = await mount(doc.body);
    assert.deepEqual(shadow.querySelectorAll("style"), [sharedStyle]);
    const otherStyle = otherShadow.querySelector("style");
    assert.equal(otherStyle?.textContent, sharedStyle?.textContent);
    assert.equal(doc.head.querySelector("style")?.textContent, sharedStyle?.textContent);

    disposeFirst();
    disposeFirst();
    assert.equal(shadow.querySelector("style"), sharedStyle);
    disposeSecond();
    assert.equal(shadow.querySelector("style"), null);
    assert.equal(otherShadow.querySelector("style"), otherStyle);
    disposeLight();
    assert.equal(doc.head.querySelector("style"), null);
    disposeOther();
    assert.equal(otherShadow.querySelector("style"), null);

    const disposeReopened = await mount(shadow);
    const reopenedStyle = shadow.querySelector("style");
    assert.ok(reopenedStyle);
    assert.notEqual(reopenedStyle, sharedStyle);
    disposeSecond();
    assert.equal(shadow.querySelector("style"), reopenedStyle);
    disposeReopened();
    assert.equal(shadow.querySelector("style"), null);
  });
}

test("agent-config's registered settings command opens the official agent tab", async t => {
  type Command = { title: string; run(): Promise<void> };
  const { activate } = await import(pluginFile("agent-config").href) as {
    activate(ctx: unknown): Promise<Dispose>;
  };
  const commands = new Map<string, Command>();
  const opened: string[] = [];
  t.after(await activate({
    ui: { async openSettings(tab: string) { opened.push(tab); } },
    commands: {
      async register(id: string, command: Command) { commands.set(id, command); },
      async unregister(id: string) { commands.delete(id); },
    },
  }));
  const command = [...commands.values()].find(item => item.title === "打开智能体与权限配置");
  assert.ok(command);
  await command.run();
  assert.deepEqual(opened, ["agent"]);
});

test("guard's panel shortcut opens KimiCode+ settings", async t => {
  const { activate } = await import(pluginFile("guard").href) as {
    activate(ctx: unknown): Promise<{ dispose: Dispose }>;
  };
  const doc = new Document();
  const target = mountTarget(doc);
  const opened: string[] = [];
  const handle = await activate({
    ui: { async openSettings(tab: string) { opened.push(tab); } },
    rightPanel: {
      mount({ render }: { render(target: FakeElement): Dispose }) {
        return { dispose: render(target) };
      },
    },
  });
  t.after(handle.dispose);
  const control = target.querySelectorAll("button").find(button => button.textContent === "打开插件设置");
  assert.ok(control);
  control.click();
  assert.deepEqual(opened, ["plugins-ekd"]);
});

test("guard, notifier and profiles use both host theme attributes for native controls", () => {
  const roots = {
    guard: [".ekdp-guard-panel", ".ekdp-guard-banner"],
    notifier: [".ekdp-notifier-host"],
    profiles: [".ekdp-profiles-panel", ".ekdp-profiles-banner"],
  };
  for (const [plugin, selectors] of Object.entries(roots)) {
    const css = source(plugin);
    assert.doesNotMatch(css, /\[data-scheme\s*=\s*["']?dark/);
    assert.match(css, /root\.dataset\.ekdpScheme\s*=\s*scheme;/);
    assert.match(css, /root\.dataset\.colorScheme\s*=\s*scheme;/);
    for (const selector of selectors) {
      assert.equal(rule(css, selector)["color-scheme"], "light");
      assert.equal(rule(css, `${selector}:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"])`)["color-scheme"], "dark");
    }
  }
});

test("planner hides toolbar labels at the panel's 420px breakpoint", () => {
  const css = source("planner");
  assert.equal(rule(css, ".ekd-p")["container-type"], "inline-size");
  assert.match(css, /@container\s*\(max-width:\s*420px\)\s*\{\s*\.ekd-tools \.ekd-label\s*\{\s*display:\s*none\s*\}/);
  assert.doesNotMatch(css, /@media\s*\(max-width:\s*420px\)/);
});

test("snippets' composer pill matches the neighboring plugins and tracks theme changes", async t => {
  const snippets = source("snippets");
  const pillSelector = ".ekdp-snip-toolbar-pill";
  const pill = rule(snippets, pillSelector);
  const hover = rule(snippets, `${pillSelector}:hover`);
  for (const [plugin, selector] of [["pass", ".ekdp-ps-pill"]]) {
    const css = source(plugin!);
    const reference = rule(css, selector!);
    const referenceHover = rule(css, `${selector}:hover`);
    for (const property of ["height", "padding", "border", "border-radius", "background", "color", "font-family", "font-size", "font-weight", "white-space"]) {
      assert.equal(pill[property], reference[property], `${plugin} ${property}`);
    }
    for (const property of ["background", "color"]) {
      assert.equal(hover[property], referenceHover[property], `${plugin} hover ${property}`);
    }
  }

  const { activate } = await import(pluginFile("snippets").href) as {
    activate(ctx: unknown): Promise<{ dispose: Dispose }>;
  };
  const doc = new Document();
  doc.head = doc.createElement("head");
  const target = mountTarget(doc);
  let onThemeChange: ((theme: Theme) => void) | undefined;
  const handle = await activate({
    ui: {
      theme: () => ({ scheme: "dark" }),
      onThemeChange(listener: (theme: Theme) => void) { onThemeChange = listener; },
      mount(slot: string, render: (target: FakeElement) => Dispose) {
        assert.equal(slot, "composer-toolbar");
        return render(target);
      },
    },
  });
  t.after(handle.dispose);
  const button = target.querySelector(`button${pillSelector}`);
  assert.ok(button);
  assert.ok(doc.head.querySelector("style")?.textContent.includes(pillSelector));
  assert.equal(button.dataset.ekdpScheme, "dark");
  assert.equal(button.dataset.colorScheme, "dark");
  assert.ok(onThemeChange);
  onThemeChange({ scheme: "light" });
  assert.equal(button.dataset.ekdpScheme, "light");
  assert.equal(button.dataset.colorScheme, "light");
});

test("diagnostics, ledger and notifier tabs scroll in one row and keep their selected styles", () => {
  const diagnostics = source("diagnostics", "frame.js");
  const ledger = source("ledger", "frame.js");
  const notifier = source("notifier");
  const tabs = [
    [diagnostics, "nav.diag-tabs", ".diag-tab"],
    [ledger, "nav.ekl-tabs", ".ekl-tab"],
    [notifier, ".ekdp-notifier-host .nt-tabs", ":where(.ekdp-notifier-host) .nt-tab"],
  ] as const;
  for (const [css, barSelector, tabSelector] of tabs) {
    const bar = rule(css, barSelector);
    const tab = rule(css, tabSelector);
    assert.equal(bar["flex-wrap"], "nowrap");
    assert.equal(bar["overflow-x"], "auto");
    assert.equal(tab["white-space"], "nowrap");
    assert.equal(tab["flex-shrink"] ?? tab.flex?.split(/\s+/)[1], "0");
  }
  assert.doesNotMatch(diagnostics, /"diag-tab"\s*:\s*"ekdp-p-tab"/);
  assert.equal(rule(diagnostics, ".diag-tab").background, "transparent");
  assert.deepEqual(rule(diagnostics, ".diag-tab.is-active"), {
    color: "var(--ekdp-text)",
    "border-bottom-color": "var(--ekdp-accent)",
    "font-weight": "600",
  });
  assert.equal(rule(ledger, ".ekl-tab.is-active").background, "var(--ekdp-surface-elevated)");
  const selected = rule(notifier, ':where(.ekdp-notifier-host) .nt-tab[aria-selected="true"]');
  assert.equal(selected.background, "var(--color-surface-raised, var(--ekdp-active))");
  assert.equal(selected.color, "var(--ekdp-text)");
  assert.equal(selected["font-weight"], "500");
  assert.equal(rule(notifier, ".ekdp-notifier-host .nt-tabs")["border-radius"], "8px");
});
