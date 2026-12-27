import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const load = (path: string) => import(new URL(`../../../../plugins/${path}`, import.meta.url).href);
const notifier = await load("notifier/renderer.js");
const { createAudioPlayer } = await load("notifier-src/src/services/audio.js");
const { configSnapshot } = await load("notifier-src/src/model/config.js");
const { LruMap } = await load("notifier-src/src/state/lru.js");
const configKey = "notifier.config";
const auditKey = "notifier.auditLog";

type Data = Record<string, unknown>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

class Field extends FakeElement {
  value = "";
  selectionStart = 0;
  focus() { (this.ownerDocument as Document).activeElement = this; }
}

class Document extends FakeDocument {
  activeElement: Field | null = null;
  visibilityState = "visible";
  override createElement(tag: string) {
    const node = new Field(tag);
    node.ownerDocument = this;
    return node;
  }
  createTextNode(value: string) {
    const node = this.createElement("#text");
    node.textContent = value;
    return node;
  }
}

const text = (node: FakeElement): string => node.textContent + node.children.map(text).join("");
function button(doc: Document, label: string) {
  const match = doc.body.querySelectorAll("button").find(node => text(node) === label);
  assert.ok(match, `missing button ${label}`);
  return match;
}

function makeHarness(config: Data, request?: (action: string, data: Data) => unknown, write?: (key: string, data: unknown) => unknown) {
  const sent: Data[] = [];
  const values = new Map<string, unknown>([[configKey, config]]);
  const subscriptions = new Map<string, (event: unknown) => void>();
  const ctx = {
    events: {
      on(scope: string, callback: (event: unknown) => void) {
        subscriptions.set(scope, callback);
        return () => subscriptions.delete(scope);
      },
    },
    activeSessionId: () => "session",
    storage: {
      get: async (key: string) => structuredClone(values.get(key)),
      async set(key: string, data: unknown) {
        await write?.(key, data);
        values.set(key, structuredClone(data));
      },
    },
    core: {
      async request(action: string, data: Data) {
        if (action === "notify.channel.send") sent.push(data);
        return request?.(action, data) ?? (action === "notify.channel.send" ? { ok: true, status: 200 } : {});
      },
    },
  };
  return { ctx, subscriptions, values, sent };
}

const telegram = { id: "tg", name: "Telegram 测试", type: "telegram", hasBotToken: true, chatId: "-100123456" };
const channel = { id: "hook", name: "测试渠道", type: "custom", hasUrl: true };

test("vault status preserves the focused credential editor, clears missing flags, and guards confirmed deletion", async t => {
  const initial = deferred<object>();
  let status: object | Promise<object> = initial.promise;
  let deletes = 0;
  const config = { channels: [telegram, { id: "feishu", name: "研发群", type: "feishu", hasUrl: true, hasSecret: true }] };
  const h = makeHarness(config, action => {
    if (action === "notify.channel.status") return status;
    if (action === "notify.channel.delete") deletes++;
    return {};
  });
  const doc = new Document();
  const unmount = await notifier.renderSettings(h.ctx, doc.body);
  t.after(unmount);
  button(doc, "编辑").click();
  const field = doc.body.querySelector('input[autocomplete="off"]') as Field;
  assert.ok(field);
  field.focus();
  field.value = "editing-token";
  field.selectionStart = 3;
  field.dispatchEvent({ type: "input", preventDefault() {}, stopPropagation() {} });
  initial.resolve({ unlocked: true, channels: { tg: { hasBotToken: true } } });
  await setImmediate();
  assert.equal(doc.body.querySelector('input[autocomplete="off"]'), field);
  assert.equal(doc.activeElement, field);
  assert.equal(field.selectionStart, 3);
  assert.equal(field.value, "editing-token");
  assert.match(text(doc.body.querySelector(".is-editor")!), /已保存密钥 · api.telegram.org/);
  assert.deepEqual(doc.body.querySelectorAll(".nt-url-preview").map(node => node.textContent), ["api.telegram.org · Chat …3456", "凭据未保存"]);
  assert.ok(doc.body.querySelectorAll(".nt-chip").filter(node => node.textContent === "HMAC 加签").every(node => node.hidden));
  status = { unlocked: false, channels: {} };
  button(doc, "删除").click();
  assert.equal(deletes, 0);
  button(doc, "确认删除").click();
  await setImmediate();
  assert.equal(deletes, 0);
  assert.match(text(doc.body), /请先解锁凭据库，再确认删除/);
  assert.equal((h.values.get(configKey) as typeof config).channels.length, 2);
  status = { unlocked: true, channels: { tg: { hasBotToken: true } } };
  button(doc, "删除").click();
  button(doc, "确认删除").click();
  await setImmediate();
  assert.equal(deletes, 1);
  assert.deepEqual((h.values.get(configKey) as typeof config).channels.map(item => item.id), ["feishu"]);
  assert.equal(field.value, "", "detached credential nodes are wiped");
});

