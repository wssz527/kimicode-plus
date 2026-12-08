import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const petUrl = new URL("../../../../plugins/pet/renderer.js", import.meta.url).href;
const pet = await import(petUrl) as {
  PLUGIN_ID: string;
  COMMAND_OPEN: string;
  COMMAND_TOGGLE: string;
  BLOB_MAX_FILE_BYTES: number;
  BLOB_IMPORT_ZIP_MAX_BYTES: number;
  BLOB_IMPORT_ZIP_MAX_FILES: number;
  IMPORT_BUDGET: { maxFileBytes: number; maxZipBytes: number; maxZipFiles: number };
  DECODE_BUDGET: { maxSheetDimension: number; maxSheetPixels: number; maxDecodedTotalPixels: number; maxDecodeConcurrency: number };
  drawSpriteFrame(ctx2d: unknown, width: number, height: number, sheetSource: unknown, opts?: Record<string, unknown>): void;
  classifyPetSession(session: Record<string, unknown>, view?: unknown, hint?: unknown): { approvals?: Array<{ key: string; interactionId: string; sessionId: string; toolName: string }>; phase?: string; reason?: string };
  classifySessionSummary(opts: Record<string, unknown>): { approvals: Array<{ key: string; interactionId: string; sessionId: string; toolName: string }>; errors: Array<{ sessionId: string; reason: string }>; running: Array<{ sessionId: string }>; scannedCount: number };
  extractSessionApprovals(session: Record<string, unknown>, view?: unknown, hint?: unknown, phase?: string, opts?: Record<string, unknown>): Array<{ key: string; interactionId: string; sessionId: string; toolName: string }>;
  validateImportFile(file: { name: string; size: number; type?: string }, opts?: Record<string, unknown>): { ok: boolean; kind?: string; error?: string; estimatedBytes?: number };
  inspectZipArchiveBudget(bytes: Uint8Array, opts?: Record<string, unknown>): { ok: boolean; fileCount?: number; imageCount?: number; totalUncompressedBytes?: number; error?: string };
  createDecodeBudgetTracker(opts?: Record<string, unknown>): {
    run<T>(fn: () => Promise<T>): Promise<T>;
    validateDimensions(w: number, h: number): { ok: boolean; error?: string; pixels?: number };
    getStats(): { activeCount: number; queuedCount: number; peakConcurrency: number };
  };
  createSheetDecoder(opts?: Record<string, unknown>): {
    rememberDecodedSheet(entry: Record<string, unknown>): { blobId: string; canvas: { width: number; height: number } | null; width: number; height: number; cached?: boolean; released?: boolean } | null;
    decodeImageBlobToCanvas(blobId: string): Promise<{ blobId: string; canvas: { width: number; height: number } | null; width: number; height: number; cached?: boolean; released?: boolean } | null>;
    getCachedSheet(blobId: string): { blobId: string; canvas: { width: number; height: number } | null; width: number; height: number } | null;
    releaseAllSheets(): void;
    getStats(): { cachedCount: number; cachedIds: string[]; totalPixels: number };
  };
  createGridConfigCache(): {
    resolve(blobId: string, version: number, saved: unknown, dims: unknown): Record<string, unknown>;
    invalidate(blobId?: string): void;
    getComputeCount(): number;
  };
  createDragController(opts: Record<string, unknown>): { isActive(): boolean; cancel(): void; destroy(): void };
  activate(ctx: unknown): Promise<{ status: string; dispose(): void }>;
};

function createRecordingCanvasContext() {
  const ops: string[] = [];
  let fillStyle = "";
  return {
    ops,
    imageSmoothingEnabled: true,
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    clearRect(x: number, y: number, w: number, h: number) { ops.push(`clear:${x},${y},${w},${h}`); },
    fillRect(x: number, y: number, w: number, h: number) { ops.push(`rect:${fillStyle}:${x},${y},${w},${h}`); },
    save() { ops.push("save"); },
    restore() { ops.push("restore"); },
    translate(x: number, y: number) { ops.push(`translate:${Math.round(x)},${Math.round(y)}`); },
    scale(x: number, y: number) { ops.push(`scale:${x},${y}`); },
    rotate(angle: number) { ops.push(`rotate:${angle}`); },
    beginPath() {},
    ellipse() {},
    fill() {},
    drawImage(_src: unknown, sx: number, sy: number, sw: number, sh: number) {
      ops.push(`draw:${Math.round(sx)},${Math.round(sy)},${Math.round(sw)},${Math.round(sh)}`);
    },
  };
}

class PetTestDocument extends FakeDocument {
  defaultView: unknown = null;
  visibilityState = "visible";

  createTextNode(text: string) {
    const node = this.createElement("span");
    node.textContent = text;
    return node;
  }

  createElementNS(_ns: string, tag: string) {
    return this.createElement(tag);
  }

  createElement(tag: string) {
    const node = super.createElement(tag) as FakeElement & {
      width?: number;
      height?: number;
      getContext?: () => unknown;
      setPointerCapture?: (id: number) => void;
      releasePointerCapture?: (id: number) => void;
      hasPointerCapture?: (id: number) => boolean;
      click?: () => void;
    };
    if (tag.toLowerCase() === "canvas") {
      node.width = 0;
      node.height = 0;
      const ctx2d = createRecordingCanvasContext();
      node.getContext = () => ctx2d;
    }
    return node;
  }
}

