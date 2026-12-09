export interface SharedDOMObserverOptions {
  target: Element | Document | DocumentFragment;
  childList?: boolean;
  subtree?: boolean;
  attributes?: boolean;
  attributeFilter?: readonly string[];
}

export interface SharedDOMObserver {
  version: 1;
  observe(options: SharedDOMObserverOptions, callback: (records: MutationRecord[]) => void): () => void;
}

interface Subscription {
  callback: (records: MutationRecord[]) => void;
}

interface ObserverBucket {
  observer: MutationObserver;
  options: MutationObserverInit;
  subscriptions: Set<Subscription>;
}

export interface SharedDOMObserverController extends SharedDOMObserver {
  subscriptionCount(): number;
}

const REGISTRY_KEY = Symbol.for('ekdp.dom-observer.v1');
const CONTEXT_KEY = Symbol.for('ekdp.dom-observer.context');

function isObservedNode(value: unknown): value is Element | Document | DocumentFragment {
  if (!value || typeof value !== 'object') return false;
  const node = value as { nodeType?: number; observe?: unknown; dataset?: unknown; style?: unknown; nodeName?: unknown };
  return node.nodeType === 1 || node.nodeType === 9 || node.nodeType === 11
    || typeof node.observe === 'function'
    || (node.nodeType === undefined && Boolean(node.dataset || node.style || node.nodeName));
}

function hasManagedAncestor(node: Node | null): boolean {
  for (let current = node; current; current = current.parentNode) {
    const element = current as Element;
    if (element.nodeType === 1 && element.hasAttribute?.('data-ekdp-managed')) return true;
  }
  return false;
}

function filterManagedRecord(record: MutationRecord): MutationRecord | null {
  // A managed subtree is owner territory as a whole: "managed" means the node
  // itself or one of its ancestors carries the mark, so anything inserted,
  // mutated or removed inside such a subtree — including plugin nodes that
  // are not marked themselves — follows the self-write rule and stays silent.
  // Records whose target lives outside every managed subtree are delivered
  // unless they are pure managed additions, so an external actor removing a
  // managed node (e.g. a guarded style) still reaches its owner.
  if (hasManagedAncestor(record.target)) return null;
  const added = [...Array.from(record.addedNodes)];
  if (added.length > 0 && added.every(hasManagedAncestor)) {
    const removed = [...Array.from(record.removedNodes)];
    if (removed.every(hasManagedAncestor)) return null;
  }
  return record;
}

export function markSelfManaged<T extends Element>(element: T): T {
  if (typeof element.setAttribute === 'function') {
    element.setAttribute('data-ekdp-managed', 'true');
  }
  return element;
}

export function createSharedDOMObserver(
  MutationObserverCtor: typeof MutationObserver = typeof MutationObserver === 'function' ? MutationObserver : undefined as never,
): SharedDOMObserverController {
  const buckets = new Map<Node, Map<string, ObserverBucket>>();
  let subscriptions = 0;

  function deliver(bucket: ObserverBucket, records: MutationRecord[]): void {
    for (const subscription of [...bucket.subscriptions]) {
      if (!bucket.subscriptions.has(subscription)) continue;
      const filtered = records
        .map(filterManagedRecord)
        .filter((record): record is MutationRecord => record !== null);
      if (filtered.length === 0) continue;
      try {
        subscription.callback(filtered);
      } catch (error) {
        if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
        else console.error('[KimiCode+] DOM observer callback failed', error);
      }
    }
  }

  function releaseBucket(target: Node, bucket: ObserverBucket): void {
    bucket.observer.disconnect();
    bucket.subscriptions.clear();
    const byOptions = buckets.get(target);
    if (!byOptions) return;
    for (const [key, candidate] of byOptions) {
      if (candidate === bucket) byOptions.delete(key);
    }
    if (byOptions.size === 0) buckets.delete(target);
  }

  return {
    version: 1,
    observe(options, callback) {
      if (!isObservedNode(options?.target)) throw new TypeError('DOM observer target 无效');
      if (typeof callback !== 'function') throw new TypeError('DOM observer callback 无效');
      if (typeof MutationObserverCtor !== 'function') return () => {};
      const observerOptions: MutationObserverInit = {
        childList: options.childList === true,
        subtree: options.subtree === true,
        attributes: options.attributes === true,
        ...(options.attributeFilter?.length ? { attributeFilter: [...options.attributeFilter] } : {}),
      };
      if (!observerOptions.childList && !observerOptions.attributes) throw new TypeError('DOM observer 必须指定 childList 或 attributes');
      const key = JSON.stringify(observerOptions);
      let byOptions = buckets.get(options.target);
      if (!byOptions) {
        byOptions = new Map();
        buckets.set(options.target, byOptions);
      }
      let bucket = byOptions.get(key);
      if (!bucket) {
        let currentBucket: ObserverBucket;
        const observer = new MutationObserverCtor(records => deliver(currentBucket, records));
        currentBucket = { observer, options: observerOptions, subscriptions: new Set() };
        observer.observe(options.target, observerOptions);
        bucket = currentBucket;
        byOptions.set(key, bucket);
      }
      const subscription = { callback };
      bucket.subscriptions.add(subscription);
      subscriptions += 1;
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        bucket.subscriptions.delete(subscription);
        subscriptions -= 1;
        if (bucket.subscriptions.size === 0) releaseBucket(options.target, bucket);
      };
    },
    subscriptionCount() {
      return subscriptions;
    },
  };
}

export function installSharedDOMObserver(MutationObserverCtor?: typeof MutationObserver): SharedDOMObserverController {
  const target = globalThis as typeof globalThis & { [REGISTRY_KEY]?: SharedDOMObserver; MutationObserver?: typeof MutationObserver; window?: unknown };
  const context = target.window ?? target;
  const existing = target[REGISTRY_KEY] as (SharedDOMObserver & { [CONTEXT_KEY]?: unknown }) | undefined;
  if (existing?.version === 1 && typeof existing.observe === 'function' && existing[CONTEXT_KEY] === context) return existing as SharedDOMObserverController;
  const Controller = MutationObserverCtor ?? target.MutationObserver ?? (typeof MutationObserver === 'function' ? MutationObserver : undefined as never);
  const controller = createSharedDOMObserver(Controller);
  Object.defineProperty(controller, CONTEXT_KEY, { value: context });
  Object.defineProperty(target, REGISTRY_KEY, { value: controller, configurable: true, enumerable: false, writable: false });
  return controller;
}