test("dispatch distinguishes approval IDs and coalesces failure events with the same turn", async t => {
  const now = new Date(2026, 1, 1, 12).getTime();
  t.mock.method(Date, "now", () => now);
  const h = makeHarness({
    channels: [channel],
    events: { approval_needed: { webhook: true, sound: false }, turn_error: { webhook: true, sound: false } },
    filters: { cooldownSec: 300 },
  });
  const instance = await notifier.activate(h.ctx);
  t.after(instance.dispose);
  const emit = h.subscriptions.get("activity")!;
  for (const kind of ["question", "unsupported"]) {
    emit({ type: "interaction.pending", session_id: "session", payload: { kind, interactionId: kind } });
  }
  for (const id of ["a", "b", "a"]) emit({ type: "interaction.pending", session_id: "session", payload: { interactionId: id } });
  emit({ type: "turns.failed", session_id: "session", payload: { turnId: "failed", requestId: "request", code: 500, at: now - 1000 } });
  emit({ type: "turn.ended", session_id: "session", turn_id: "failed", payload: { state: "failed", at: now } });
  await setImmediate();
  assert.deepEqual(h.sent.map(item => item.dedupeKey), ["hook:approval:session:a", "hook:approval:session:b", "hook:turn:session:failed:failed"]);
  assert.deepEqual(h.sent.map(item => item.timestampIso), [new Date(now).toISOString(), new Date(now).toISOString(), new Date(now - 1000).toISOString()]);
  const audit = h.values.get(auditKey) as Data[];
  assert.equal(audit.filter(item => item.estimated).length, 2);
  assert.ok(audit.some(item => item.at === now - 1000 && !item.estimated));
});

test("cooldown starts only when a route dispatches, and concurrent audit writes preserve order and recover from failure", async t => {
  const release = deferred<void>();
  const allowed = { id: "hook", type: "custom", name: "测试", hasUrl: true, enabled: true };
  let pending = 0;
  let writes = 0;
  const h = makeHarness({ channels: [{ ...allowed, hasUrl: false }], filters: { minTurnDurationSec: 0, cooldownSec: 30 }, events: { turn_completed: { webhook: true, sound: false } } }, action => {
    if (action === "notify.channel.status") return { unlocked: true, channels: { hook: { hasUrl: true } } };
  }, async (key, value) => {
    if (key !== auditKey) return;
    assert.equal(++pending, 1);
    assert.ok(Buffer.byteLength(JSON.stringify(value)) < 28 * 1024);
    try {
      if (++writes === 1) {
        await release.promise;
        throw new Error("simulated disk error");
      }
    } finally {
      pending--;
    }
  });
  const instance = await notifier.activate(h.ctx);
  t.after(instance.dispose);
  const emit = h.subscriptions.get("activity")!;
  emit({ type: "turn.ended", session_id: "session", turn_id: "missing" });
  await setImmediate();
  assert.equal(h.sent.length, 0);
  const doc = new Document();
  const unmount = await notifier.renderSettings(h.ctx, doc.body);
  t.after(unmount);
  await setImmediate();
  emit({ type: "turn.ended", session_id: "session", turn_id: "now-available" });
  emit({ type: "turn.ended", session_id: "other", turn_id: "other" });
  await setImmediate();
  assert.equal(writes, 1);
  assert.deepEqual(h.sent.map(item => item.dedupeKey), ["hook:turn:session:now-available:completed", "hook:turn:other:other:completed"]);
  release.resolve();
  await setImmediate();
  assert.equal(writes, 3);
  assert.deepEqual((h.values.get(auditKey) as Data[]).map(row => row.status), ["ok", "ok", "failed"]);
  assert.throws(() => configSnapshot({ channels: [{ name: "汉字🙂".repeat(4000), botToken: "not-in-config" }] }), /28 KiB/);
  assert.equal(JSON.stringify(configSnapshot({ channels: [telegram] })).includes("botToken"), false);
});