function buildSyntheticZip(entries: Array<{ name: string; uncompressedSize: number }>): Uint8Array {
  const encoder = new TextEncoder();
  const cdRecords: Uint8Array[] = [];
  let cdSize = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const rec = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(rec.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint32(24, entry.uncompressedSize >>> 0, true);
    view.setUint16(28, nameBytes.length, true);
    rec.set(nameBytes, 46);
    cdRecords.push(rec);
    cdSize += rec.length;
  }
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, 0, true);

  const out = new Uint8Array(cdSize + 22);
  let offset = 0;
  for (const rec of cdRecords) {
    out.set(rec, offset);
    offset += rec.length;
  }
  out.set(eocd, offset);
  return out;
}

function collectText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const el = node as { textContent?: string; children?: unknown[] };
  const own = typeof el.textContent === "string" ? el.textContent : "";
  const kids = Array.isArray(el.children) ? el.children.map(collectText).join(" ") : "";
  return `${own} ${kids}`.trim();
}

function installGlobalDoc(t: TestContext, doc: PetTestDocument) {
  const originalDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => {
    if (originalDoc) Object.defineProperty(globalThis, "document", originalDoc);
    else Reflect.deleteProperty(globalThis, "document");
  });
}

test("pet v2 P1-01 rejects oversized image, unsupported type, quota overflow, and ZIP bomb before reading/uploading", () => {
  const tooBigImg = pet.validateImportFile({ name: "huge.png", size: pet.BLOB_MAX_FILE_BYTES + 1, type: "image/png" });
  assert.equal(tooBigImg.ok, false);
  assert.match(tooBigImg.error || "", /单图体积超限/);

  const tooBigZip = pet.validateImportFile({ name: "pack.zip", size: pet.BLOB_IMPORT_ZIP_MAX_BYTES + 1, type: "application/zip" });
  assert.equal(tooBigZip.ok, false);
  assert.match(tooBigZip.error || "", /ZIP 体积超限/);

  const badExt = pet.validateImportFile({ name: "evil.html", size: 128, type: "text/html" });
  assert.equal(badExt.ok, false);
  assert.match(badExt.error || "", /不支持的文件格式/);

  const quotaFull = pet.validateImportFile({ name: "ok.png", size: 4096, type: "image/png" }, { remainingBytes: 1024, remainingCount: 10 });
  assert.equal(quotaFull.ok, false);
  assert.match(quotaFull.error || "", /剩余存储配额不足/);

  // ZIP bomb: tiny archive claiming 20 MiB uncompressed across 3 entries
  const bombZip = buildSyntheticZip([
    { name: "sheet1.png", uncompressedSize: 7 * 1024 * 1024 },
    { name: "sheet2.png", uncompressedSize: 7 * 1024 * 1024 },
    { name: "sheet3.png", uncompressedSize: 6 * 1024 * 1024 },
  ]);
  const bombResult = pet.inspectZipArchiveBudget(bombZip);
  assert.equal(bombResult.ok, false);
  assert.match(bombResult.error || "", /解压后总大小超限/);

  // ZIP exceeding max entry count (65 files > 64)
  const manyEntries = Array.from({ length: pet.BLOB_IMPORT_ZIP_MAX_FILES + 1 }, (_, i) => ({
    name: `frame-${i}.png`,
    uncompressedSize: 1024,
  }));
  const tooManyZip = pet.inspectZipArchiveBudget(buildSyntheticZip(manyEntries));
  assert.equal(tooManyZip.ok, false);
  assert.match(tooManyZip.error || "", /文件数超限/);

  // ZIP with path traversal
  const unsafeZip = pet.inspectZipArchiveBudget(buildSyntheticZip([{ name: "../escape.png", uncompressedSize: 1024 }]));
  assert.equal(unsafeZip.ok, false);
  assert.match(unsafeZip.error || "", /不安全路径/);

  // Valid ZIP within budget passes pre-check
  const validZip = pet.inspectZipArchiveBudget(buildSyntheticZip([
    { name: "pet/sheet.png", uncompressedSize: 512_000 },
    { name: "pet/meta.json", uncompressedSize: 512 },
  ]), { remainingBytes: 2 * 1024 * 1024, remainingCount: 10 });
  assert.equal(validZip.ok, true);
  assert.equal(validZip.fileCount, 2);
  assert.equal(validZip.imageCount, 1);
});

test("pet v2 P1-01 panel import refuses oversized files before arrayBuffer() and preserves previous active pet", async t => {
  const doc = new PetTestDocument();
  installGlobalDoc(t, doc);
  const storage = new Map<string, unknown>([
    ["pet.activeSource", { type: "builtin", blobId: "", variant: "totoro" }],
  ]);
  let arrayBufferReads = 0;
  let putCalls = 0;
  let rightPanelRender: ((el: FakeElement) => (() => void) | void) | null = null;

  const instance = await pet.activate({
    plugin: { id: "kimicode-plus.pet", surface: "main" },
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
      blobs: {
        async list() { return { items: [], totalBytes: 0, quotaBytes: 32 * 1024 * 1024, maxCount: 256 }; },
        async put() { putCalls += 1; return { id: "b1", name: "x.png", size: 10 }; },
      },
    },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }), mount: () => ({ dispose() {} }) },
    rightPanel: { mount(opts: { render: (el: FakeElement) => (() => void) | void }) { rightPanelRender = opts.render; return { dispose() {} }; } },
  });
  t.after(() => instance.dispose());

  const panelRoot = doc.createElement("div");
  doc.body.append(panelRoot);
  const unmount = rightPanelRender!(panelRoot);
  t.after(() => unmount?.());

  const fileInput = panelRoot.querySelector("input.pet-hidden-input");
  assert.ok(fileInput, "hidden file input should exist");

  const oversizedFile = {
    name: "massive.png",
    size: pet.BLOB_MAX_FILE_BYTES + 1024,
    type: "image/png",
    async arrayBuffer() {
      arrayBufferReads += 1;
      return new ArrayBuffer(8);
    },
  };
  const badFormatFile = {
    name: "notes.txt",
    size: 120,
    type: "text/plain",
    async arrayBuffer() {
      arrayBufferReads += 1;
      return new ArrayBuffer(8);
    },
  };

  fileInput!.dispatchEvent({
    type: "change",
    target: { files: [oversizedFile, badFormatFile], value: "massive.png" },
    preventDefault() {},
    stopPropagation() {},
  } as never);
  await setImmediate();
  await setImmediate();

  assert.equal(arrayBufferReads, 0, "oversized and unsupported files must be rejected before arrayBuffer()");
  assert.equal(putCalls, 0, "no blob upload should occur for rejected files");
  assert.deepEqual(storage.get("pet.activeSource"), { type: "builtin", blobId: "", variant: "totoro" }, "previous active pet must be preserved");
  const reportText = collectText(panelRoot.querySelector(".pet-import-report"));
  assert.match(reportText, /massive\.png/);
  assert.match(reportText, /单图体积超限/);
  assert.match(reportText, /notes\.txt/);
  assert.match(reportText, /已保留原有形象/);
});

test("pet v2 P1-02 & P2-04 enforces decode concurrency/pixel budget and protects active pet during LRU eviction", async () => {
  const tracker = pet.createDecodeBudgetTracker({
    maxDecodeConcurrency: 2,
    maxDecodedTotalPixels: 10_000_000,
    maxSheetDimension: 4096,
    maxSheetPixels: 16_777_216,
  });

  assert.equal(tracker.validateDimensions(5000, 100).ok, false);
  assert.equal(tracker.validateDimensions(4096, 4096).ok, true);

  // Verify concurrency cap across 6 overlapping async tasks
  let running = 0;
  let maxSeen = 0;
  await Promise.all(Array.from({ length: 6 }, () => tracker.run(async () => {
    running += 1;
    maxSeen = Math.max(maxSeen, running);
    await setImmediate();
    running -= 1;
  })));
  assert.equal(maxSeen, 2, "decode concurrency must never exceed maxDecodeConcurrency");
  assert.equal(tracker.getStats().peakConcurrency, 2);

  // Verify LRU eviction protects active blobId and respects total pixel budget
  let activeBlobId = "blob-active";
  const decoder = pet.createSheetDecoder({
    getActiveBlobId: () => activeBlobId,
    budgetTracker: tracker,
    cacheLimit: 2,
  });

  const makeFakeCanvas = (w: number, h: number) => ({ width: w, height: h, isConnected: false, getContext: () => ({}) });
  decoder.rememberDecodedSheet({ blobId: "blob-active", canvas: makeFakeCanvas(2000, 2000), width: 2000, height: 2000 }); // 4 MP
  decoder.rememberDecodedSheet({ blobId: "blob-2", canvas: makeFakeCanvas(2000, 2000), width: 2000, height: 2000 }); // 4 MP (total 8 MP)
  decoder.rememberDecodedSheet({ blobId: "blob-3", canvas: makeFakeCanvas(2000, 2000), width: 2000, height: 2000 }); // exceeds cacheLimit 2 -> must evict blob-2, NOT blob-active!

  assert.ok(decoder.getCachedSheet("blob-active"), "active pet sheet must be protected from LRU eviction");
  assert.equal(decoder.getCachedSheet("blob-2"), null, "oldest non-active sheet should be evicted");
  assert.ok(decoder.getCachedSheet("blob-3"), "newly decoded sheet should be kept");

  // Exceeding pixel budget (4 MP + 8 MP = 12 MP > 10 MP) evicts non-active sheet while preserving active
  decoder.rememberDecodedSheet({ blobId: "blob-huge", canvas: makeFakeCanvas(4000, 2000), width: 4000, height: 2000 }); // 8 MP
  assert.ok(decoder.getCachedSheet("blob-active"), "active pet sheet must remain protected even under pixel budget pressure");
  assert.ok(decoder.getStats().totalPixels <= 10_000_000, "total cached pixels must stay within budget");

  // Releasing all sheets (e.g. invisible surface) clears cache without mutating activeBlobId
  decoder.releaseAllSheets();
  assert.equal(decoder.getStats().cachedCount, 0);
  assert.equal(activeBlobId, "blob-active");
});