test("DND changes at the precise local boundary and releases its visibility listener on unmount", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(2026, 1, 1, 21, 59, 59, 900) });
  const h = makeHarness({ channels: [channel], filters: { dndEnabled: true, dndStart: "22:00", dndEnd: "07:00" } });
  const doc = new Document();
  const unmount = await notifier.renderSettings(h.ctx, doc.body);
  t.after(unmount);
  const header = doc.body.querySelector(".nt-head")!;
  t.mock.timers.tick(99);
  assert.doesNotMatch(text(header), /静默时段中/);
  t.mock.timers.tick(1);
  assert.match(text(header), /静默时段中/);
  doc.visibilityState = "hidden";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  t.mock.timers.tick(9 * 60 * 60 * 1000);
  assert.match(text(header), /静默时段中/, "a hidden panel should not refresh on the timer");
  doc.visibilityState = "visible";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.doesNotMatch(text(header), /静默时段中/);
  unmount();
  assert.equal(doc.listenerCount("visibilitychange"), 0);
});

test("audio limits in-flight reads, releases audio on stop, and round-trips multi-chunk files", async t => {
  let reads = 0;
  let stopped = 0;
  const decode = deferred<object>();
  const previous = globalThis.Audio;
  class Audio extends EventTarget {
    async play() {}
    pause() { stopped++; }
    removeAttribute() {}
    load() {}
  }
  Object.defineProperty(globalThis, "Audio", { configurable: true, value: Audio });
  t.after(() => {
    if (previous === undefined) Reflect.deleteProperty(globalThis, "Audio");
    else Object.defineProperty(globalThis, "Audio", { configurable: true, value: previous });
  });
  const player = createAudioPlayer({ storage: { blobs: { get: () => { reads++; return decode.promise; } } } });
  t.after(player.dispose);
  const first = player.start("blob:first", 80);
  const second = player.start("blob:second", 80);
  assert.equal(player.start("blob:third", 80).accepted, false);
  assert.equal(reads, 2);
  decode.resolve({ dataBase64: "AQID", name: "sounds/file.wav", contentType: "audio/wav" });
  assert.deepEqual((await Promise.all([first.result, second.result])).map((item: { played: boolean }) => item.played), [true, true]);
  player.stop();
  assert.equal(stopped, 2);
  const bytes = Uint8Array.from({ length: 64001 }, (_, index) => index % 256);
  assert.deepEqual(notifier.base64ToBytes(notifier.bytesToBase64(bytes)), bytes);
  const lru = new LruMap(2);
  lru.set("a", 1).set("b", 2);
  assert.equal(lru.get("a"), 1);
  lru.set("c", 3);
  assert.deepEqual([...lru.keys()], ["a", "c"]);
});