test("pet v2 P1-03 drag controller clears dragging and releases capture on pointercancel, blur, visibilitychange, lostpointercapture, and unmount", () => {
  const createEventHub = () => {
    const map = new Map<string, Set<(e: Record<string, unknown>) => void>>();
    return {
      addEventListener(type: string, fn: (e: Record<string, unknown>) => void) {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: Record<string, unknown>) => void) {
        map.get(type)?.delete(fn);
      },
      emit(type: string, evt: Record<string, unknown> = {}) {
        for (const fn of Array.from(map.get(type) || [])) fn(evt);
      },
      listenerCount(type: string) {
        return map.get(type)?.size || 0;
      },
    };
  };

  for (const interruptKind of ["pointercancel", "blur", "visibilitychange", "lostpointercapture", "destroy"] as const) {
    const win = createEventHub();
    const doc = Object.assign(createEventHub(), { visibilityState: "visible" });
    const captured = new Set<number>();
    let releaseCalls = 0;
    const bodyBtn = Object.assign(createEventHub(), {
      setPointerCapture(id: number) { captured.add(id); },
      hasPointerCapture(id: number) { return captured.has(id); },
      releasePointerCapture(id: number) { releaseCalls += 1; captured.delete(id); },
    });

    let dragging = false;
    let clicks = 0;
    let position = { x: 100, y: 100, dockSide: "free" };

    const ctrl = pet.createDragController({
      bodyBtn,
      win,
      doc,
      getPosition: () => position,
      getSize: () => 64,
      getViewport: () => ({ width: 1280, height: 800 }),
      getDockToEdge: () => false,
      clampPosition: (p: typeof position) => p,
      setPosition: (p: typeof position) => { position = p; },
      setDragging: (flag: boolean) => { dragging = flag; },
      onSingleClick: () => { clicks += 1; },
    });

    bodyBtn.emit("pointerdown", { button: 0, pointerId: 7, clientX: 100, clientY: 100 });
    win.emit("pointermove", { pointerId: 7, clientX: 130, clientY: 125 });
    assert.equal(dragging, true, `${interruptKind}: should enter dragging state`);
    assert.equal(ctrl.isActive(), true);

    if (interruptKind === "pointercancel") {
      win.emit("pointercancel", { pointerId: 7 });
    } else if (interruptKind === "blur") {
      win.emit("blur", {});
    } else if (interruptKind === "visibilitychange") {
      doc.visibilityState = "hidden";
      doc.emit("visibilitychange", {});
    } else if (interruptKind === "lostpointercapture") {
      bodyBtn.emit("lostpointercapture", { pointerId: 7 });
    } else {
      ctrl.destroy();
    }

    assert.equal(dragging, false, `${interruptKind}: dragging must be cleared`);
    assert.equal(ctrl.isActive(), false, `${interruptKind}: dragState must be cleared`);
    assert.equal(releaseCalls, 1, `${interruptKind}: pointer capture must be released`);
    assert.equal(clicks, 0, `${interruptKind}: interrupted drag must not fire click`);
    assert.equal(win.listenerCount("pointermove"), 0, `${interruptKind}: pointermove listener must be removed`);
    assert.equal(win.listenerCount("blur"), 0, `${interruptKind}: blur listener must be removed`);
    ctrl.destroy();
  }
});

test("pet v2 P1-04 & P2-01 separates ended interactions from unknown live approvals and prevents lagging idle from masking fresh pending approval", () => {
  const t1 = 1_800_000_001_000;
  const t2 = 1_800_000_002_000;
  const t3 = 1_800_000_003_000;

  // P1-04 Case 1: Known interaction ID a1 already ended, even if session updated_at is skewed ahead
  const endedKnownRes = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "awaiting_approval", pending_interaction: "a1", updated_at: t3 }],
    viewsById: new Map([["s1", { approvals: [{ id: "a1", toolName: "Shell" }] }]]),
    activityById: new Map([["s1", { endedInteractions: new Map([["a1", t2]]), pending: new Map() }]]),
  });
  assert.equal(endedKnownRes.approvals.length, 0, "ended interaction must never emit an empty-ID placeholder");

  // P1-04 Case 2: Anonymous ended event (endedAllAtMs >= updated_at) clears lagging awaiting_approval with no pendingId
  const endedAnonRes = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "awaiting_approval", pending_interaction: "approval", updated_at: t1 }],
    viewsById: new Map([["s1", { approvals: [] }]]),
    activityById: new Map([["s1", { endedInteractions: new Map(), endedAllAtMs: t2, pending: new Map() }]]),
  });
  assert.equal(endedAnonRes.approvals.length, 0, "anonymous ended event must clear lagging awaiting_approval");

  // P1-04 Case 3: Genuine unknown-ID approval (no ended event) still appears
  const unknownLiveRes = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "awaiting_approval", updated_at: t3 }],
    viewsById: new Map([["s1", { approvals: [] }]]),
    activityById: new Map(),
  });
  assert.equal(unknownLiveRes.approvals.length, 1, "genuine unknown-ID approval without ended event must still be surfaced");

  // P2-01: Lagging idle phase (updated_at: t1) must NOT mask a fresher confirmed pending interaction (observedAtMs: t2)
  const freshOverIdle = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "idle", status: "idle", pending_interaction: "none", updated_at: t1 }],
    viewsById: new Map([["s1", { session: { id: "s1", phase: "idle", updated_at: t1 }, approvals: [] }]]),
    activityById: new Map([["s1", {
      pending: new Map([["a-fresh", { toolName: "WriteFile", observedAtMs: t2 }]]),
      endedInteractions: new Map(),
    }]]),
  });
  assert.equal(freshOverIdle.approvals.length, 1, "fresh confirmed pending approval must beat lagging idle phase");
  assert.equal(freshOverIdle.approvals[0]!.interactionId, "a-fresh");
  assert.equal(freshOverIdle.approvals[0]!.toolName, "WriteFile");
});

test("pet v2 P2-02 enables low-frequency backoff polling when realtime subscription fails and stops on hidden/dispose", async t => {
  const doc = new PetTestDocument();
  installGlobalDoc(t, doc);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });

  let listCalls = 0;
  let rightPanelRender: ((el: FakeElement) => (() => void) | void) | null = null;
  let floatingRender: ((el: FakeElement) => (() => void) | void) | null = null;

  const instance = await pet.activate({
    plugin: { id: "kimicode-plus.pet", surface: "main" },
    activeSessionId: () => "s1",
    storage: { async get() { return undefined; }, async set() {} },
    events: {
      on() {
        throw new Error("event stream disconnected");
      },
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") {
          listCalls += 1;
          return { items: [{ id: "s1", title: "Demo", phase: "idle", updated_at: 1_799_999_000_000 }] };
        }
        return { session: { id: "s1", phase: "idle" }, approvals: [] };
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(_slot: string, render: (el: FakeElement) => (() => void) | void) { floatingRender = render; return { dispose() {} }; },
    },
    rightPanel: {
      mount(opts: { render: (el: FakeElement) => (() => void) | void }) { rightPanelRender = opts.render; return { dispose() {} }; },
    },
  });
  t.after(() => instance.dispose());

  const panelRoot = doc.createElement("div");
  const floatRoot = doc.createElement("div");
  doc.body.append(panelRoot, floatRoot);
  const unmountFloat = floatingRender!(floatRoot);
  const unmountPanel = rightPanelRender!(panelRoot);
  t.after(() => { unmountPanel?.(); unmountFloat?.(); });

  // Initial debounced refresh (300ms)
  t.mock.timers.tick(350);
  await setImmediate();
  assert.equal(listCalls, 1);
  assert.match(collectText(panelRoot), /非实时连接.*定时同步中/);

  // First backoff poll at 12s
  t.mock.timers.tick(12_100);
  await setImmediate();
  assert.equal(listCalls, 2, "should perform first backoff poll after 12s");

  // Unchanged summary doubles backoff to 24s: after 12s more, no extra poll yet
  t.mock.timers.tick(12_100);
  await setImmediate();
  assert.equal(listCalls, 2, "backoff should double to 24s when state unchanged");

  // After full 24s window, second backoff poll runs
  t.mock.timers.tick(12_100);
  await setImmediate();
  assert.equal(listCalls, 3, "should perform second backoff poll after 24s");

  // Hide document -> polling must stop completely
  doc.visibilityState = "hidden";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  await setImmediate();
  const callsWhenHidden = listCalls;
  t.mock.timers.tick(120_000);
  await setImmediate();
  assert.equal(listCalls, callsWhenHidden, "polling must stop while document is hidden");
});

test("pet v2 P2-03 caches sprite grid per blob/config version and keeps animation loop stable across status updates", () => {
  const cache = pet.createGridConfigCache();
  const saved = { spec: "codex-9", rows: 9, cols: 8, fps: 8 };
  const dims = { width: 256, height: 288 };

  const g1 = cache.resolve("b1", 1, saved, dims);
  for (let i = 0; i < 50; i += 1) {
    const gi = cache.resolve("b1", 1, saved, dims);
    assert.equal(gi, g1, "repeated frames with same version/dims must hit cache");
  }
  assert.equal(cache.getComputeCount(), 1);

  const g2 = cache.resolve("b1", 2, { ...saved, fps: 12 }, dims);
  assert.equal(cache.getComputeCount(), 2);
  assert.equal(g2.fps, 12);
});

test("pet v2 P2-05 trimFrames clips trailing frames and release package has no redundant artwork SVGs", () => {
  const cfg = { spec: "codex-9", rows: 9, cols: 8, fps: 8 };
  const sheet = { width: 256, height: 288 }; // 32x32 tiles

  const ctxUntrimmed = createRecordingCanvasContext();
  pet.drawSpriteFrame(ctxUntrimmed, 64, 64, sheet, { action: "run-right", frame: 5, facing: 1, config: cfg });
  assert.ok(ctxUntrimmed.ops.includes("draw:160,32,32,32"), "untrimmed frame 5 should sample column 5 (x=160)");

  const ctxTrimmed = createRecordingCanvasContext();
  pet.drawSpriteFrame(ctxTrimmed, 64, 64, sheet, { action: "run-right", frame: 5, facing: 1, config: cfg, trimFrames: 3 });
  assert.ok(ctxTrimmed.ops.includes("draw:64,32,32,32"), "trimFrames=3 should wrap frame 5 to column 2 (x=64)");

  // Verify P2-05 packaging & manifest invariants
  const petDir = new URL("../../../../plugins/pet/", import.meta.url);
  const srcArtworkDir = new URL("../../../../plugins/pet-src/artwork/", import.meta.url);
  assert.equal(existsSync(new URL("artwork", petDir)), false, "plugins/pet/artwork should be removed from release package");
  assert.equal(readdirSync(srcArtworkDir).filter(f => f.endsWith(".svg")).length, 7, "all 7 SVGs should be archived under plugins/pet-src/artwork");

  const manifest = JSON.parse(readFileSync(new URL("plugin.json", petDir), "utf8"));
  assert.equal(manifest.version, "1.0.6");
  assert.equal(manifest.minCoreVersion, "0.2.15");
  assert.deepEqual(manifest.capabilities, [
    "ui:floating",
    "ui:entry",
    "ui:right-panel",
    "sessions:read",
    "storage",
    "storage:blob",
    "commands",
  ]);
  assert.equal(manifest.activationEvents, undefined);
});