test("canceling slow blob reads frees slots for replaceExisting builtin preview and discards stale blobs", async t => {
  const slow1 = deferred<object>();
  const slow2 = deferred<object>();
  let audioCreated = 0;
  let objectUrlsCreated = 0;
  let oscillatorsStarted = 0;

  class FakeAudio extends EventTarget {
    constructor() {
      super();
      audioCreated += 1;
    }
    async play() {}
    pause() {}
    removeAttribute() {}
    load() {}
  }
  class FakeAudioContext {
    state = "running";
    currentTime = 0;
    destination = {};
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime() {} },
        onended: null as null | (() => void),
        connect() {},
        disconnect() {},
        start() { oscillatorsStarted += 1; },
        stop() {},
      };
    }
  }

  const globals = globalThis as unknown as Record<string, unknown>;
  const prevAudio = globals.Audio;
  const prevAudioContext = globals.AudioContext;
  const prevCreateObjectURL = URL.createObjectURL;
  Object.defineProperty(globalThis, "Audio", { configurable: true, value: FakeAudio });
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: FakeAudioContext });
  URL.createObjectURL = () => {
    objectUrlsCreated += 1;
    return `blob:mock-${objectUrlsCreated}`;
  };
  t.after(() => {
    if (prevAudio === undefined) Reflect.deleteProperty(globalThis, "Audio");
    else Object.defineProperty(globalThis, "Audio", { configurable: true, value: prevAudio });
    if (prevAudioContext === undefined) Reflect.deleteProperty(globalThis, "AudioContext");
    else Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: prevAudioContext });
    URL.createObjectURL = prevCreateObjectURL;
  });

  const pendingReads = new Map<string, Promise<object>>([
    ["slow1", slow1.promise],
    ["slow2", slow2.promise],
  ]);
  const player = createAudioPlayer({
    storage: { blobs: { get: (id: string) => pendingReads.get(id) } },
  });
  t.after(player.dispose);

  const first = player.start("blob:slow1", 80);
  const second = player.start("blob:slow2", 80);
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);

  const third = player.start("builtin:chime", 80, { replaceExisting: true });
  assert.equal(third.accepted, true);
  assert.deepEqual(await third.result, { played: true, label: "清铃（chime）" });
  assert.ok(oscillatorsStarted > 0);

  slow1.resolve({ dataBase64: "AQID", name: "sounds/slow1.wav", contentType: "audio/wav" });
  slow2.resolve({ dataBase64: "AQID", name: "sounds/slow2.wav", contentType: "audio/wav" });
  assert.deepEqual(await first.result, { played: false, label: "播放已停止" });
  assert.deepEqual(await second.result, { played: false, label: "播放已停止" });
  assert.equal(audioCreated, 0, "canceled slow blob reads must not construct Audio");
  assert.equal(objectUrlsCreated, 0, "canceled slow blob reads must not allocate Blob URLs");

  // Also verify via bundled notifier/renderer.js settings UI
  const uiSlow1 = deferred<object>();
  const uiSlow2 = deferred<object>();
  let uiCalls = 0;
  const h = makeHarness({ channels: [channel], audio: { masterVolume: 80 } });
  const uiCtx = {
    ...h.ctx,
    storage: {
      ...h.ctx.storage,
      blobs: {
        list: async () => ({
          items: [{ id: "slow-ui", name: "sounds/slow.wav", sizeBytes: 12, contentType: "audio/wav" }],
          totalBytes: 12,
          quotaBytes: 32 * 1024 * 1024,
        }),
        get: () => {
          uiCalls += 1;
          return uiCalls === 1 ? uiSlow1.promise : uiSlow2.promise;
        },
      },
    },
  };
  const doc = new Document();
  const unmount = await notifier.renderSettings(uiCtx, doc.body);
  t.after(unmount);
  const soundsTab = doc.body.querySelectorAll("button").find(node => text(node).startsWith("提示音"));
  assert.ok(soundsTab, "missing sounds tab");
  soundsTab.click();
  await setImmediate();
  const rows = doc.body.querySelectorAll(".nt-row");
  const chimeRow = rows.find(row => text(row).includes("清铃（chime）"));
  const customRow = rows.find(row => text(row).includes("slow.wav"));
  assert.ok(chimeRow && customRow, "missing builtin chime or custom audio row");
  const builtinPreview = chimeRow.querySelectorAll("button").find(node => text(node) === "试听")!;
  const customPreview = customRow.querySelectorAll("button").find(node => text(node) === "试听")!;
  assert.ok(builtinPreview && customPreview, "missing preview buttons");
  customPreview.click();
  customPreview.click();
  builtinPreview.click();
  await setImmediate();
  assert.match(text(doc.body.querySelector(".nt-notice")!), /正在试听：清铃（chime）/);
  uiSlow1.resolve({ dataBase64: "AQID", name: "sounds/slow.wav", contentType: "audio/wav" });
  uiSlow2.resolve({ dataBase64: "AQID", name: "sounds/slow.wav", contentType: "audio/wav" });
  await setImmediate();
  assert.equal(audioCreated, 0, "bundled UI canceled slow reads must remain discarded");
});

test("turn.ended with explicit null or empty duration falls back to turn.started elapsed time", async t => {
  const h = makeHarness({
    channels: [channel],
    filters: { minTurnDurationSec: 15, cooldownSec: 0 },
    events: { turn_completed: { webhook: true, sound: false } },
  });
  const instance = await notifier.activate(h.ctx);
  t.after(instance.dispose);
  const emit = h.subscriptions.get("activity")!;

  const baseTs = Date.now() + 1000;
  emit({ type: "turn.started", session_id: "session", turn_id: "t-null-ms", timestamp: baseTs });
  emit({
    type: "turn.ended",
    session_id: "session",
    turn_id: "t-null-ms",
    timestamp: baseTs + 25_000,
    payload: { duration_ms: null },
  });
  await setImmediate();
  assert.equal(h.sent.length, 1, "duration_ms: null must fall back to elapsed time instead of 0s");
  assert.match(String(h.sent[0]!.summary), /25 秒/);

  emit({ type: "turn.started", session_id: "session", turn_id: "t-empty", timestamp: baseTs + 30_000 });
  emit({
    type: "turn.ended",
    session_id: "session",
    turn_id: "t-empty",
    timestamp: baseTs + 50_000,
    payload: { durationSec: "", duration_sec: null, durationMs: null, duration_ms: null },
  });
  await setImmediate();
  assert.equal(h.sent.length, 2, "empty/null duration fields must fall back to turn.started diff");
  assert.match(String(h.sent[1]!.summary), /20 秒/);

  emit({ type: "turn.started", session_id: "session", turn_id: "t-zero", timestamp: baseTs + 60_000 });
  emit({
    type: "turn.ended",
    session_id: "session",
    turn_id: "t-zero",
    timestamp: baseTs + 90_000,
    payload: { duration_ms: 0 },
  });
  await setImmediate();
  assert.equal(h.sent.length, 2, "explicit numeric duration_ms: 0 should still be respected as 0s");
});