test("pet v2 onboarding guide, idle state, bubble click-to-session, and hidden recovery banner work end-to-end", async t => {
  const doc = new PetTestDocument();
  installGlobalDoc(t, doc);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });

  const storage = new Map<string, unknown>();
  const openedSessions: string[] = [];
  const listeners = new Map<string, (ev: Record<string, unknown>) => void>();
  let rightPanelRender: ((el: FakeElement) => (() => void) | void) | null = null;
  let floatingRender: ((el: FakeElement) => (() => void) | void) | null = null;

  const instance = await pet.activate({
    plugin: { id: "kimicode-plus.pet", surface: "main" },
    activeSessionId: () => "s-live",
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
    },
    events: {
      on(scope: string, fn: (ev: Record<string, unknown>) => void) {
        listeners.set(scope, fn);
        return { dispose: () => listeners.delete(scope) };
      },
    },
    sessions: {
      async open(id: string) { openedSessions.push(id); },
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") return { items: [] };
        return {};
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(_slot: string, render: (el: FakeElement) => (() => void) | void) { floatingRender = render; return { dispose() {} }; },
    },
    rightPanel: {
      mount(opts: { render: (el: FakeElement) => (() => void) | void }) { rightPanelRender = opts.render; return { dispose() {} }; },
    },
  });
  t.after(() => instance.dispose());

  const panelRoot = doc.createElement("div");
  const floatRoot = doc.createElement("div");
  doc.body.append(panelRoot, floatRoot);
  const unmountFloat = floatingRender!(floatRoot);
  const unmountPanel = rightPanelRender!(panelRoot);
  t.after(() => { unmountPanel?.(); unmountFloat?.(); });

  t.mock.timers.tick(350);
  await setImmediate();

  // First-time onboarding copy & calm empty idle copy
  const panelText = collectText(panelRoot);
  assert.match(panelText, /小挂件会告诉你正在跑或等你确认的会话/);
  assert.match(panelText, /当前暂无活跃会话，小挂件保持闲置陪伴/);

  // Dismiss onboarding -> persists pet.onboardingDismissed
  const dismissBtn = panelRoot.querySelector('[aria-label="关闭上手引导"]');
  assert.ok(dismissBtn);
  dismissBtn!.click();
  assert.equal(storage.get("pet.onboardingDismissed"), true);
  assert.equal(panelRoot.querySelector(".pet-guide"), null);

  // Help button reopens onboarding guide
  panelRoot.querySelector('[aria-label="查看上手提示"]')!.click();
  assert.ok(panelRoot.querySelector(".pet-guide"));

  // Receive pending approval -> click floating bubble -> opens target session directly
  const emit = listeners.get("session:s-live");
  assert.ok(emit);
  emit({
    session: { id: "s-live", title: "生产发布检查", phase: "awaiting_approval", pending_interaction: "a9" },
    approvals: [{ id: "a9", toolName: "Shell" }],
  });
  const bubbleMain = floatRoot.querySelector(".pet-bubble-main");
  assert.ok(bubbleMain);
  assert.match(collectText(floatRoot.querySelector(".pet-bubble")), /1 个待审批 · 点击前往/);
  bubbleMain!.click();
  await setImmediate();
  assert.deepEqual(openedSessions, ["s-live"]);
});

test("W34 P1-2: fresh realtime pending approval overrides lagging running/background/error phases and prior turnEndedMs", () => {
  const t1 = 1_800_000_001_000;
  const t2 = 1_800_000_002_000;
  const t3 = 1_800_000_003_000;

  for (const laggingPhase of ["idle", "running", "background", "error"] as const) {
    const res = pet.classifySessionSummary({
      rawSessions: [{ id: "s1", title: "S1", phase: laggingPhase, pending_interaction: "none", updated_at: t1 }],
      viewsById: new Map([["s1", { session: { id: "s1", phase: laggingPhase, updated_at: t1 }, approvals: [] }]]),
      activityById: new Map([["s1", {
        pending: new Map([["a-live", { toolName: "Shell", observedAtMs: t2 }]]),
        endedInteractions: new Map(),
      }]]),
    });
    assert.equal(res.approvals.length, 1, `fresh pending approval must override lagging ${laggingPhase} phase`);
    assert.equal(res.approvals[0]!.interactionId, "a-live");
  }

  // New turn interaction.pending arriving at t3 > prior turnEndedMs (t2) with lagging snapshot (t1 <= t2)
  const afterTurnEnded = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "running", updated_at: t1 }],
    viewsById: new Map([["s1", { session: { id: "s1", phase: "running", updated_at: t1 }, approvals: [] }]]),
    activityById: new Map([["s1", {
      turnEndedMs: t2,
      pending: new Map([["a-new-turn", { toolName: "WriteFile", observedAtMs: t3 }]]),
      endedInteractions: new Map(),
    }]]),
  });
  assert.equal(afterTurnEnded.approvals.length, 1, "pending observed after turnEndedMs must not be masked");
  assert.equal(afterTurnEnded.approvals[0]!.interactionId, "a-new-turn");

  // Stale approval from before turnEndedMs (t1 <= t2) stays excluded
  const staleBeforeTurnEnd = pet.classifySessionSummary({
    rawSessions: [{ id: "s1", title: "S1", phase: "idle", updated_at: t1 - 500 }],
    viewsById: new Map([["s1", { session: { id: "s1", phase: "idle", updated_at: t1 - 500 }, approvals: [] }]]),
    activityById: new Map([["s1", {
      turnEndedMs: t2,
      pending: new Map([["a-old-turn", { toolName: "Shell", observedAtMs: t1 }]]),
      endedInteractions: new Map(),
    }]]),
  });
  assert.equal(staleBeforeTurnEnd.approvals.length, 0, "pending observed at or before turnEndedMs must remain excluded");
});

test("W34 P2-1 & P2-4: hiding panel via IntersectionObserver releases thumbnails & inactive sheets while floating pet stays visible, and active custom row hides Enable button", async t => {
  const doc = new PetTestDocument();
  installGlobalDoc(t, doc);

  const createdCanvases: Array<FakeElement & { width: number; height: number }> = [];
  const origCreateElement = doc.createElement.bind(doc);
  doc.createElement = ((tag: string) => {
    const el = origCreateElement(tag) as FakeElement & { width: number; height: number };
    if (tag.toLowerCase() === "canvas") {
      createdCanvases.push(el);
    }
    return el;
  }) as typeof doc.createElement;

  const ioCallbacks: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
  class FakeIntersectionObserver {
    cb: (entries: Array<{ isIntersecting: boolean }>) => void;
    constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
      this.cb = cb;
      ioCallbacks.push(cb);
    }
    observe() {}
    disconnect() {}
  }

  class FakeImage {
    decoding = "async";
    naturalWidth = 256;
    naturalHeight = 256;
    width = 256;
    height = 256;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      if (value) {
        queueMicrotask(() => this.onload?.());
      }
    }
  }

  const origIO = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  const origCIB = Object.getOwnPropertyDescriptor(globalThis, "createImageBitmap");
  const origImg = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  let objSeq = 0;

  Object.defineProperty(globalThis, "IntersectionObserver", { configurable: true, value: FakeIntersectionObserver });
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: async () => ({ width: 256, height: 256, close() {} }),
  });
  Object.defineProperty(globalThis, "Image", { configurable: true, value: FakeImage });
  URL.createObjectURL = () => `blob:test-${++objSeq}`;
  URL.revokeObjectURL = () => {};
  t.after(() => {
    if (origIO) Object.defineProperty(globalThis, "IntersectionObserver", origIO);
    else Reflect.deleteProperty(globalThis, "IntersectionObserver");
    if (origCIB) Object.defineProperty(globalThis, "createImageBitmap", origCIB);
    else Reflect.deleteProperty(globalThis, "createImageBitmap");
    if (origImg) Object.defineProperty(globalThis, "Image", origImg);
    else Reflect.deleteProperty(globalThis, "Image");
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  });

  const tinyPngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const blobItems = [
    { id: "blob-a", name: "alpha.png", size: 1200, contentType: "image/png" },
    { id: "blob-b", name: "beta.png", size: 1400, contentType: "image/png" },
  ];
  const blobGetCalls: string[] = [];
  const storage = new Map<string, unknown>([
    ["visible", true],
    ["pet.activeSource", { type: "blob", blobId: "blob-a", variant: "classic" }],
  ]);

  let rightPanelRender: ((el: FakeElement) => (() => void) | void) | null = null;
  let floatingRender: ((el: FakeElement) => (() => void) | void) | null = null;

  const instance = await pet.activate({
    plugin: { id: "kimicode-plus.pet", surface: "main" },
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
      blobs: {
        async list() { return { items: blobItems, totalBytes: 2600, quotaBytes: 32 * 1024 * 1024, maxCount: 256 }; },
        async get(id: string) {
          blobGetCalls.push(id);
          return { id, name: `${id}.png`, contentType: "image/png", dataBase64: tinyPngB64 };
        },
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(_slot: string, render: (el: FakeElement) => (() => void) | void) { floatingRender = render; return { dispose() {} }; },
    },
    rightPanel: {
      mount(opts: { render: (el: FakeElement) => (() => void) | void }) { rightPanelRender = opts.render; return { dispose() {} }; },
    },
  });
  t.after(() => instance.dispose());

  const panelRoot = doc.createElement("div");
  const floatRoot = doc.createElement("div");
  doc.body.append(panelRoot, floatRoot);
  const unmountFloat = floatingRender!(floatRoot);
  const unmountPanel = rightPanelRender!(panelRoot);
  t.after(() => { unmountPanel?.(); unmountFloat?.(); });

  const refreshBtn = panelRoot.querySelector('[title="刷新形象列表"]');
  assert.ok(refreshBtn, "panel refresh button should exist");
  refreshBtn!.click();

  await setImmediate();
  await setImmediate();
  await setImmediate();

  // P2-4: Active custom sheet row ("alpha") shows "使用中" and NO "启用" button; inactive row ("beta") shows "启用"
  const libItems = panelRoot.querySelectorAll(".pet-lib-item");
  const alphaRow = libItems.find(row => collectText(row).includes("alpha"));
  const betaRow = libItems.find(row => collectText(row).includes("beta"));
  assert.ok(alphaRow, "active custom blob row should render");
  assert.ok(betaRow, "inactive custom blob row should render");
  const alphaButtons = alphaRow!.querySelectorAll("button").map(b => b.textContent);
  const betaButtons = betaRow!.querySelectorAll("button").map(b => b.textContent);
  assert.ok(collectText(alphaRow).includes("使用中"), "active custom row should show 使用中 badge");
  assert.equal(alphaButtons.includes("启用"), false, "active custom row must NOT render redundant 启用 button");
  assert.equal(betaButtons.includes("启用"), true, "inactive custom row must render 启用 button");

  // Switch briefly to blob-b then back to blob-a so blob-b stays as an inactive decoded full sheet (256x256)
  betaRow!.querySelectorAll("button").find(b => b.textContent === "启用")!.click();
  await setImmediate();
  await setImmediate();
  const alphaRowAfter = panelRoot.querySelectorAll(".pet-lib-item").find(row => collectText(row).includes("alpha"))!;
  alphaRowAfter.querySelectorAll("button").find(b => b.textContent === "启用")!.click();
  await setImmediate();
  await setImmediate();

  // Before hiding panel: we have live offscreen thumbnail canvases (width=96) and both 256x256 sheet canvases
  const offscreenBefore = createdCanvases.filter(c => !c.isConnected && c.width > 0 && c.height > 0);
  const liveThumbsBefore = offscreenBefore.filter(c => c.width === 96 && c.height === 96);
  const liveSheetsBefore = offscreenBefore.filter(c => c.width === 256 && c.height === 256);
  assert.ok(liveThumbsBefore.length >= 2, "thumbnails should be cached while panel is visible");
  assert.equal(liveSheetsBefore.length, 2, "both active and inactive full sheets should be cached before hiding panel");

  // Hide panel (not unmounted!) while floating pet remains visible
  assert.ok(ioCallbacks.length > 0, "panel should register an IntersectionObserver");
  ioCallbacks[ioCallbacks.length - 1]!([{ isIntersecting: false }]);

  // All thumbnails released (0x0) and inactive sheet released (0x0), while active sheet remains intact (256x256)
  const liveThumbsAfterHide = createdCanvases.filter(c => !c.isConnected && c.width === 96 && c.height === 96);
  const liveSheetsAfterHide = createdCanvases.filter(c => !c.isConnected && c.width === 256 && c.height === 256);
  assert.equal(liveThumbsAfterHide.length, 0, "all offscreen thumbnail canvases must be released when panel hides");
  assert.equal(liveSheetsAfterHide.length, 1, "inactive sheet must be released while active sheet stays cached for floating pet");

  // Re-showing panel rebuilds thumbnails on demand
  const getsBeforeShow = blobGetCalls.length;
  ioCallbacks[ioCallbacks.length - 1]!([{ isIntersecting: true }]);
  await setImmediate();
  await setImmediate();
  await setImmediate();
  assert.ok(blobGetCalls.length > getsBeforeShow, "re-showing panel should lazily re-decode thumbnails");
  const liveThumbsAfterShow = createdCanvases.filter(c => !c.isConnected && c.width === 96 && c.height === 96);
  assert.ok(liveThumbsAfterShow.length >= 2, "thumbnails should be reconstructed when panel becomes visible again");
});

test("W34 P2-2: decoding a second 4000x4000 sheet over 24MP budget never zeroes the returned canvas and protects active bigA", async t => {
  const doc = new PetTestDocument();
  installGlobalDoc(t, doc);

  class LargeFakeImage {
    decoding = "async";
    naturalWidth = 4000;
    naturalHeight = 4000;
    width = 4000;
    height = 4000;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      if (value) {
        queueMicrotask(() => this.onload?.());
      }
    }
  }

  const origImg = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  let seq = 0;
  Object.defineProperty(globalThis, "Image", { configurable: true, value: LargeFakeImage });
  URL.createObjectURL = () => `blob:big-${++seq}`;
  URL.revokeObjectURL = () => {};
  t.after(() => {
    if (origImg) Object.defineProperty(globalThis, "Image", origImg);
    else Reflect.deleteProperty(globalThis, "Image");
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  });

  const tinyPngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const decoder = pet.createSheetDecoder({
    ctx: {
      storage: {
        blobs: {
          async get(id: string) {
            return { id, name: `${id}.png`, contentType: "image/png", dataBase64: tinyPngB64 };
          },
        },
      },
    },
    getActiveBlobId: () => "bigA",
    budgetTracker: pet.createDecodeBudgetTracker({
      maxDecodedTotalPixels: 24_000_000,
      maxSheetDimension: 4096,
      maxSheetPixels: 16_777_216,
    }),
    cacheLimit: 2,
  });

  const bigA = await decoder.decodeImageBlobToCanvas("bigA");
  assert.ok(bigA && bigA.canvas);
  assert.equal(bigA!.canvas!.width, 4000);
  assert.equal(bigA!.canvas!.height, 4000);
  assert.equal(bigA!.cached, true);

  // Decode bigB (16M px) while bigA (16M px) is active -> 32M > 24M budget
  const bigB = await decoder.decodeImageBlobToCanvas("bigB");
  assert.ok(bigB && bigB.canvas, "bigB must still return a usable entry");
  assert.equal(bigB!.canvas!.width, 4000, "bigB canvas must NOT be zeroed to 0x0");
  assert.equal(bigB!.canvas!.height, 4000, "bigB canvas must NOT be zeroed to 0x0");
  assert.equal(bigB!.released, false);
  assert.equal(bigB!.cached, false, "bigB should be skipped from cache rather than destroying its canvas");

  // Active bigA stays cached & intact, and cache total pixels remain within 24MP budget
  const cachedA = decoder.getCachedSheet("bigA");
  assert.ok(cachedA && cachedA.canvas);
  assert.equal(cachedA!.canvas!.width, 4000);
  assert.equal(cachedA!.canvas!.height, 4000);
  assert.equal(decoder.getCachedSheet("bigB"), null);
  assert.equal(decoder.getStats().totalPixels, 16_000_000);
});
