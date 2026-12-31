import type { PluginUpdateRequest } from '../api.js';
import { markSelfManaged } from './dom-observer.js';
import { createExtensionsPage, EXTENSION_STYLES } from './extensions.js';
import { BROWSER_EXT_NOTICE_ID, markFeaturesSeen, readSeenFeatures, subscribeSeenFeatures } from '../lib/featureNotices.js';
import type { NativeTurnOrigin, SessionView } from '../native.js';
import type {
  DOMContractEvaluation,
  DOMContractProbe,
  EntryPlan,
  EntrySurfaceGates,
  HostBridgeClient,
  HostBundleModule,
  NativeHostHandle,
  NativePublishedUI,
  OfficialPanelContract,
  OfficialSectionEntry,
  PluginFaultIdentity,
  PluginPanelRecord,
  PluginUpdateBannerItem,
  RendererInstallOptions,
  RendererState,
  SettingsSlotSection,
  SettingsSlotTarget,
  SlotElement,
  SurfaceHandle,
  UpdatePaintedState,
  UpdateStatusPayload,
} from './types.js';

export const FAULT_IDENTITY_SYMBOL = Symbol.for('ekdp.faultIdentity');

const SETTINGS_ICON = 'm12 3 2.5 5 5.5 1-4 4 .8 5.5L12 16l-4.8 2.5L8 13 4 9l5.5-1L12 3Z';
const CACHE_ICON = 'M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-6';
const PLUGINS_ICON = 'M9 3v5m6-5v5M5 8h14m-2 0v4a5 5 0 0 1-10 0V8m5 9v4';
const ENTRY_ICONS = {
  split: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z M12 4v16',
};

const UPDATE_DISMISS_KEY = 'ekd:update-dismissed';
const UPDATE_VISIBLE_STATES = new Set(['available', 'downloading', 'verifying', 'restarting', 'rolled_back']);
const UPDATE_ICON = '<svg class="upd-pill-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"></path><path d="m7 10 5 5 5-5"></path><path d="M5 20h14"></path></svg>';
interface FeatureNotice {
  id: string;
  minVersion: string;
  beforeVersion?: string;
  title: string;
  description: string;
  action: string;
  tab?: 'providers' | 'agent' | 'plugins-ekd';
  pluginId?: string;
}

const FEATURE_NOTICES: readonly FeatureNotice[] = [
  {
    id: 'v0.2.39-context-images', minVersion: '0.2.39', title: '图片侧边预览已预装',
    description: '新装或升级时，首次安装的图片侧边预览会默认启用，可读取会话中的工具图片。你可以在「增强插件」中停用或卸载。已停用或卸载的选择会保留。',
    action: '管理图片预览', tab: 'plugins-ekd', pluginId: 'kimicode-plus.context-images',
  },
  {
    id: 'v0.2.38-cache-fork', minVersion: '0.2.38', title: '缓存保活',
    description: '官方 K3.2 Flash 在临时副本中发送保活请求，原会话里不会多出消息。保活会消耗额度。「效果与记录」显示副本读取的缓存比例，原会话能命中多少要看下次提问。',
    action: '查看缓存保活插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.cache-guard',
  },
  {
    id: 'v0.2.38-relay-effort', minVersion: '0.2.38', title: '任务接力',
    description: '更新任务接力后，在执行预览中为每个阶段单独设置思考程度。规划、审查可以多想一步，简单任务可以选低档。留空跟随模型默认。',
    action: '查看任务接力插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.relay',
  },
  {
    id: 'v0.2.38-planner-effort', minVersion: '0.2.38', title: '本地规划',
    description: '更新 Planner 后，在本地规划的模型旁选择思考程度，从第一次请求起生效。网页摘要和最终交接仍按各自的设置运行。',
    action: '查看规划插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.planner',
  },
  {
    id: 'v0.2.36-model-config', minVersion: '0.2.36', title: '模型设置',
    description: '编辑模型时，展开「高级设置」就能调整思考模式、推理强度和工具调用。保存前会检查模型配置是否已被其他窗口修改。',
    action: '打开模型供应商', tab: 'providers',
  },
  {
    id: 'v0.2.36-agent-config', minVersion: '0.2.36', title: '子代理池',
    description: '在「智能体与会话」中为子代理排列候选模型，把常用组合保存为预设。下次切换任务时，可以直接套用。',
    action: '打开智能体与会话', tab: 'agent',
  },
  {
    id: 'v0.2.36-cockpit', minVersion: '0.2.36', title: '任务总览',
    description: '打开「任务总览」可以查看离开期间的进展和待确认事项。需要处理某个会话时，可以单独临时接管，处理完再恢复自动执行。',
    action: '查看任务总览插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.cockpit',
  },
  {
    id: 'v0.2.36-tweaks', minVersion: '0.2.36', title: '外观编辑',
    description: '编辑皮肤时可以保留草稿，随时对比修改前后的效果。还可以撤销上一步，或导入已有皮肤。',
    action: '查看外观插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.tweaks',
  },
  {
    id: 'v0.2.37-context-images', minVersion: '0.2.37', beforeVersion: '0.2.39', title: '图片侧边预览',
    description: '启用后，工具行或折叠组右侧会显示图片缩略图，支持悬停预览、大图切换、复制和保存。',
    action: '管理图片预览', tab: 'plugins-ekd', pluginId: 'kimicode-plus.context-images',
  },
  {
    id: BROWSER_EXT_NOTICE_ID, minVersion: '0.2.30', title: '浏览器扩展',
    description: '把 Kimi Code 已配置的全部或部分模型接入 Chrome、Edge 的官方 Kimi 浏览器扩展，无需重复填写密钥。网页划词可以沿用默认模型，也可以指定一个固定模型。',
    action: '去开启接入', tab: 'plugins-ekd', pluginId: 'kimicode-plus.browser-ext',
  },
];
const PENDING_PLUGIN_FOCUS_KEY = 'ekd.pendingPluginFocus';
const FEATURE_NOTICE_ICON = '<svg class="upd-pill-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"></path></svg>';

function compareSemver(a: string | undefined, b: string): number {
  const parse = (raw: string | undefined): [number, number, number] | null => {
    const clean = String(raw || '').trim().replace(/^v/i, '').split(/[-+]/)[0] || '';
    if (!clean) return null;
    const parts = clean.split('.');
    if (parts.length < 2) return null;
    const nums = parts.slice(0, 3).map(part => Number.parseInt(part, 10));
    if (nums.some(n => !Number.isFinite(n) || n < 0)) return null;
    return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return -1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i]! !== pb[i]!) return pa[i]! - pb[i]!;
  }
  return 0;
}

export const NATIVE_RENDERER_STYLES = `${EXTENSION_STYLES}
    /* light-dark() resolves from the element's color-scheme property, not from
       the host's data attribute. A standalone window is about:blank, so nothing
       else declares it there and every light-dark() fallback painted white in
       dark mode. */
    html[data-color-scheme="dark"]{color-scheme:dark}
    html[data-color-scheme="light"]{color-scheme:light}
    [data-ekd-containment=sessions]>:not(.ekd-session-host),[data-ekd-containment=settings]>:not(.ekd-settings-mount){display:none!important}
    .ekd-session-host{
      --ekd-composer-radius:var(--radius-composer,32px);
      --ekd-composer-corner:var(--corner-shape-composer,superellipse(1.5));
      --ekd-composer-bg:var(--color-composer-bg,light-dark(#fff,#1f1f1f));
      --ekd-composer-line:var(--color-composer-line,light-dark(#0002,#fff2));
      --ekd-composer-focus:var(--color-composer-focus-line,light-dark(#0004,#fff4));
      --ekd-composer-control:36px;
      --ekd-hairline:var(--p-hairline,1px);
      --ekd-divider:var(--color-line,light-dark(#0002,#fff2));
      display:flex;flex:1;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;
      padding-top:var(--ekd-header-h,0px);box-sizing:border-box;-webkit-app-region:no-drag
    }
    header.chat-header~.chat-layout .ekd-session-host,header.chat-header~.ekd-session-host{padding-top:0}
    .pt-body[data-ekdp-panel]>:not(.ekdp-panel-host){display:none!important}
    .pt-body[data-ekdp-panel]>.ekdp-panel-host[hidden]{display:none!important}
    .pt-body[data-ekdp-panel]>.ekdp-panel-host:not([hidden]){anchor-name:--ekdp-open-panel}
    .ekdp-panel-host{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden}
    .ekdp-main-split{display:flex;flex:1 1 auto;min-width:0;min-height:0;width:100%;overflow:hidden}
    .ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-native,.ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-splitter{display:none!important}
    .ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-pane{flex:1 1 auto;width:100%;padding-top:44px;box-sizing:border-box;-webkit-app-region:no-drag}
    .ekdp-main-split[data-ekdp-mode="split"]>.ekdp-main-pane{padding-top:44px;box-sizing:border-box;-webkit-app-region:no-drag}
    header.chat-header~.chat-layout .ekdp-main-split>.ekdp-main-pane,header.chat-header~.ekdp-main-split>.ekdp-main-pane{padding-top:0}
    .ekdp-main-native{display:flex;flex:1 1 auto;flex-direction:column;min-width:0;min-height:0}
    .ekdp-main-pane{display:flex;flex:0 0 auto;flex-direction:column;min-width:0;min-height:0;background:var(--color-bg,light-dark(#fff,#121212))}
    .ekdp-main-splitter{flex:0 0 5px;cursor:col-resize;background:var(--color-line,#8884);opacity:.55;touch-action:none}
    .ekdp-main-splitter:hover,.ekdp-main-splitter:focus-visible,.ekdp-main-splitter.dragging{opacity:1;outline:none;background:var(--blue,#5b8def)}
    #ekdp-floating-layer,.ekdp-floating-layer{--ekdp-z-ambient:9010;--ekdp-z-shortcut:9060;--ekdp-z-banner:9150;--ekdp-z-widget:9300;--ekdp-z-popover:9420;--ekdp-z-modal:9550;position:fixed;inset:0;pointer-events:none;z-index:9000}
    .ekdp-slot-floating{pointer-events:auto;z-index:var(--ekdp-z-banner,9150)}
    .ekdp-slot-floating[data-ekdp-layer="ambient"]{pointer-events:none;z-index:var(--ekdp-z-ambient,9010)}
    .ekdp-slot-floating[data-ekdp-layer="shortcut"]{z-index:var(--ekdp-z-shortcut,9060)}
    .ekdp-slot-floating[data-ekdp-layer="banner"]{z-index:var(--ekdp-z-banner,9150)}
    .ekdp-slot-floating[data-ekdp-layer="widget"],.ekdp-slot-floating[data-ekdp-plugin="kimicode-plus.pet"]{z-index:var(--ekdp-z-widget,9300)}
    .ekdp-slot-floating[data-ekdp-layer="popover"]{z-index:var(--ekdp-z-popover,9420)}
    .ekdp-slot-floating[data-ekdp-layer="modal"]{z-index:var(--ekdp-z-modal,9550)}
    html:is([data-ekdp-main-page="1"],[data-ekdp-dialog-open="1"]) :is(.ekdp-slot-floating[data-ekdp-layer="shortcut"],[data-ekdp-chat-only="1"]){opacity:0!important;visibility:hidden!important;pointer-events:none!important}
    .ekdp-slot-composer-toolbar{display:inline-flex;flex-direction:row;align-items:center;gap:4px}
    .ekdp-slot-provider-form{display:block;width:100%;min-width:0;box-sizing:border-box}
    .ekdp-slot-account-menu{display:block;width:100%;min-width:0;box-sizing:border-box}
    .ekdp-slot-account-menu:empty{display:none}
    .ekdp-slot-settings-fallback{display:flex;flex-direction:column;gap:8px;padding:12px 16px;border:1px solid var(--color-line,rgba(128,128,128,.22));border-radius:12px;background:var(--color-surface,transparent)}
    .ekd-settings-mount{display:block;width:100%;min-width:0;min-height:0;flex:1 1 auto;max-height:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--color-text-faint,#888) 38%,transparent) transparent}
    .ekd-settings-mount::-webkit-scrollbar{width:6px;height:6px}
    .ekd-settings-mount::-webkit-scrollbar-track{background:transparent}
    .ekd-settings-mount::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--color-text-faint,#888) 34%,transparent);border-radius:9999px}
    .ekd-settings-mount::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--color-text-faint,#888) 52%,transparent)}
    .ekd-settings-mount::-webkit-scrollbar-corner{background:transparent}
    .ekd-official-section{display:block;width:100%;min-width:0;box-sizing:border-box;padding:var(--space-4,16px) 0}
    .panel>.ekd-official-section:first-child,.plugins-panel>.ekd-official-section[data-ekd-official-section="plugins"]{padding-top:0}
    .plugins-panel[data-ekd-plugins-segmented="true"]:not(.ekd-plugins-active)>[data-ekd-official-section="plugins"]{display:none!important}
    .plugins-panel.ekd-plugins-active>:not(.pp-panel-title):not(.pp-toolbar):not([data-ekd-official-section="plugins"]){display:none!important}
    .plugins-panel.ekd-plugins-active .pp-tools{visibility:hidden;pointer-events:none}
    .ui-seg[data-ekd-plugins-active="true"] .ui-seg__item:not([data-ekd-plugins-tab]){background:transparent!important;box-shadow:none!important;color:var(--color-text-muted,var(--color-text-faint,inherit))!important}
    .ui-seg[data-ekd-plugins-active="true"] .ui-seg__indicator{opacity:0!important;pointer-events:none}
    .ekd-native-entry{position:relative}
    .ekd-session-picker{width:min(520px,calc(100vw - 40px));max-height:min(680px,calc(100vh - 60px));padding:0;border:1px solid var(--color-line,#8884);border-radius:8px;background:var(--color-surface-raised,var(--color-surface,var(--color-bg,light-dark(#fff,#121212))));color:var(--color-text,light-dark(#1a1c20,#eee));font:13px/1.5 var(--font-ui,system-ui);box-shadow:0 16px 50px rgba(0,0,0,.24)}
    .ekd-session-picker::backdrop{background:rgba(0,0,0,.36)}
    .ekd-picker-head{display:flex;gap:16px;padding:18px 18px 12px;border-bottom:1px solid var(--color-line,#8883)}
    .ekd-picker-head strong{font-size:15px}.ekd-picker-head p{margin:4px 0 0;color:var(--color-text-secondary,#aaa);font-size:12px}
    .ekd-picker-close{margin-left:auto;width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:inherit;font-size:20px;cursor:pointer}
    .ekd-picker-close:hover{background:var(--color-hover,#8882)}
    .ekd-picker-search{display:flex;align-items:center;gap:10px;margin:12px 18px;padding:0 10px;border:1px solid var(--color-line,#8884);border-radius:6px;color:var(--color-text-secondary,#aaa);font-size:12px}
    .ekd-picker-search input{flex:1;min-width:0;height:32px;border:0;outline:0;background:transparent;color:inherit;font:inherit}
    .ekd-picker-list{max-height:380px;overflow:auto;padding:0 10px}
    .ekd-picker-list button{display:block;width:100%;padding:10px;border:0;border-radius:6px;background:transparent;color:inherit;text-align:left;cursor:pointer}
    .ekd-picker-list button:hover,.ekd-picker-list button:focus-visible{background:var(--color-hover,#8882)}
    .ekd-picker-list strong,.ekd-picker-list small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ekd-picker-list small{margin-top:2px;color:var(--color-text-secondary,#aaa);font-size:11px}
    .ekd-picker-foot,.ekd-picker-empty{margin:10px 18px 16px;color:var(--color-text-secondary,#aaa);font-size:11px}
    [data-ekd-update-pill].upd-pill{display:inline-flex;align-items:center;gap:4px;flex:none;height:24px;padding:0 9px;border:0;border-radius:9999px;font:500 11.5px/1 var(--font-ui,system-ui);white-space:nowrap;cursor:pointer;background:var(--color-warning,#d9822b);color:var(--color-text-on-accent,#fff);transition:filter 120ms ease;-webkit-app-region:no-drag}
    [data-ekd-update-pill].upd-pill:hover{filter:brightness(1.08)}
    [data-ekd-update-pill].upd-pill:focus-visible{outline:none;box-shadow:var(--p-focus-ring,0 0 0 2px color-mix(in srgb,var(--color-accent,#5b8def) 55%,transparent))}
    [data-ekd-update-pill].upd-pill[data-state="downloading"],[data-ekd-update-pill].upd-pill[data-state="verifying"],[data-ekd-update-pill].upd-pill[data-state="restarting"]{background:var(--color-accent,#5b8def);color:var(--color-text-on-accent,#fff)}
    [data-ekd-update-pill].upd-pill[data-state="rolled_back"]{background:var(--color-danger,#c64b52);color:var(--color-text-on-accent,#fff)}
    [data-ekd-update-pill].upd-pill[data-state="feature"]{background:color-mix(in srgb,var(--color-accent,#2563eb) 14%,transparent);color:var(--color-accent,#2563eb)}
    [data-ekd-update-pill].upd-pill .upd-pill-icon-wrap{display:inline-flex;flex:none;align-items:center;justify-content:center}
    [data-ekd-update-pill].upd-pill .upd-pill-icon{flex:none;color:currentColor}
    [data-ekd-update-pill].upd-pill .upd-pill-text{font-variant-numeric:tabular-nums}
    .custom-titlebar-safe>[data-ekd-update-pill].upd-pill{margin-left:auto;margin-right:8px}
    .side.macos-desktop.history-nav .ch-tail:has(>[data-ekd-update-pill]){max-width:100%}
    .side.macos-desktop .ch-tail [data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}
    .side.macos-desktop .ch-tail [data-ekd-update-pill].upd-pill .upd-pill-text{display:none}
    @container sidebar-header (max-width: 210px){.ch-tail [data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}.ch-tail [data-ekd-update-pill].upd-pill .upd-pill-text{display:none}}
    @container (max-width: 520px){header.chat-header>[data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}header.chat-header>[data-ekd-update-pill].upd-pill .upd-pill-text{display:none}}
    .ekd-upd-pop{position:fixed;z-index:var(--ekdp-z-widget,9300);box-sizing:border-box;max-height:calc(100vh - 24px);overflow-y:auto;padding:16px;border:1px solid var(--color-line,rgba(128,128,128,.24));border-radius:14px;background:var(--color-surface-raised,var(--color-surface,var(--color-bg,light-dark(#fff,#222))));color:var(--color-text,light-dark(#1a1c20,#eee));font:12.5px/1.5 var(--font-ui,system-ui);box-shadow:0 16px 44px light-dark(rgba(15,23,42,.14),rgba(0,0,0,.42))}
    .ekd-upd-head{display:flex;align-items:flex-start;gap:10px}
    .ekd-feature-error{top:48px;left:50%;transform:translateX(-50%);max-width:min(420px,calc(100vw - 32px));width:max-content;padding:10px 12px;align-items:center;z-index:var(--ekdp-z-toast,11000)}
    .ekd-upd-heading{display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}
    .ekd-upd-title{font-size:13.5px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-meta{font-size:11.5px;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93))}
    .ekd-upd-close{flex:none;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font:16px/1 var(--font-ui,system-ui);cursor:pointer}
    .ekd-upd-close:hover{background:var(--color-hover,rgba(128,128,128,.16));color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-body{display:flex;flex-direction:column;gap:10px;margin-top:10px}
    .ekd-upd-message{margin:0;font-size:12px;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));word-break:break-word}
    .ekd-upd-message.is-error{color:var(--color-danger,#c64b52)}
    .ekd-upd-bar{height:4px;border-radius:9999px;background:color-mix(in srgb,var(--color-text-faint,#888) 22%,transparent);overflow:hidden}
    .ekd-upd-bar>span{display:block;height:100%;border-radius:9999px;background:var(--color-accent,#5b8def);transition:width 200ms ease}
    .ekd-upd-notes{margin:0;padding-top:10px;border-top:1px solid var(--color-line,rgba(128,128,128,.24))}
    .ekd-upd-notes-title{margin:0 0 6px;font-size:11.5px;font-weight:500;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93))}
    .ekd-upd-notes-body{margin:0;max-height:min(280px,38vh);overflow-y:auto;font:12px/1.6 var(--font-ui,system-ui);color:var(--color-text,light-dark(#1a1c20,#eee));scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--color-text-faint,#888) 38%,transparent) transparent}
    .ekd-upd-notes-body::-webkit-scrollbar{width:6px}
    .ekd-upd-notes-body::-webkit-scrollbar-track{background:transparent}
    .ekd-upd-notes-body::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--color-text-faint,#888) 34%,transparent);border-radius:9999px}
    .ekd-feature-list{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:2px}
    .ekd-feature-item{height:24px;padding:0 8px;border:1px solid var(--color-line,rgba(128,128,128,.28));border-radius:6px;background:transparent;color:var(--color-text,light-dark(#1a1c20,#eee));font:500 11.5px/1 var(--font-ui,system-ui);cursor:pointer}
    .ekd-feature-item:hover{background:var(--color-hover,rgba(128,128,128,.12))}
    .ekd-feature-item:focus-visible,.ekd-upd-close:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--color-accent,#2563eb) 55%,transparent)}
    .ekd-upd-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:4px}
    .ekd-upd-list li{margin:0}
    .ekd-upd-h{margin:8px 0 4px;font-size:12px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-h:first-child{margin-top:0}
    .ekd-upd-p{margin:0 0 6px}
    .ekd-upd-p:last-child{margin-bottom:0}
    .ekd-upd-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--color-line,rgba(128,128,128,.2))}
    .ekd-upd-links{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .ekd-upd-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;max-width:100%;margin-left:auto}
    .ekd-upd-secondary{height:30px;padding:0 10px;border:1px solid var(--color-line,rgba(128,128,128,.28));border-radius:8px;background:transparent;color:var(--color-text,light-dark(#1a1c20,#eee));font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;white-space:nowrap}
    .ekd-upd-secondary:hover{background:var(--color-hover,rgba(128,128,128,.12))}
    .ekd-upd-primary{height:30px;padding:0 12px;border:0;border-radius:8px;background:var(--color-accent,#2563eb);color:var(--color-text-on-accent,#fff);font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;white-space:nowrap}
    .ekd-upd-primary:hover{filter:brightness(1.08)}
    .ekd-upd-primary:disabled{opacity:.6;cursor:default}
    .ekd-upd-link{padding:0;border:0;background:transparent;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font:11.5px/1.4 var(--font-ui,system-ui);cursor:pointer}
    .ekd-upd-link:hover{color:var(--color-text,light-dark(#1a1c20,#eee));text-decoration:underline}
    .ekd-upd-plugin-box{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--color-line,rgba(128,128,128,.24))}
    .ekd-upd-plugin-box:first-child{padding-top:0;border-top:0}
    .ekd-upd-plugin-list{display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto}
    .ekd-upd-plugin-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--color-line,rgba(128,128,128,.2));border-radius:8px;background:var(--color-hover,rgba(128,128,128,.06))}
    .ekd-upd-plugin-permissions{font-size:11px;overflow-wrap:anywhere}
    .ekd-upd-plugin-risk{display:flex;align-items:flex-start;gap:6px;font-size:11.5px}
    .ekd-upd-plugin-copy{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 auto}
    .ekd-upd-plugin-name{font-size:12px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ekd-upd-plugin-ver{font-size:11px;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93));font-variant-numeric:tabular-nums}
    .ekd-upd-plugin-tag{flex:none;font-size:10.5px;font-weight:500;padding:2px 6px;border-radius:999px;background:color-mix(in srgb,var(--color-accent,#2563eb) 14%,transparent);color:var(--color-accent,#2563eb);white-space:nowrap}
    .ekd-upd-plugin-tag.is-blocked{background:color-mix(in srgb,var(--color-warning,#b4761f) 15%,transparent);color:var(--color-warning,#b4761f)}
    [data-ekdp-keepalive-collapsed="true"]{display:none!important}
    .wb-keepalive-probe{margin:6px 0;padding:4px 10px;border:1px solid var(--color-line,light-dark(#0002,#fff2));border-radius:8px;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font-size:12px}
    .wb-keepalive-probe>summary{cursor:pointer;display:flex;align-items:center;gap:6px;user-select:none;list-style:none}
    .wb-keepalive-probe>summary::-webkit-details-marker{display:none}
    @media(prefers-reduced-motion:reduce){.ekd-session-picker{scroll-behavior:auto}}
  `;

export const SETTINGS_SLOT_SECTIONS: ReadonlySet<SettingsSlotSection> = new Set([
  'account',
  'agent-permissions',
  'agent-subagent',
  'lab',
  'plugins',
  'general',
  'cache',
]);

const STREAMING_CHAT_SELECTOR = '.chat-messages, .msg-list, .message-list, .a-msg, .u-turn';
const THINKING_NODE_SELECTOR = '.think, [data-ekdp-thinking]';
const HOST_STRUCTURE_SELECTOR = '.composer, .composer-card, .settings-dialog, .settings-region, [role="dialog"], .user-menu, .side, .side-footer, .pt-shell, .chat-header, .ch-tail, .custom-titlebar-safe, [data-ekd-official-section], .ekd-settings-mount';

function nodeToElement(node: Node | null | undefined): Element | null {
  if (!node) return null;
  if ((node as Element).nodeType === 1 || typeof (node as Element).closest === 'function') {
    return node as Element;
  }
  return (node as { parentElement?: Element | null }).parentElement ?? null;
}

function elementContainsMatch(el: Element | null, selector: string): boolean {
  if (!el) return false;
  if (typeof el.matches === 'function' && el.matches(selector)) return true;
  if (typeof el.querySelector === 'function' && el.querySelector(selector)) return true;
  return false;
}

export function classifyBodyMutations(records: readonly Partial<MutationRecord>[]): 'ignore' | 'thinking' | 'full' {
  if (!Array.isArray(records) || records.length === 0) return 'full';
  if (records.every(record => record?.type === 'attributes')) {
    const meaningful = records.some(record => (record?.attributeName || '') !== 'class' && (record?.attributeName || '') !== 'style');
    if (!meaningful) return 'ignore';
  }
  let sawThinking = false;
  for (const record of records) {
    if (!record) return 'full';
    const targetEl = nodeToElement(record.target as Node | null | undefined);
    if (!targetEl || typeof targetEl.closest !== 'function') return 'full';
    if (!targetEl.closest(STREAMING_CHAT_SELECTOR)) return 'full';
    const changedNodes: Array<Node | null | undefined> = [];
    if (record.addedNodes) {
      for (const node of Array.from(record.addedNodes as ArrayLike<Node>)) changedNodes.push(node);
    }
    if (record.removedNodes) {
      for (const node of Array.from(record.removedNodes as ArrayLike<Node>)) changedNodes.push(node);
    }
    for (const node of changedNodes) {
      const el = nodeToElement(node);
      if (!el) continue;
      if (elementContainsMatch(el, HOST_STRUCTURE_SELECTOR)) return 'full';
      if (elementContainsMatch(el, THINKING_NODE_SELECTOR) || Boolean(el.closest?.(THINKING_NODE_SELECTOR))) {
        sawThinking = true;
      }
    }
    if (Boolean(targetEl.closest(THINKING_NODE_SELECTOR))) {
      sawThinking = true;
    }
  }
  return sawThinking ? 'thinking' : 'ignore';
}

export function createFocusSyncGate(cooldownMs = 15000, now: () => number = () => Date.now()): {
  markSynced(): void;
  shouldSync(): boolean;
} {
  let lastSyncedAt = 0;
  return {
    markSynced() {
      lastSyncedAt = now();
    },
    shouldSync() {
      const current = now();
      if (lastSyncedAt > 0 && current - lastSyncedAt < cooldownMs) return false;
      return true;
    },
  };
}

export function composerStyleProbe(
  composer: Element | null,
  readComputedStyle: (el: Element) => { getPropertyValue(name: string): string } = el => getComputedStyle(el),
): DOMContractProbe {
  const entry = { id: 'dom.composer_style', group: 'dom' as const, label: '同屏输入框原生主题' };
  if (!composer) return { ...entry, status: 'untested', reason: '等待官方聊天输入框' };
  const radius = readComputedStyle(composer).getPropertyValue('--radius-composer').trim();
  return radius
    ? { ...entry, status: 'available', detail: `--radius-composer: ${radius}` }
    : { ...entry, status: 'disabled', reason: '缺少 --radius-composer，已启用同屏输入框内置样式' };
}

export function syncSessionHeader(
  state: Pick<RendererState, 'sessionHostElement' | 'sessionHeader' | 'sessionHeaderObserver'>,
  doc: Pick<Document, 'querySelector'> = document,
  ResizeObserverCtor: (typeof ResizeObserver) | undefined = typeof ResizeObserver === 'function' ? ResizeObserver : undefined,
): void {
  const host = state.sessionHostElement;
  if (!host) return;
  const header = doc.querySelector('header.chat-header');
  if (header === state.sessionHeader) return;
  state.sessionHeaderObserver?.disconnect();
  state.sessionHeaderObserver = null;
  state.sessionHeader = header;
  const measure = () => host.style.setProperty('--ekd-header-h', `${header?.getBoundingClientRect().height || 0}px`);
  measure();
  if (header && typeof ResizeObserverCtor === 'function') {
    state.sessionHeaderObserver = new ResizeObserverCtor(measure);
    state.sessionHeaderObserver.observe(header);
  }
}

export function placeOfficialSection(
  state: Pick<RendererState, 'officialSections'>,
  panel: Element,
  key: string,
  surface: string,
  placement: { kind: 'prepend' | 'append' | 'after'; anchor?: Element | null },
  mountFn: (element: HTMLElement, surfaceName: string, host: NativeHostHandle) => SurfaceHandle,
  makeHostFn: (close: () => void) => NativeHostHandle,
  doc: Pick<Document, 'createElement' | 'querySelectorAll'> = document,
): OfficialSectionEntry {
  let entry = state.officialSections.get(key);
  for (const extra of doc.querySelectorAll(`[data-ekd-official-section="${key}"]`)) {
    if (!entry || extra !== entry.hostEl) extra.remove();
  }
  if (!entry) {
    const hostEl = markSelfManaged(doc.createElement('div'));
    hostEl.className = 'ekd-official-section';
    hostEl.dataset.ekdOfficialSection = key;
    const handle = mountFn(hostEl, surface, makeHostFn(() => {}));
    entry = { key, surface, hostEl, handle };
    state.officialSections.set(key, entry);
  }
  const { hostEl } = entry;
  if (placement.kind === 'prepend') {
    if (hostEl.parentElement !== panel || panel.firstElementChild !== hostEl) {
      panel.insertBefore(hostEl, panel.firstChild);
    }
    return entry;
  }
  if (placement.kind === 'after' && placement.anchor && placement.anchor.parentElement && panel.contains(placement.anchor)) {
    const container = placement.anchor.parentElement;
    if (hostEl.parentElement !== container || placement.anchor.nextElementSibling !== hostEl) {
      placement.anchor.after(hostEl);
    }
    return entry;
  }
  if (hostEl.parentElement !== panel || panel.lastElementChild !== hostEl) {
    panel.append(hostEl);
  }
  return entry;
}

export function acquireSidebarCollapse(
  state: Pick<RendererState, 'sidebarRefs' | 'sidebarCollapsed'>,
  module: Pick<HostBundleModule, 'findSidebarToggleButton'>,
  doc: Document = document,
): () => void {
  if (!state.sidebarRefs) {
    const collapse = module.findSidebarToggleButton(doc, 'collapse');
    state.sidebarCollapsed = collapse ? (collapse.click(), true) : null;
  }
  state.sidebarRefs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.sidebarRefs = Math.max(0, state.sidebarRefs - 1);
    if (state.sidebarRefs > 0) return;
    const shouldExpand = state.sidebarCollapsed === true;
    state.sidebarCollapsed = null;
    if (shouldExpand) module.findSidebarToggleButton(doc, 'expand')?.click();
  };
}

export function hasActiveProviderFormPlugin(
  state: Pick<RendererState, 'safeMode' | 'pluginList' | 'faultBreaker'>,
  surface: RendererInstallOptions['surface'] = 'host',
  pluginId?: string,
): boolean {
  if (state.safeMode) return false;
  const items = Array.isArray(state.pluginList) ? state.pluginList : [];
  return items.some(item => (
    Boolean(item?.enabled)
    && (!item.state || item.state === 'ENABLED')
    && !state.faultBreaker?.isTripped?.(item.id)
    && (surface !== 'plugin' || item.id === pluginId)
    && Array.isArray(item.capabilities)
    && item.capabilities.includes('ui:provider-form')
  ));
}

export function syncProviderEnhanceBridge(
  state: Pick<RendererState, 'removed' | 'safeMode' | 'pluginList' | 'faultBreaker' | 'contracts' | 'providerEnhance'>,
  surface: RendererInstallOptions['surface'] = 'host',
  pluginId?: string,
): boolean {
  const contractDisabled = state.contracts?.byId?.['dom.settings_providers']?.status === 'disabled';
  const shouldEnable = !state.removed
    && surface === 'host'
    && !contractDisabled
    && hasActiveProviderFormPlugin(state, surface, pluginId);
  if (shouldEnable) {
    state.providerEnhance?.setEnabled?.(true);
  } else {
    state.providerEnhance?.setEnabled?.(false);
    state.providerEnhance?.clearDecorations?.();
  }
  return shouldEnable;
}

export function findProviderFormAnchorFallback(doc: Pick<Document, 'querySelectorAll'> = document): Element | null {
  const isHidden = (el: Element): boolean => {
    const html = el as HTMLElement;
    if (html.hidden || el.hasAttribute('hidden') || html.style?.display === 'none') return true;
    const styleAttr = el.getAttribute('style') || '';
    return /(?:^|;)\s*display\s*:\s*none\b/i.test(styleAttr);
  };
  const forms = Array.from(doc.querySelectorAll('.pf')).filter(node => !isHidden(node));
  const editForm = forms.find(node => !node.closest?.('.ap') && Boolean(node.querySelector?.('.pmt, .pf-back, .pf-nav, .pf-head-sticky')))
    ?? forms[0]
    ?? null;
  if (editForm) return editForm;
  return Array.from(doc.querySelectorAll('.ap')).find(node => !isHidden(node)) ?? null;
}

export function resolveHostSettingsSlotTarget(
  state: Pick<RendererState, 'contracts' | 'settingsHost' | 'settingsActiveTab' | 'settingsBody'>,
  module: Pick<HostBundleModule, 'resolveSettingsSlotTarget'>,
  section: SettingsSlotSection,
  evaluation?: DOMContractEvaluation | null,
  doc: Document = document,
): SettingsSlotTarget | null {
  const probeMap: Partial<Record<SettingsSlotSection, string>> = {
    account: 'dom.settings_account',
    'agent-permissions': 'dom.settings_agent',
    'agent-subagent': 'dom.settings_agent',
    lab: 'dom.settings_lab',
    plugins: 'dom.settings_plugins',
  };
  const probeId = probeMap[section];
  const probeDisabled = probeId && (evaluation ?? state.contracts)?.byId[probeId]?.status === 'disabled';
  if (probeDisabled) {
    const fallbackHost = state.settingsHost?.shadowRoot?.querySelector('[data-ekd-settings-slot-fallback]')
      ?? doc.querySelector('[data-ekd-ext-host="settings"]')?.shadowRoot?.querySelector('[data-ekd-settings-slot-fallback]')
      ?? doc.querySelector('[data-ekd-settings-slot-fallback]');
    return fallbackHost ? { container: fallbackHost, anchor: null, fallback: true } : null;
  }
  if (section === 'cache') {
    const cacheTarget = state.settingsHost?.shadowRoot?.querySelector?.('[data-ekd-settings-slot-target="cache"], [data-ekd-settings-root="cache"], [data-ekd-section="cache"]')
      || doc.querySelector('[data-ekd-settings-slot-target="cache"], [data-ekd-settings-root="cache"], [data-ekd-section="cache"]')
      || (state.settingsActiveTab === 'cache' ? (state.settingsHost || state.settingsBody) : null);
    if (cacheTarget) {
      return { container: cacheTarget, anchor: null, fallback: false };
    }
  }
  const target = module.resolveSettingsSlotTarget?.(doc, section);
  return target?.fallback ? null : target ?? null;
}

export function isNativeHud(options: RendererInstallOptions): boolean {
  return options.surface === 'plugin' && options.hud === true;
}

export function shouldWatchActiveSession(
  state: Pick<
    RendererState,
    'removed' | 'safeMode' | 'features' | 'plugins' | 'pluginReleases' | 'pluginActivating' | 'sessionHandle'
  >,
): boolean {
  if (state.removed) return false;
  if (state.safeMode) return false;
  if (state.features?.multiSession === true || Boolean(state.sessionHandle)) return true;
  return Boolean(
    state.plugins
    || (state.pluginReleases && state.pluginReleases.size > 0)
    || (state.pluginActivating && state.pluginActivating.size > 0),
  );
}

export interface TurnOriginLookup {
  turnOrigins: Map<string, NativeTurnOrigin>;
  messageToTurnId: Map<string, string>;
  messageOrigins: Map<string, NativeTurnOrigin>;
}

const KEEPALIVE_TURN_ATTR = 'data-ekdp-keepalive-turn';
const KEEPALIVE_COLLAPSED_ATTR = 'data-ekdp-keepalive-collapsed';
const KEEPALIVE_TOGGLE_ATTR = 'data-ekdp-keepalive-toggle';
const KEEPALIVE_LIST_CONTAINERS = '.chat-messages, .msg-list, .message-list';

function normalizeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function shouldCollapseKeepAliveOrigin(origin?: NativeTurnOrigin | null): boolean {
  return origin?.kind === 'keepalive_probe' && !origin.anomalous;
}

const turnOriginLookupCache = new WeakMap<object, TurnOriginLookup>();

export function buildTurnOriginLookup(
  view: Pick<SessionView, 'turns' | 'messages'> | null | undefined,
): TurnOriginLookup {
  if (view && typeof view === 'object') {
    const cached = turnOriginLookupCache.get(view);
    if (cached) return cached;
  }
  const turnOrigins = new Map<string, NativeTurnOrigin>();
  const messageToTurnId = new Map<string, string>();
  const messageOrigins = new Map<string, NativeTurnOrigin>();
  for (const turn of view?.turns ?? []) {
    const turnId = normalizeId(turn?.turn_id);
    if (turnId && turn?.origin) {
      turnOrigins.set(turnId, turn.origin);
    }
  }
  for (const message of view?.messages ?? []) {
    const msgId = normalizeId(message?.id);
    const turnId = normalizeId(message?.turnId);
    if (msgId && turnId) {
      messageToTurnId.set(msgId, turnId);
    }
    if (turnId && message?.origin && !turnOrigins.has(turnId)) {
      turnOrigins.set(turnId, message.origin);
    }
    if (msgId && message?.origin) {
      messageOrigins.set(msgId, message.origin);
    }
  }
  const result = { turnOrigins, messageToTurnId, messageOrigins };
  if (view && typeof view === 'object') {
    turnOriginLookupCache.set(view, result);
  }
  return result;
}

function hasAnyKeepAliveProbeOrigin(lookup: TurnOriginLookup): boolean {
  for (const origin of lookup.turnOrigins.values()) {
    if (origin?.kind === 'keepalive_probe') return true;
  }
  for (const origin of lookup.messageOrigins.values()) {
    if (origin?.kind === 'keepalive_probe') return true;
  }
  return false;
}

function lookupTurnIdByMessageId(
  msgId: string,
  lookup: TurnOriginLookup,
  sessionsStore?: any,
): string | null {
  if (!msgId) return null;
  const fromView = lookup.messageToTurnId.get(msgId);
  if (fromView) return fromView;
  if (lookup.turnOrigins.has(msgId) || lookup.messageOrigins.has(msgId)) return msgId;
  if (sessionsStore) {
    if (typeof sessionsStore.getTurnIdByMessageId === 'function') {
      const resolved = normalizeId(sessionsStore.getTurnIdByMessageId(msgId));
      if (resolved) return resolved;
    }
    const mapOrRecord = sessionsStore.messageTurnIds;
    if (mapOrRecord instanceof Map) {
      const resolved = normalizeId(mapOrRecord.get(msgId));
      if (resolved) return resolved;
    } else if (mapOrRecord && typeof mapOrRecord === 'object') {
      const resolved = normalizeId(mapOrRecord[msgId]);
      if (resolved) return resolved;
    }
  }
  return null;
}

function readVerifiedIdFromProps(
  props: Record<string, any> | null | undefined,
  lookup: TurnOriginLookup,
  sessionsStore?: any,
): string | null {
  if (!props || typeof props !== 'object') return null;
  const directTurn = normalizeId(props['data-turn-id'])
    || normalizeId(props.turnId)
    || normalizeId(props.turn_id)
    || normalizeId(props.turn?.turn_id)
    || normalizeId(props.turn?.turnId)
    || normalizeId(props.turn?.id)
    || normalizeId(props.message?.turnId)
    || normalizeId(props.message?.turn_id)
    || normalizeId(props.item?.turnId)
    || normalizeId(props.item?.turn_id);
  if (directTurn) return directTurn;
  const msgId = normalizeId(props['data-message-id'])
    || normalizeId(props['data-message-key'])
    || normalizeId(props.messageId)
    || normalizeId(props.message_id)
    || normalizeId(props.messageKey)
    || normalizeId(props.message?.id)
    || normalizeId(props.item?.item_id)
    || normalizeId(props.item?.id);
  if (msgId) {
    return lookupTurnIdByMessageId(msgId, lookup, sessionsStore) ?? msgId;
  }
  return null;
}

const piniaElementTurnCache = new WeakMap<object, { turnsRef: unknown; messagesRef: unknown; map: WeakMap<Element, string> }>();

function readPiniaStoreElementTurnId(element: Element, sessionsStore: any): string | null {
  if (!sessionsStore || typeof sessionsStore !== 'object') return null;
  if (typeof sessionsStore.getTurnIdForElement === 'function') {
    const id = normalizeId(sessionsStore.getTurnIdForElement(element));
    if (id) return id;
  }
  if (typeof sessionsStore.resolveElementTurnId === 'function') {
    const id = normalizeId(sessionsStore.resolveElementTurnId(element));
    if (id) return id;
  }
  if (sessionsStore.elementTurnIds && typeof sessionsStore.elementTurnIds.get === 'function') {
    const id = normalizeId(sessionsStore.elementTurnIds.get(element));
    if (id) return id;
  }
  const activeTurns = Array.isArray(sessionsStore.turns)
    ? sessionsStore.turns
    : Array.isArray(sessionsStore.activeSession?.turns)
      ? sessionsStore.activeSession.turns
      : null;
  const activeMessages = Array.isArray(sessionsStore.messages)
    ? sessionsStore.messages
    : Array.isArray(sessionsStore.activeSession?.messages)
      ? sessionsStore.activeSession.messages
      : null;
  let cached = piniaElementTurnCache.get(sessionsStore);
  if (!cached || cached.turnsRef !== activeTurns || cached.messagesRef !== activeMessages) {
    const map = new WeakMap<Element, string>();
    if (activeTurns) {
      for (const turn of activeTurns) {
        if (!turn || typeof turn !== 'object') continue;
        const turnId = normalizeId(turn.turn_id ?? turn.turnId ?? turn.id);
        if (turnId) {
          if (turn.el && typeof turn.el === 'object') map.set(turn.el, turnId);
          if (turn.element && typeof turn.element === 'object') map.set(turn.element, turnId);
        }
        if (Array.isArray(turn.items)) {
          for (const item of turn.items) {
            if (!item || typeof item !== 'object') continue;
            const itemTurnId = normalizeId(item.turn_id ?? item.turnId ?? turnId);
            if (!itemTurnId) continue;
            if (item.el && typeof item.el === 'object') map.set(item.el, itemTurnId);
            if (item.element && typeof item.element === 'object') map.set(item.element, itemTurnId);
          }
        }
      }
    }
    if (activeMessages) {
      for (const message of activeMessages) {
        if (!message || typeof message !== 'object') continue;
        const id = normalizeId(message.turnId ?? message.turn_id ?? message.id);
        if (!id) continue;
        if (message.el && typeof message.el === 'object') map.set(message.el, id);
        if (message.element && typeof message.element === 'object') map.set(message.element, id);
      }
    }
    cached = { turnsRef: activeTurns, messagesRef: activeMessages, map };
    piniaElementTurnCache.set(sessionsStore, cached);
  }
  return cached.map.get(element) ?? null;
}

export function resolveHostMessageTurnId(
  element: Element,
  lookup: TurnOriginLookup,
  sessionsStore?: any,
): string | null {
  const directTurnId = normalizeId(element.getAttribute?.('data-turn-id'));
  if (directTurnId) return directTurnId;

  const domMessageId = normalizeId(element.getAttribute?.('data-message-id'))
    || normalizeId(element.getAttribute?.('data-message-key'));
  if (domMessageId) {
    return lookupTurnIdByMessageId(domMessageId, lookup, sessionsStore) ?? domMessageId;
  }

  const ancestorTurn = typeof element.closest === 'function' ? element.closest('[data-turn-id]') : null;
  if (ancestorTurn && !ancestorTurn.matches?.(KEEPALIVE_LIST_CONTAINERS)) {
    const ancestorTurnId = normalizeId(ancestorTurn.getAttribute?.('data-turn-id'));
    if (ancestorTurnId) return ancestorTurnId;
  }

  const hostAny = element as any;
  const vnode = hostAny.__vnode ?? hostAny._vnode ?? null;
  const fromVnodeProps = readVerifiedIdFromProps(vnode?.props, lookup, sessionsStore);
  if (fromVnodeProps) return fromVnodeProps;

  const component = vnode?.component ?? hostAny.__vueParentComponent ?? null;
  if (component && (!component.subTree?.el || component.subTree.el === element || component.vnode?.el === element)) {
    const fromComponentProps = readVerifiedIdFromProps(component.props, lookup, sessionsStore);
    if (fromComponentProps) return fromComponentProps;
  }

  const vnodeKey = normalizeId(vnode?.key);
  if (vnodeKey && (lookup.turnOrigins.has(vnodeKey) || lookup.messageToTurnId.has(vnodeKey) || lookup.messageOrigins.has(vnodeKey))) {
    return lookup.messageToTurnId.get(vnodeKey) ?? vnodeKey;
  }

  return readPiniaStoreElementTurnId(element, sessionsStore);
}

function resolveTurnOriginForId(
  turnId: string,
  element: Element,
  lookup: TurnOriginLookup,
): NativeTurnOrigin | null {
  const direct = lookup.turnOrigins.get(turnId);
  if (direct) return direct;
  const domMessageId = normalizeId(element.getAttribute?.('data-message-id'))
    || normalizeId(element.getAttribute?.('data-message-key'));
  if (domMessageId) {
    const mappedTurnId = lookup.messageToTurnId.get(domMessageId);
    if (mappedTurnId && lookup.turnOrigins.has(mappedTurnId)) {
      return lookup.turnOrigins.get(mappedTurnId)!;
    }
    if (lookup.messageOrigins.has(domMessageId)) {
      return lookup.messageOrigins.get(domMessageId)!;
    }
  }
  return lookup.messageOrigins.get(turnId) ?? null;
}

function restoreCollapsedElement(element: Element): void {
  element.removeAttribute(KEEPALIVE_COLLAPSED_ATTR);
  element.removeAttribute('aria-hidden');
  (element as HTMLElement).hidden = false;
}

function applyCollapsedElement(element: Element, collapsed: boolean): void {
  if (collapsed) {
    element.setAttribute(KEEPALIVE_COLLAPSED_ATTR, 'true');
    element.setAttribute('aria-hidden', 'true');
    (element as HTMLElement).hidden = true;
  } else {
    restoreCollapsedElement(element);
  }
}

function setDetailsOpenState(details: Element, open: boolean): void {
  const currentOpen = details.hasAttribute('open') || Boolean((details as HTMLDetailsElement).open);
  if (currentOpen === open) return;
  if (open) {
    details.setAttribute('open', '');
    (details as HTMLDetailsElement).open = true;
  } else {
    details.removeAttribute('open');
    (details as HTMLDetailsElement).open = false;
  }
}

const keepAliveToggleNodes = new WeakMap<Element, Element[]>();

export function reconcileKeepAliveProbeDom(params: {
  doc: Pick<Document, 'createElement' | 'querySelectorAll'>;
  view: Pick<SessionView, 'turns' | 'messages'> | null | undefined;
  safeMode: boolean;
  sessionsStore?: any;
  userExpandedTurns?: Map<string, boolean>;
}): void {
  const { doc, view, safeMode, sessionsStore, userExpandedTurns } = params;
  if (!doc || typeof doc.querySelectorAll !== 'function') return;

  if (safeMode || !view) {
    for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
      toggle.remove();
    }
    for (const collapsed of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
      restoreCollapsedElement(collapsed);
    }
    return;
  }

  const lookup = buildTurnOriginLookup(view);
  if (!hasAnyKeepAliveProbeOrigin(lookup)) {
    for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
      toggle.remove();
    }
    for (const collapsed of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
      restoreCollapsedElement(collapsed);
    }
    return;
  }
  const groups = new Map<string, { origin: NativeTurnOrigin; nodes: Element[] }>();
  const activeCollapsedNodes = new Set<Element>();

  for (const block of Array.from(doc.querySelectorAll('.u-turn, .a-msg'))) {
    if (block.closest?.('.ekd-session-host')) continue;
    const turnId = resolveHostMessageTurnId(block, lookup, sessionsStore);
    if (!turnId) continue;
    const origin = resolveTurnOriginForId(turnId, block, lookup);
    if (!origin || !shouldCollapseKeepAliveOrigin(origin)) {
      if (origin?.anomalous) userExpandedTurns?.delete(turnId);
      continue;
    }
    let group = groups.get(turnId);
    if (!group) {
      group = { origin, nodes: [] };
      groups.set(turnId, group);
    }
    group.nodes.push(block);
  }

  const existingToggles = new Map<string, Element>();
  for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
    const turnId = normalizeId(toggle.getAttribute(KEEPALIVE_TURN_ATTR));
    if (!turnId || !groups.has(turnId) || existingToggles.has(turnId)) {
      toggle.remove();
    } else {
      existingToggles.set(turnId, toggle);
    }
  }

  for (const [turnId, group] of groups) {
    const firstNode = group.nodes[0];
    const parent = firstNode?.parentElement;
    if (!firstNode || !parent || typeof doc.createElement !== 'function') continue;

    let details = existingToggles.get(turnId);
    if (!details) {
      details = markSelfManaged(doc.createElement('details'));
      details.className = 'wb-keepalive-probe';
      details.setAttribute(KEEPALIVE_TOGGLE_ATTR, 'true');
      details.setAttribute(KEEPALIVE_TURN_ATTR, turnId);
      const summary = markSelfManaged(doc.createElement('summary'));
      summary.setAttribute('aria-label', '保活探针（点击展开详情）');
      const label = markSelfManaged(doc.createElement('span'));
      label.textContent = '保活探针';
      summary.append(label);
      details.append(summary);

      const syncNodes = (expanded: boolean) => {
        for (const node of keepAliveToggleNodes.get(details!) ?? []) {
          applyCollapsedElement(node, !expanded);
        }
      };

      details.addEventListener('toggle', () => {
        const nextOpen = details!.hasAttribute('open') || Boolean((details as HTMLDetailsElement).open);
        userExpandedTurns?.set(turnId, nextOpen);
        syncNodes(nextOpen);
      });
      summary.addEventListener('click', () => {
        if (typeof HTMLDetailsElement === 'undefined' || !(details instanceof HTMLDetailsElement)) {
          const nextOpen = !(details!.hasAttribute('open') || Boolean((details as HTMLDetailsElement).open));
          setDetailsOpenState(details!, nextOpen);
          userExpandedTurns?.set(turnId, nextOpen);
          syncNodes(nextOpen);
        }
      });
    }

    keepAliveToggleNodes.set(details, group.nodes);
    if (firstNode.previousElementSibling !== details) {
      parent.insertBefore(details, firstNode);
    }

    const expanded = userExpandedTurns?.get(turnId) === true;
    setDetailsOpenState(details, expanded);
    for (const node of group.nodes) {
      activeCollapsedNodes.add(node);
      applyCollapsedElement(node, !expanded);
    }
  }

  for (const node of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
    if (!activeCollapsedNodes.has(node)) {
      restoreCollapsedElement(node);
    }
  }
}

export interface SlotEnginePluginHooks {
  noteFault(id: string, error: unknown, explicitIdentity?: PluginFaultIdentity): void;
  triggerSlotIfAvailable(slot: string): void;
  triggerVisibleSlots(): void;
  syncPluginSettingsSlots(evaluation: DOMContractEvaluation): void;
  syncPluginPanelTab(entry: PluginPanelRecord): void;
  deactivatePluginPanel(pluginId: string, hidePanel?: boolean): void;
  getPublishedPlugins(): Window['__ekdPlugins'] | null;
  getPublishedBrowserNav(): Window['__ekdPluginBrowserNavigated'] | null;
  disposePluginHost(): void;
}

export interface SlotEngineDeps {
  options: RendererInstallOptions;
  bridge: HostBridgeClient;
  module: HostBundleModule;
  moduleURL: string;
  state: RendererState;
  freeze: typeof Object.freeze;
  installCtrl: { seq: number; chain: Promise<unknown> };
  mySeq: number;
  isStale(): boolean;
  pendingUI: { remove(): Promise<void> };
  pluginHooks: SlotEnginePluginHooks;
  domObserver: {
    observe(options: {
      target: Element | Document | DocumentFragment;
      childList?: boolean;
      subtree?: boolean;
      attributes?: boolean;
      attributeFilter?: readonly string[];
    }, callback: (records: MutationRecord[]) => void): () => void;
  };
}

export interface SlotEngine {
  contractDegraded(area: string, error: unknown): void;
  probe<T>(area: string, run: () => T, fallback: T): T;
  piniaStore(name: string): any;
  activeSession(): string;
  makeHost(close: () => void): NativeHostHandle;
  mount(element: HTMLElement, surface: string, host: NativeHostHandle, extra?: Record<string, unknown>): SurfaceHandle;
  unmountHandle(handle: SurfaceHandle | null | undefined): void;
  contain(container: Element, kind: string): () => void;
  listen(name: string, listener: (detail: any) => void): () => void;
  panel(): OfficialPanelContract | undefined;
  panelBody(): HTMLElement | null;
  panelContract(): OfficialPanelContract | undefined;
  acquireSidebarCollapse(): () => void;
  closeSessions(): void;
  mountSessions(extraIds: string[]): Promise<void>;
  pickSession(exclude?: string[]): Promise<string>;
  openOfficial(id: string): { opened: boolean };
  activateSession(id: string): { opened: boolean };
  openSettings(tab?: string): Promise<void>;
  deactivateSettings(): void;
  detachSettings(): void;
  applyFeatures(next: { multiSession?: boolean } | null | undefined, initial: boolean): void;
  refreshFeatures(signal?: AbortSignal): Promise<void>;
  applyUpdateStatus(status: UpdateStatusPayload | null): void;
  applyPluginUpdates(items: PluginUpdateBannerItem[]): void;
  disposeUpdateSurface(): void;
  syncNativeEntries(): void;
  removeEntry(action: string): void;
  ensure(urgent?: boolean): void;
  scheduleThinkingCheck(): void;
  runEnsure(): void;
  publishNativeUI(): NativePublishedUI;
  syncActiveSessionWatch(targetId: string): Promise<void>;
  unwatchActiveSession(): Promise<void>;
  pluginSlots: Record<string, () => SlotElement | null>;
  resolveSettingsSlotTarget(section: SettingsSlotSection, evaluation?: DOMContractEvaluation | null): SettingsSlotTarget | null;
  refreshOfficialAuth(): Promise<void>;
  setListeners(listeners: {
    nativeTabClick?: ((event: Event) => void) | null;
    sidebarResetClick?: ((event: Event) => void) | null;
    settingsTabClick?: ((event: Event) => void) | null;
    settingsScroll?: ((event: Event) => void) | null;
    onConfigSaved?: (() => void) | null;
    onAccountSwitched?: (() => void) | null;
    pluginRefresh?: (() => void) | null;
    refreshPluginUpdates?: (() => Promise<void> | void) | null;
  }): void;
  createRemove(): () => Promise<void>;
}

export function createSlotEngine(deps: SlotEngineDeps): SlotEngine {
  const {
    options,
    bridge,
    module,
    moduleURL,
    state,
    freeze,
    installCtrl,
    mySeq,
    isStale,
    pendingUI,
    pluginHooks,
    domObserver,
  } = deps;
  const { transport, windowsLoopback, nativeStringify } = bridge;
  const nativeHud = isNativeHud(options);

  let publishedUI: NativePublishedUI | null = null;
  let watchChain: Promise<void> = Promise.resolve();
  let lastOverlayPayload = '';
  let lastEnsureAt = 0;
  let lastHadUserMenu = false;
  let ensureThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  let thinkingCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let observedSessionId = '';
  let observedSessionView: SessionView | null = null;
  let sessionViewUnsubscribe: (() => void) | null = null;
  let probeObserverDispose: (() => void) | null = null;
  let probeReconcileHandle: ReturnType<typeof setTimeout> | number | null = null;
  let probeReconcileCancel: ((handle: any) => void) | null = null;
  let hasMountedProbeDom = false;
  const userExpandedTurns = new Map<string, boolean>();

  let nativeTabClick: ((event: Event) => void) | null = null;
  let sidebarResetClick: ((event: Event) => void) | null = null;
  let settingsTabClick: ((event: Event) => void) | null = null;
  let settingsScroll: ((event: Event) => void) | null = null;
  let onConfigSaved: (() => void) | null = null;
  let onAccountSwitched: (() => void) | null = null;
  let pluginRefresh: (() => void) | null = null;
  let refreshPluginUpdates: (() => Promise<void> | void) | null = null;
  const syncSettingsFallback = () => {
    if (state.contracts && !state.removed) pluginHooks.syncPluginSettingsSlots(state.contracts);
  };
  if (options.surface === 'host') window.addEventListener('ekd:settings-slot-fallback-ready', syncSettingsFallback);

  const warnedContracts = new Set<string>();
  function contractDegraded(area: string, error: unknown): void {
    const detail = (error as { message?: string } | null)?.message || String(error);
    const key = area + ': ' + detail;
    if (warnedContracts.has(key)) return;
    warnedContracts.add(key);
    console.warn(`[KimiCode+] ${area}契约探测失败，已停用对应增强入口；官方聊天区与输入不受影响。${detail}`);
  }
  function probe<T>(area: string, run: () => T, fallback: T): T {
    try {
      return run();
    } catch (error) {
      contractDegraded(area, error);
      return fallback;
    }
  }
  function piniaStore(name: string): any {
    return probe('官方 Vue-Pinia 状态仓库', () => (document.querySelector('#app') as any)?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get?.(name) || null, null);
  }
  const activeSession = (): string => {
    if (options.sourceSessionId) return options.sourceSessionId;
    return probe('官方会话状态', () => piniaStore('kimi.sessions')?.activeSessionId || '', '');
  };
  function listen(name: string, listener: (detail: any) => void): () => void {
    const handler = (event: Event) => listener((event as CustomEvent).detail);
    window.addEventListener(name, handler);
    return () => window.removeEventListener(name, handler);
  }
  function makeHost(close: () => void): NativeHostHandle {
    return module.createNativeHost(transport, {
      activeSession,
      onActiveSession: (listener: (detail: any) => void) => listen('ekd:active-session', listener),
      onAddSession: (listener: (detail: any) => void) => listen('ekd:add-session', listener),
      close,
      pickSession: (exclude: string[]) => options.popout ? transport.request('host.pickSession', { exclude }) : pickSession(exclude),
      localFilePath: typeof window.kimiDesktop?.getPathForFile === 'function' ? (file: File) => {
        try { return window.kimiDesktop!.getPathForFile!(file) || ''; }
        catch { return ''; }
      } : undefined,
    }, state.channel);
  }
  function mount(element: HTMLElement, surface: string, host: NativeHostHandle, extra: Record<string, unknown> = {}): SurfaceHandle {
    const handle = module.mountSurface(element, surface, {
      host,
      stylesheetURL: '',
      stylesheetText: options.cssSource,
      ...extra,
    });
    state.handles.add(handle);
    return handle;
  }
  function unmountHandle(handle: SurfaceHandle | null | undefined): void {
    if (!handle) return;
    handle.unmount();
    state.handles.delete(handle);
  }
  function contain(container: Element, kind: string): () => void {
    container.setAttribute('data-ekd-containment', kind);
    return () => container.removeAttribute('data-ekd-containment');
  }
  function panel(): OfficialPanelContract | undefined {
    return probe('官方右侧面板', () => {
      const shell = document.querySelector('.pt-shell');
      let found: OfficialPanelContract | undefined;
      const seen = new Set<unknown>();
      function walk(node: any): void {
        if (!node || seen.has(node) || found) return;
        seen.add(node);
        const component = node.component;
        if (component) {
          const candidate = component.props?.panel;
          if (candidate?.showPanel && candidate?.activateTab && candidate?.previewWidth && candidate?.panelTabs && (component.subTree?.el === shell || component.subTree?.el?.contains?.(shell))) found = candidate;
          walk(component.subTree);
        }
        if (Array.isArray(node.children)) node.children.forEach(walk);
      }
      walk((document.querySelector('#app') as any)?._vnode);
      return found;
    }, undefined);
  }
  function panelBody(): HTMLElement | null {
    return document.querySelector('.pt-body') as HTMLElement | null;
  }
  function panelContract(): OfficialPanelContract | undefined {
    const shell = document.querySelector('.pt-shell');
    const root = (document.querySelector('#app') as any)?._vnode;
    const cached = state.panelContract;
    if (cached?.shell === shell && cached?.root === root && cached?.value) return cached.value;
    const value = shell ? panel() : undefined;
    state.panelContract = { shell, root, value };
    return value;
  }

  function acquireSidebarCollapseBound(): () => void {
    return acquireSidebarCollapse(state, module, document);
  }
  function syncSessionHeaderBound(): void {
    syncSessionHeader(state, document);
  }
  function closeSessions(): void {
    state.sessionHeaderObserver?.disconnect();
    state.sessionHeaderObserver = null;
    state.sessionHeader = null;
    unmountHandle(state.sessionHandle);
    state.sessionHandle = null;
    state.addBeside = undefined;
    state.sessionHostElement?.remove();
    state.sessionHostElement = null;
    state.sessionRelease?.();
    state.sessionRelease = null;
    state.sessionContainer = null;
    state.sessionSidebarRelease?.();
    state.sessionSidebarRelease = null;
  }
  async function mountSessions(extraIds: string[]): Promise<void> {
    if (!state.features.multiSession) throw new Error('请先在 KimiCode+ 设置中开启「会话并排」');
    const chat = document.querySelector('.chat');
    const composer = document.querySelector('.composer');
    const container = composer?.closest('.chat-main') || chat?.closest('.chat-main');
    if (!container || !composer) throw new Error('主聊天区契约未就绪');
    for (const handle of [...state.pluginMainAreas.values()]) handle.dispose();
    closeSessions();
    state.sessionSidebarRelease ??= acquireSidebarCollapseBound();
    state.sessionContainer = container;
    state.sessionRelease = contain(container, 'sessions');
    const element = markSelfManaged(document.createElement('div'));
    element.className = 'ekd-session-host';
    container.append(element);
    state.sessionHostElement = element;
    syncSessionHeaderBound();
    const host = makeHost(closeSessions);
    try {
      state.sessionHandle = mount(element, 'sessions', host, {
        initialExtraIds: extraIds, onNativeRestore: closeSessions,
        bindBeside: (add?: (id: string) => void) => {
          if (state.sessionHostElement === element) state.addBeside = add;
        },
      });
    } catch (error) {
      closeSessions();
      throw error;
    }
  }

  // --- Official settings dialog & sections ---------------------------------
  function clearOfficialPluginsTab(resetActive = true): void {
    if (state.officialPluginsSeg && state.officialPluginsSegClick) {
      state.officialPluginsSeg.removeEventListener('click', state.officialPluginsSegClick, true);
    }
    if (state.officialPluginsSeg) {
      state.officialPluginsSeg.removeAttribute('data-ekd-plugins-active');
    }
    if (state.officialPluginsPanel) {
      state.officialPluginsPanel.classList.remove('ekd-plugins-active');
      state.officialPluginsPanel.removeAttribute('data-ekd-plugins-segmented');
    }
    state.officialPluginsTabBtn?.remove();
    state.officialPluginsPanel = null;
    state.officialPluginsSeg = null;
    state.officialPluginsTabBtn = null;
    state.officialPluginsSegClick = null;
    if (resetActive) state.officialPluginsTabActive = false;
  }
  function applyOfficialPluginsTabState(panelEl: Element | null, seg: Element | null, btn: HTMLElement | null): void {
    const active = state.officialPluginsTabActive === true;
    if (panelEl) {
      const htmlPanel = panelEl as HTMLElement;
      if (htmlPanel.dataset.ekdPluginsSegmented !== 'true') htmlPanel.dataset.ekdPluginsSegmented = 'true';
      if (panelEl.classList.contains('ekd-plugins-active') !== active) {
        panelEl.classList.toggle('ekd-plugins-active', active);
      }
    }
    if (seg) {
      const hasAttr = seg.getAttribute('data-ekd-plugins-active') === 'true';
      if (active && !hasAttr) seg.setAttribute('data-ekd-plugins-active', 'true');
      else if (!active && hasAttr) seg.removeAttribute('data-ekd-plugins-active');
    }
    if (btn) {
      if (btn.classList.contains('is-on') !== active) btn.classList.toggle('is-on', active);
      if (btn.getAttribute('aria-selected') !== String(active)) btn.setAttribute('aria-selected', String(active));
    }
  }
  function unmountOfficialSection(key: string): void {
    const entry = state.officialSections.get(key);
    if (!entry) return;
    state.officialSections.delete(key);
    unmountHandle(entry.handle);
    entry.hostEl.remove();
  }
  function unmountAllOfficialSections(): void {
    clearOfficialPluginsTab(true);
    for (const key of [...state.officialSections.keys()]) unmountOfficialSection(key);
    for (const stale of document.querySelectorAll('[data-ekd-official-section], [data-ekd-plugins-tab]')) stale.remove();
  }
  function placeSection(
    panelEl: Element,
    key: string,
    surface: string,
    placement: { kind: 'prepend' | 'append' | 'after'; anchor?: Element | null },
  ): OfficialSectionEntry {
    return placeOfficialSection(state, panelEl, key, surface, placement, mount, makeHost, document);
  }
  function syncOfficialSettingsSections(evaluation: DOMContractEvaluation): void {
    if (!state.settingsDialog || state.settingsActiveTab || evaluation.byId['dom.settings_dialog']?.status === 'disabled') {
      unmountAllOfficialSections();
      return;
    }
    const desired = new Set<string>();
    if (evaluation.byId['dom.settings_plugins']?.status !== 'disabled') {
      const pluginsPanel = module.findOfficialSettingsPanel(document, 'plugins');
      if (pluginsPanel) {
        const officialDetailOpen = Boolean(pluginsPanel.querySelector('.plugin-details')) || module.hasActiveSettingsSubpage(pluginsPanel);
        const seg = officialDetailOpen
          ? null
          : pluginsPanel.querySelector('.pp-toolbar [role="tablist"], .pp-toolbar .ui-seg');
        const officialBtn = seg
          ? seg.querySelector('button[role="tab"]:not([data-ekd-plugins-tab]), .ui-seg__item:not([data-ekd-plugins-tab])')
          : null;
        if (seg && officialBtn && state.officialPluginsTabPending) {
          state.officialPluginsTabActive = true;
          state.officialPluginsTabPending = false;
        }
        if (officialDetailOpen) {
          state.officialPluginsTabPending = false;
          clearOfficialPluginsTab(true);
          const existingPlugins = state.officialSections.get('plugins');
          if (existingPlugins && existingPlugins.hostEl.isConnected) {
            desired.add('plugins');
            existingPlugins.hostEl.hidden = true;
            existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
          }
        } else if (seg && officialBtn) {
          if (state.officialPluginsSeg !== seg || !state.officialPluginsTabBtn?.isConnected) {
            clearOfficialPluginsTab(false);
            const btn = markSelfManaged(officialBtn.cloneNode(false) as HTMLElement);
            btn.classList.remove('is-on');
            btn.removeAttribute('disabled');
            btn.dataset.ekdPluginsTab = 'true';
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', String(state.officialPluginsTabActive));
            btn.textContent = 'KimiCode+';
            btn.addEventListener('click', event => {
              event.preventDefault();
              event.stopPropagation();
              const wasActive = state.officialPluginsTabActive === true;
              state.officialPluginsTabActive = true;
              applyOfficialPluginsTabState(pluginsPanel, seg, btn);
              const existingPlugins = state.officialSections.get('plugins');
              if (existingPlugins) {
                existingPlugins.hostEl.hidden = false;
                existingPlugins.hostEl.removeAttribute('aria-hidden');
              }
              if (wasActive) {
                try {
                  window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
                } catch {}
              }
              ensure(true);
            });
            seg.append(btn);
            const onSegClick = (event: Event) => {
              const clicked = (event.target as Element | null)?.closest?.('button[role="tab"], .ui-seg__item');
              if (!clicked || clicked.hasAttribute('data-ekd-plugins-tab')) return;
              if (state.officialPluginsTabActive) {
                state.officialPluginsTabActive = false;
                applyOfficialPluginsTabState(pluginsPanel, seg, btn);
                const existingPlugins = state.officialSections.get('plugins');
                if (existingPlugins) {
                  existingPlugins.hostEl.hidden = true;
                  existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
                }
                setTimeout(() => ensure(true), 20);
              }
            };
            seg.addEventListener('click', onSegClick, true);
            state.officialPluginsPanel = pluginsPanel;
            state.officialPluginsSeg = seg;
            state.officialPluginsTabBtn = btn;
            state.officialPluginsSegClick = onSegClick;
          }
          applyOfficialPluginsTabState(pluginsPanel, seg, state.officialPluginsTabBtn);
          if (state.officialPluginsTabActive) {
            desired.add('plugins');
            const entry = placeSection(pluginsPanel, 'plugins', 'settings-plugins', { kind: 'append' });
            entry.hostEl.hidden = false;
            entry.hostEl.removeAttribute('aria-hidden');
          } else {
            const existingPlugins = state.officialSections.get('plugins');
            if (existingPlugins && pluginsPanel.contains(existingPlugins.hostEl) && existingPlugins.hostEl.isConnected) {
              desired.add('plugins');
              existingPlugins.hostEl.hidden = true;
              existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
            }
          }
        } else {
          clearOfficialPluginsTab(true);
          state.officialPluginsTabPending = false;
          desired.add('plugins');
          const entry = placeSection(pluginsPanel, 'plugins', 'settings-plugins', { kind: 'append' });
          entry.hostEl.hidden = false;
          entry.hostEl.removeAttribute('aria-hidden');
        }
      } else {
        clearOfficialPluginsTab(true);
        const existingPlugins = state.officialSections.get('plugins');
        if (existingPlugins && existingPlugins.hostEl.isConnected) {
          desired.add('plugins');
          existingPlugins.hostEl.hidden = true;
          existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
        }
      }
    } else {
      clearOfficialPluginsTab(true);
    }
    for (const key of [...state.officialSections.keys()]) {
      if (!desired.has(key)) unmountOfficialSection(key);
    }
    for (const stale of document.querySelectorAll('[data-ekd-official-section]')) {
      const key = (stale as HTMLElement).dataset.ekdOfficialSection;
      const active = key ? state.officialSections.get(key) : null;
      if (!active || active.hostEl !== stale) stale.remove();
    }
  }

  async function refreshOfficialAuth(): Promise<void> {
    if (state.officialAuthRefresh) return state.officialAuthRefresh;
    state.officialAuthRefresh = doRefreshOfficialAuth().finally(() => {
      state.officialAuthRefresh = null;
    });
    return state.officialAuthRefresh;
  }
  async function doRefreshOfficialAuth(): Promise<void> {
    try {
      const pinia = (document.querySelector('#app') as any)?.__vue_app__?.config.globalProperties.$pinia?._s;
      const authStore = pinia?.get('kimi.auth');
      if (authStore) {
        if (typeof authStore.resetAuth === 'function') {
          authStore.resetAuth();
          await new Promise(resolve => setTimeout(resolve, 45));
        }
        if (typeof authStore.checkAuth === 'function') {
          await authStore.checkAuth();
        }
        if (typeof authStore.probeMembership === 'function') {
          await authStore.probeMembership();
        }
      }
      const configStore = pinia?.get('kimi.config');
      if (typeof configStore?.loadConfig === 'function') {
        await configStore.loadConfig();
      }
    } catch {}
  }

  // --- Settings tab injection & activation ---------------------------------
  function attachSettingsObserver(dialog: Element | null): void {
    state.settingsObserver?.();
    state.settingsObserver = null;
    if (!dialog || state.removed) return;
    state.settingsObserver = domObserver.observe({
      target: dialog,
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'hidden', 'aria-selected', 'class'],
    }, records => {
      const relevant = records.some(record => {
        const target = record.target;
        if (!(target instanceof Element)) return true;
        return !target.closest('[data-ekd-official-section], .ekd-settings-mount, [data-ekd-settings-tab], [data-ekd-plugins-tab]');
      });
      if (relevant) ensure();
    });
  }
  function hasCacheSettingsSlot(): boolean {
    if (!state.pluginSettingsSlots || state.pluginSettingsSlots.size === 0) return false;
    for (const entry of state.pluginSettingsSlots.values()) {
      if (!entry.disposed && entry.section === 'cache') return true;
    }
    return false;
  }
  function deactivateSettings(): void {
    const wasCache = state.settingsActiveTab === 'cache';
    state.settingsActiveTab = null;
    unmountHandle(state.settingsHandle);
    state.settingsHandle = null;
    state.settingsHost?.remove();
    state.settingsHost = null;
    state.settingsRelease?.();
    state.settingsRelease = null;
    for (const button of state.settingsTabs.values()) {
      button.classList.remove('on');
      button.setAttribute('aria-selected', 'false');
    }
    if (wasCache && state.contracts && !state.removed) {
      pluginHooks.syncPluginSettingsSlots(state.contracts);
    }
  }
  function detachSettings(): void {
    state.officialPluginsTabPending = false;
    if (state.settingsDialog) {
      state.settingsDialog.removeEventListener('click', extensions.onExtensionsLink, true);
      clearFeatureError();
      ++settingsNavigation;
      try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    }
    state.settingsObserver?.();
    state.settingsObserver = null;
    unmountAllOfficialSections();
    for (const button of state.settingsTabs.values()) button.remove();
    state.settingsTabs.clear();
    state.settingsDialog = null;
    state.settingsList = null;
    state.settingsBody = null;
  }
  function markSettingsActive(): void {
    for (const tab of state.settingsList?.querySelectorAll('button.tab[role="tab"]') || []) {
      const selected = typeof state.settingsActiveTab === 'string' && tab === state.settingsTabs.get(state.settingsActiveTab);
      if (tab.classList.contains('on') === selected && tab.getAttribute('aria-selected') === String(selected)) continue;
      tab.classList.toggle('on', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
  }
  async function activateSettings(kind = 'kimicode-plus'): Promise<void> {
    if (!state.settingsBody) return;
    const resolvedKind = kind === 'plugins-ekd' && state.settingsTabs.has(kind) ? kind
      : kind === 'cache' && hasCacheSettingsSlot() ? 'cache' : 'kimicode-plus';
    const alreadyActive = state.settingsActiveTab === resolvedKind
      && (resolvedKind === 'cache' ? Boolean(state.settingsHost?.isConnected) : Boolean(state.settingsHandle));
    if (alreadyActive) {
      if (resolvedKind === 'plugins-ekd') window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
      return;
    }
    unmountAllOfficialSections();
    unmountHandle(state.settingsHandle);
    state.settingsHandle = null;
    state.settingsHost?.remove();
    state.settingsHost = null;
    state.settingsRelease?.();
    state.settingsRelease = null;
    state.settingsActiveTab = resolvedKind;
    markSettingsActive();
    state.settingsRelease = contain(state.settingsBody, 'settings');
    const element = markSelfManaged(document.createElement('div'));
    element.className = 'ekd-settings-mount';
    if (resolvedKind === 'cache') {
      element.dataset.ekdSettingsSlotTarget = 'cache';
    }
    state.settingsBody.append(element);
    state.settingsHost = element;
    if (resolvedKind !== 'cache') {
      const host = makeHost(() => deactivateSettings());
      state.settingsHandle = resolvedKind === 'plugins-ekd'
        ? mount(element, 'settings-plugins', host)
        : mount(element, 'settings', host, {
          openPlugins: (id?: string) => openSettings('plugins-ekd', id),
          standalonePlugins: state.settingsTabs.has('plugins-ekd'),
        });
    }
    pluginHooks.triggerSlotIfAvailable('settings');
    pluginHooks.triggerSlotIfAvailable('settings-slot');
    if (state.contracts) pluginHooks.syncPluginSettingsSlots(state.contracts);
  }
  const extensions = createExtensionsPage({
    observer: domObserver,
    ensure: () => ensure(true),
    status: () => [state.updateStatus?.currentVersion && `v${state.updateStatus.currentVersion}`,
      state.safeMode ? '安全模式' : '核心设置与更新'].filter(Boolean).join(' · '),
    mount: (node, view, close) => {
      pluginHooks.triggerSlotIfAvailable('settings');
      pluginHooks.triggerSlotIfAvailable('settings-slot');
      return mount(node, view, makeHost(close), {
        standalonePlugins: true,
        openPlugins: (id?: string) => openSettings('plugins-ekd', id),
      });
    },
    unmount: handle => {
      unmountHandle(handle);
      try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    },
  });
  let settingsNavigation = 0;
  async function openSettings(tab?: string, pluginId?: string): Promise<void> {
    clearFeatureError();
    state.officialPluginsTabPending = false;
    try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    const parts = module.findSettingsDialogParts(document);
    const plugins = tab === 'plugins-ekd' || tab === 'plugins';
    const useExtensions = (!tab || tab === 'kimicode-plus' || plugins)
      && (!parts || parts.standalonePlugins) && extensions.supported(parts?.dialog);
    if (useExtensions && state.settingsDialog) {
      deactivateSettings();
      detachSettings();
    }
    const navigation = ++settingsNavigation;
    const focusPlugin = () => {
      if (!pluginId) return;
      try { window.sessionStorage.setItem(PENDING_PLUGIN_FOCUS_KEY, pluginId); } catch {}
      window.dispatchEvent(new CustomEvent('ekd:focus-plugin', { detail: { id: pluginId } }));
    };
    if (useExtensions) {
      const link = parts && extensions.settingsLink(parts.dialog);
      const current = () => navigation === settingsNavigation && !state.removed;
      try {
        if (await extensions.open(plugins ? 'settings-plugins' : 'settings', current, link) && current()) focusPlugin();
      } catch (error) {
        if (current()) syncSettingsTab();
        throw error;
      }
      return;
    }
    if (!parts) {
      const button = document.querySelector('button.side-footer-settings') as HTMLElement | null;
      if (!button) throw new Error('官方设置入口未就绪');
      button.click();
    }
    const officialTabs = new Set(['general', 'account', 'agent', 'providers', 'plugins', 'lab', 'archived']);
    const targetOfficialTab = tab === 'plugins-ekd' ? 'plugins' : tab;
    const wantOfficial = typeof targetOfficialTab === 'string' && officialTabs.has(targetOfficialTab);
    const findOfficialTab = (key: string) => module.findOfficialSettingsTab(document, key) as HTMLElement | null;
    const standalone = () => targetOfficialTab === 'plugins' && state.settingsTabs.has('plugins-ekd');
    const ready = () => state.settingsBody?.isConnected && state.settingsList?.isConnected
      && (!wantOfficial || standalone() || findOfficialTab(targetOfficialTab));
    const deadline = Date.now() + 10000;
    while (!ready()) {
      if (navigation !== settingsNavigation || state.removed) return;
      syncSettingsTab();
      if (ready()) break;
      if (Date.now() >= deadline) throw new Error('官方设置对话框契约未就绪');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (navigation !== settingsNavigation || state.removed) return;
    if (standalone()) {
      await activateSettings('plugins-ekd');
      if (navigation === settingsNavigation && state.settingsActiveTab === 'plugins-ekd') focusPlugin();
      return;
    }
    if (wantOfficial) {
      if (state.settingsActiveTab) deactivateSettings();
      const targetTab = findOfficialTab(targetOfficialTab);
      if (!targetTab) throw new Error(`官方「${targetOfficialTab}」标签未找到`);
      targetTab.click();
      targetTab.classList.add('on');
      targetTab.setAttribute('aria-selected', 'true');
      pluginHooks.triggerSlotIfAvailable('settings');
      pluginHooks.triggerSlotIfAvailable('settings-slot');
      if (targetOfficialTab === 'providers') pluginHooks.triggerSlotIfAvailable('provider-form');
      state.plugins?.syncSlots?.();
      if (tab === 'plugins-ekd') {
        const dialog = state.settingsDialog;
        state.officialPluginsTabPending = true;
        ensure(true);
        try {
          while (navigation === settingsNavigation && dialog?.isConnected && dialog === state.settingsDialog) {
            const panel = module.findOfficialSettingsPanel(document, 'plugins');
            if (panel?.querySelector('.plugin-details') || (panel && module.hasActiveSettingsSubpage(panel))) {
              throw new Error('请先返回官方插件列表，再打开 KimiCode+ 插件。');
            }
            if (state.settingsActiveTab || findOfficialTab('plugins')?.getAttribute('aria-selected') === 'false') return;
            const host = state.officialSections.get('plugins')?.hostEl;
            if (panel && host?.isConnected && panel.contains(host) && !host.hidden && (!state.officialPluginsSeg || state.officialPluginsTabActive)) {
              focusPlugin();
              return;
            }
            if (!state.officialPluginsTabPending && !state.officialPluginsTabActive) return;
            if (Date.now() >= deadline) throw new Error('KimiCode+ 插件列表加载超时');
            await new Promise(resolve => setTimeout(resolve, 40));
          }
        } finally {
          if (navigation === settingsNavigation) state.officialPluginsTabPending = false;
        }
      }
      setTimeout(() => ensure(), 40);
      return;
    }
    await activateSettings(tab === 'cache' && hasCacheSettingsSlot() ? 'cache' : 'kimicode-plus');
  }
  function paintIcon(button: Element, path: string): void {
    const existing = button.querySelector('svg');
    if (!existing) return;
    existing.setAttribute('viewBox', '0 0 24 24');
    existing.setAttribute('fill', 'none');
    existing.setAttribute('stroke', 'currentColor');
    existing.setAttribute('stroke-width', '1.6');
    existing.setAttribute('stroke-linecap', 'round');
    existing.setAttribute('stroke-linejoin', 'round');
    existing.innerHTML = '<path d="' + path + '"></path>';
  }
  function replaceIcon(button: Element): void {
    paintIcon(button, SETTINGS_ICON);
  }
  function replaceCacheIcon(button: Element): void {
    paintIcon(button, CACHE_ICON);
  }
  function syncSettingsTab(): void {
    const parts = module.findSettingsDialogParts(document);
    if (!parts) {
      if (state.settingsDialog) {
        deactivateSettings();
        detachSettings();
      }
      return;
    }
    const { dialog, tabList: list, body } = parts;
    if (!list || !body || parts.officialTabs.length === 0) {
      if (state.settingsDialog) {
        deactivateSettings();
        detachSettings();
      }
      return;
    }
    if (state.settingsDialog !== dialog) {
      deactivateSettings();
      detachSettings();
      state.settingsDialog = dialog;
      dialog.addEventListener('click', extensions.onExtensionsLink, true);
      attachSettingsObserver(dialog);
    }
    if (state.settingsList !== list) {
      for (const button of state.settingsTabs.values()) button.remove();
      state.settingsTabs.clear();
      state.settingsList = list;
    }
    if (state.settingsBody !== body) {
      state.settingsRelease?.();
      state.settingsBody = body;
      if (state.settingsActiveTab && state.settingsHost) {
        state.settingsRelease = contain(body, 'settings');
        body.append(state.settingsHost);
      }
    }
    const wantCacheTab = hasCacheSettingsSlot();
    const integrated = parts.standalonePlugins && extensions.supported(dialog);
    const expectedKinds = wantCacheTab ? ['cache'] : [];
    if (!integrated) expectedKinds.push('kimicode-plus');
    if (parts.standalonePlugins && !integrated) expectedKinds.push('plugins-ekd');
    if (state.settingsActiveTab && !expectedKinds.includes(state.settingsActiveTab)) {
      deactivateSettings();
    }
    if (state.settingsActiveTab) {
      body.setAttribute('data-ekd-containment', 'settings');
      if (state.settingsHost && state.settingsHost.parentElement !== body) body.append(state.settingsHost);
    }
    const injected = [...state.settingsTabs.values()];
    if (
      state.settingsTabs.size === expectedKinds.length
      && expectedKinds.every(kind => state.settingsTabs.get(kind)?.isConnected)
    ) {
      if (state.settingsActiveTab) markSettingsActive();
      return;
    }
    const nativeTab = parts.officialTabs[0];
    if (!nativeTab) return;
    for (const button of injected) button.remove();
    for (const stale of list.querySelectorAll('[data-ekd-settings-tab]')) stale.remove();
    state.settingsTabs.clear();
    const archived = module.findOfficialSettingsTab(document, 'archived');
    const makeTab = (kind: string, label: string, paintFn: (button: Element) => void) => {
      const button = markSelfManaged(nativeTab.cloneNode(true) as HTMLElement);
      button.classList.remove('on');
      button.setAttribute('aria-selected', 'false');
      button.dataset.ekdSettingsTab = '';
      button.setAttribute('data-ekd-settings-tab', kind);
      const span = button.querySelector('span');
      if (span) span.textContent = label;
      else button.textContent = label;
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void activateSettings(kind);
      });
      paintFn(button);
      state.settingsTabs.set(kind, button);
      list.insertBefore(button, archived || null);
      return button;
    };
    if (wantCacheTab) makeTab('cache', '缓存与用量', replaceCacheIcon);
    if (!integrated) makeTab('kimicode-plus', 'KimiCode+', replaceIcon);
    if (expectedKinds.includes('plugins-ekd')) makeTab('plugins-ekd', '增强插件', button => paintIcon(button, PLUGINS_ICON));
    if (state.settingsActiveTab) markSettingsActive();
  }

  // --- Update pill & popover -----------------------------------------------
  const PLUGIN_UPDATE_DISMISS_KEY = 'ekd.pluginUpdateDismissed';
  const seenFeatures = readSeenFeatures(window);
  let reading: FeatureNotice | null = null;
  const unsubscribeSeen = subscribeSeenFeatures(ids => {
    const count = seenFeatures.size;
    for (const id of ids) seenFeatures.add(id);
    if (seenFeatures.size !== count) syncUpdatePill();
  });

  let listingFeatures = false;
  let showEarlier = false;
  function noticeRelease(): string {
    const version = state.updateStatus?.currentVersion;
    if (compareSemver(version, '0.2.38') < 0) return '';
    let latest = '';
    for (const { minVersion } of FEATURE_NOTICES) {
      if (compareSemver(version, minVersion) >= 0 && (!latest || compareSemver(minVersion, latest) > 0)) latest = minVersion;
    }
    return latest;
  }
  function unreadFeatures(earlier = false): FeatureNotice[] {
    const version = state.updateStatus?.currentVersion;
    if (!version) return [];
    const release = noticeRelease();
    return FEATURE_NOTICES.filter(item => !seenFeatures.has(item.id) && compareSemver(version, item.minVersion) >= 0 &&
      (!item.beforeVersion || compareSemver(version, item.beforeVersion) < 0) &&
      (release ? (item.minVersion !== release) === earlier : !earlier));
  }
  function readFeature(item: FeatureNotice): void {
    listingFeatures = false;
    reading = item;
    seenFeatures.add(item.id);
    paintUpdatePopover();
    if (noticeRelease()) syncUpdatePill();
    positionUpdatePopover();
    markFeaturesSeen(window, [item.id]);
  }
  let featureError: HTMLElement | null = null;
  let featureErrorTimer: ReturnType<typeof setTimeout> | null = null;
  function clearFeatureError(): void {
    if (featureErrorTimer !== null) clearTimeout(featureErrorTimer);
    featureErrorTimer = null;
    featureError?.remove();
    featureError = null;
  }
  function openFeatureSettings(item: FeatureNotice): void {
    dismissUpdatePopover();
    if (!item.tab) return;
    const opening = openSettings(item.tab, item.pluginId);
    const navigation = settingsNavigation;
    void opening.catch(error => {
      if (state.removed || navigation !== settingsNavigation) return;
      const notice = markSelfManaged(document.createElement('div'));
      notice.className = 'ekd-upd-pop ekd-upd-head ekd-feature-error';
      notice.setAttribute('data-ekd-feature-error', 'true');
      notice.setAttribute('role', 'alert');
      const message = markSelfManaged(document.createElement('span'));
      message.textContent = error?.message || '设置打开失败，请重试。';
      notice.append(message);
      appendUpdateAction(notice, '×', 'ekd-upd-close', clearFeatureError).setAttribute('aria-label', '关闭跳转提示');
      featureError = notice;
      document.body.append(notice);
      featureErrorTimer = setTimeout(clearFeatureError, 6000);
    });
  }

  function dismissedVersions(): Set<string> {
    try {
      const raw = window.localStorage.getItem(UPDATE_DISMISS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item)) : []);
    } catch {
      return new Set();
    }
  }
  function readUpdateDismissed(): string {
    let latest = '';
    try {
      latest = window.sessionStorage.getItem(UPDATE_DISMISS_KEY) || '';
    } catch {}
    return latest;
  }
  function writeUpdateDismissed(version: string): void {
    try {
      const versions = dismissedVersions();
      if (version) versions.add(version);
      else versions.clear();
      window.localStorage.setItem(UPDATE_DISMISS_KEY, JSON.stringify([...versions]));
      if (version) window.sessionStorage.setItem(UPDATE_DISMISS_KEY, version);
      else window.sessionStorage.removeItem(UPDATE_DISMISS_KEY);
    } catch {}
  }
  function updateDismissed(status: UpdateStatusPayload | null): boolean {
    const version = status?.latestVersion;
    if (!version) return false;
    if (readUpdateDismissed() === version) return true;
    return dismissedVersions().has(version);
  }
  function pluginUpdatesSignature(items: PluginUpdateBannerItem[]): string {
    return items
      .map(item => `${item.id}@${item.latestVersion}`)
      .sort()
      .join(',');
  }
  function pluginUpdatesDismissed(items: PluginUpdateBannerItem[]): boolean {
    const sig = pluginUpdatesSignature(items);
    if (!sig) return false;
    try {
      if (window.sessionStorage.getItem(PLUGIN_UPDATE_DISMISS_KEY) === sig) return true;
      return window.localStorage.getItem(PLUGIN_UPDATE_DISMISS_KEY) === sig;
    } catch {
      return false;
    }
  }
  function writePluginUpdatesDismissed(sig: string): void {
    try {
      if (sig) {
        window.localStorage.setItem(PLUGIN_UPDATE_DISMISS_KEY, sig);
        window.sessionStorage.setItem(PLUGIN_UPDATE_DISMISS_KEY, sig);
      } else {
        window.localStorage.removeItem(PLUGIN_UPDATE_DISMISS_KEY);
        window.sessionStorage.removeItem(PLUGIN_UPDATE_DISMISS_KEY);
      }
    } catch {}
  }
  function applicablePluginUpdates(): PluginUpdateBannerItem[] {
    return state.pluginUpdates.filter(item => item.canApply);
  }
  function coreUpdateVisible(status: UpdateStatusPayload | null): boolean {
    if (!status || !UPDATE_VISIBLE_STATES.has(status.state)) return false;
    if (status.state !== 'available') return true;
    return !updateDismissed(status);
  }
  function pluginUpdateVisible(): boolean {
    if (state.pluginUpdateBusy) return true;
    return state.pluginUpdates.length > 0 && !pluginUpdatesDismissed(state.pluginUpdates);
  }
  function updatePercent(status: UpdateStatusPayload | null): number {
    const total = Number(status?.totalBytes) || 0;
    if (!total) return 0;
    const done = Math.max(0, Number(status?.downloadedBytes) || 0);
    return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
  }
  function updatePillLabel(status: UpdateStatusPayload | null, features: FeatureNotice[] = []): string {
    if (coreUpdateVisible(status)) {
      switch (status?.state) {
        case 'available': return '有新版本';
        case 'downloading': return `更新中 ${updatePercent(status)}%`;
        case 'verifying': return '正在更新…';
        case 'restarting': return '正在重启…';
        case 'rolled_back': return '更新已回滚';
        default: return '有新版本';
      }
    }
    if (state.pluginUpdateBusy) return '正在更新插件…';
    if (pluginUpdateVisible()) {
      const applicable = applicablePluginUpdates();
      if (applicable.length > 0) return `${applicable.length} 个插件可更新`;
      return '有插件新版本';
    }
    if (features.length > 1) return `${features.length} 项新功能`;
    if (features[0]) return `新功能：${features[0].title}`;
    return '有新版本';
  }
  function dismissUpdatePopover(): void {
    closeUpdatePopover();
    syncUpdatePill();
  }
  function closeUpdatePopover(): void {
    reading = null;
    listingFeatures = false;
    showEarlier = false;
    if (state.updateOutside) {
      document.removeEventListener('pointerdown', state.updateOutside, true);
      state.updateOutside = null;
    }
    if (state.updateKeydown) {
      document.removeEventListener('keydown', state.updateKeydown, true);
      state.updateKeydown = null;
    }
    window.removeEventListener('resize', positionUpdatePopover);
    state.updatePopover?.remove();
    state.updatePopover = null;
    state.updatePainted = null;
  }
  function positionUpdatePopover(): void {
    const popover = state.updatePopover;
    const pill = state.updatePill;
    if (!popover || !pill) return;
    const rect = pill.getBoundingClientRect();
    const width = Math.min(348, Math.max(272, window.innerWidth - 24));
    popover.style.width = `${width}px`;
    const height = popover.offsetHeight || 300;
    let left = Math.min(rect.right - width, window.innerWidth - width - 12);
    if (left < 12) left = 12;
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(Math.max(12, top))}px`;
  }
  function appendUpdateAction(node: Element, text: string, className: string, onClick: () => void): HTMLButtonElement {
    const button = markSelfManaged(document.createElement('button'));
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    node.append(button);
    return button;
  }
  function appendReleaseNotes(container: Element, raw: string): void {
    const lines = String(raw || '').split(/\r?\n/);
    let list: HTMLUListElement | null = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        list = null;
        continue;
      }
      const bullet = /^[-*•]\s+(.+)$/.exec(line);
      if (bullet) {
        if (!list) {
          list = markSelfManaged(document.createElement('ul'));
          list.className = 'ekd-upd-list';
          container.append(list);
        }
        const li = markSelfManaged(document.createElement('li'));
        li.textContent = bullet[1] ?? '';
        list.append(li);
        continue;
      }
      list = null;
      const heading = /^#{1,4}\s+(.+)$/.exec(line);
      if (heading) {
        const h = markSelfManaged(document.createElement('h5'));
        h.className = 'ekd-upd-h';
        h.textContent = heading[1] ?? '';
        container.append(h);
        continue;
      }
      const p = markSelfManaged(document.createElement('p'));
      p.className = 'ekd-upd-p';
      p.textContent = line;
      container.append(p);
    }
  }
  function openExternal(url: string): void {
    const safe = /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
    if (!safe) return;
    void transport.request('host.openBrowser', { url: safe, mode: 'exec' })
      .catch(() => {
        if (typeof window.open === 'function') window.open(safe, '_blank', 'noopener,noreferrer');
      });
  }
  async function runBatchPluginUpdates(confirmPrivileged: boolean): Promise<void> {
    if (state.pluginUpdateBusy || state.removed) return;
    const targets = state.pluginUpdates.filter(item => item.canBatch);
    if (targets.length === 0 || (!confirmPrivileged && targets.some(item => item.addedPrivileged.length > 0))) return;
    state.pluginUpdateBusy = true;
    state.pluginUpdateError = '';
    const failures: string[] = [];
    let updatedCount = 0;
    for (let i = 0; i < targets.length; i += 1) {
      if (state.removed) return;
      const item = targets[i]!;
      state.pluginUpdateNote = `正在更新「${item.name}」（${i + 1}/${targets.length}）…`;
      syncUpdatePill();
      try {
        const request: PluginUpdateRequest = {
          installedOnly: true,
          expectedVersion: item.latestVersion,
          confirmCapabilities: true,
          confirmPrivileged: confirmPrivileged && item.addedPrivileged.length > 0,
        };
        await bridge.coreFetch('POST', `/plugins/${encodeURIComponent(item.id)}/update`, request);
        updatedCount += 1;
      } catch (cause: any) {
        failures.push(`${item.name}：${cause?.message || '更新失败'}`);
      }
    }
    state.pluginUpdateBusy = false;
    if (failures.length > 0) {
      state.pluginUpdateNote = updatedCount > 0 ? `已更新 ${updatedCount} 个插件，部分失败：` : '';
      state.pluginUpdateError = failures.join('；');
    } else {
      state.pluginUpdateNote = `已完成 ${updatedCount} 个已安装插件更新。`;
      state.pluginUpdateError = '';
    }
    try {
      await refreshPluginUpdates?.();
    } catch {}
    syncUpdatePill();
  }
  function paintUpdatePopover(focusTitle = true): void {
    const popover = state.updatePopover;
    const status = state.updateStatus;
    if (!popover) return;
    const hasCore = coreUpdateVisible(status);
    const showPlugins = pluginUpdateVisible();
    const pluginsToShow = showPlugins ? state.pluginUpdates : [];
    const hasPlugins = showPlugins || Boolean(state.pluginUpdateError);
    const feature = !hasCore && !hasPlugins ? reading : null;
    const inFeatures = Boolean(feature || (listingFeatures && !hasCore && !hasPlugins));
    const remaining = inFeatures ? unreadFeatures() : [];
    const earlier = inFeatures ? unreadFeatures(true) : [];
    const targets = pluginsToShow.filter(item => item.canBatch);
    const pluginSig = JSON.stringify(pluginsToShow);
    const previous = state.updatePainted;
    const shape = [
      hasCore && status ? [status.state, status.error || '', status.note || '', status.cannotApplyReason || '', status.releaseNotes || '', status.releaseUrl || '', status.latestVersion || '', status.canApply ? '1' : '0'].join('|') : 'no-core',
      pluginSig,
      state.pluginUpdateBusy ? 'busy' : 'idle',
      state.pluginUpdateNote,
      state.pluginUpdateError,
      inFeatures ? [feature?.id ?? 'list', showEarlier, ...remaining.map(item => item.id), ...earlier.map(item => item.id)].join(',') : 'no-feature',
    ].join('||');
    if (previous && previous.popover === popover && previous.shape === shape) {
      const percent = updatePercent(status);
      const fill = previous.fill;
      if (fill) fill.style.width = `${percent}%`;
      if (previous.progress) previous.progress.textContent = `正在下载更新… ${percent}%`;
      if (previous.title && hasCore) {
        previous.title.textContent = status?.state === 'available'
          ? `发现新版本 v${status.latestVersion || ''}`
          : `KimiCode+ ${updatePillLabel(status)}`;
      }
      return;
    }
    const painted: UpdatePaintedState = { popover, shape, fill: null, progress: null, title: null };
    state.updatePainted = painted;
    popover.replaceChildren();
    if (!hasCore && !hasPlugins && !inFeatures) return;

    if (inFeatures) {
      popover.setAttribute('aria-label', 'KimiCode+ 新功能');
      const head = markSelfManaged(document.createElement('div'));
      head.className = 'ekd-upd-head';
      const title = markSelfManaged(document.createElement('strong'));
      title.className = 'ekd-upd-title ekd-upd-heading';
      title.tabIndex = -1;
      title.textContent = feature ? `新功能：${feature.id === BROWSER_EXT_NOTICE_ID ? '浏览器扩展桥接' : feature.title}` : '本次新功能';
      head.append(title);
      const close = appendUpdateAction(head, '×', 'ekd-upd-close', dismissUpdatePopover);
      close.setAttribute('aria-label', '关闭新功能提示');

      const body = markSelfManaged(document.createElement('div'));
      body.className = 'ekd-upd-body';
      if (feature) {
        const description = markSelfManaged(document.createElement('p'));
        description.className = 'ekd-upd-message';
        description.textContent = feature.description;
        body.append(description);
      }
      const foot = markSelfManaged(document.createElement('div'));
      foot.className = 'ekd-upd-foot';
      function topics(items: FeatureNotice[], labelText = ''): void {
        const list = markSelfManaged(document.createElement('div'));
        list.className = 'ekd-feature-list';
        if (labelText) {
          const label = markSelfManaged(document.createElement('span'));
          label.className = 'ekd-upd-meta';
          label.textContent = labelText;
          list.append(label);
        }
        for (const item of items) {
          appendUpdateAction(list, item.title, 'ekd-feature-item', () => readFeature(item));
        }
        body.append(list);
      }
      if (remaining.length) {
        topics(remaining, feature ? `还有 ${remaining.length} 项未读` : '');
        appendUpdateAction(foot, noticeRelease() ? '本次全部已读' : '全部已读', 'ekd-upd-link', () => {
          const ids = remaining.map(item => item.id);
          for (const id of ids) seenFeatures.add(id);
          markFeaturesSeen(window, ids);
          dismissUpdatePopover();
        });
      }
      if (earlier.length) {
        const toggle = appendUpdateAction(body, `往期未读（${earlier.length}）`, 'ekd-upd-link', () => {
          showEarlier = !showEarlier;
          paintUpdatePopover();
          positionUpdatePopover();
          popover.querySelector<HTMLElement>('[aria-expanded]')?.focus?.();
        });
        toggle.style.alignSelf = 'flex-start';
        toggle.setAttribute('aria-expanded', String(showEarlier));
        if (showEarlier) topics(earlier);
      }
      const actions = markSelfManaged(document.createElement('div'));
      actions.className = 'ekd-upd-actions';
      appendUpdateAction(actions, feature ? '知道了' : '稍后再看', 'ekd-upd-secondary', dismissUpdatePopover);
      if (feature) appendUpdateAction(actions, feature.action, 'ekd-upd-primary', () => openFeatureSettings(feature));
      foot.append(actions);
      popover.append(head, body, foot);
      if (focusTitle) title.focus?.();
      return;
    }

    const head = markSelfManaged(document.createElement('div'));
    head.className = 'ekd-upd-head';
    const title = markSelfManaged(document.createElement('strong'));
    title.className = 'ekd-upd-title';
    if (hasCore && status) {
      title.textContent = status.state === 'available'
        ? `发现新版本 v${status.latestVersion || ''}`
        : `KimiCode+ ${updatePillLabel(status)}`;
    } else if (state.pluginUpdateBusy) {
      title.textContent = '正在更新已安装插件';
    } else {
      title.textContent = `发现 ${pluginsToShow.length} 个已安装插件更新`;
    }
    painted.title = title;
    const meta = markSelfManaged(document.createElement('span'));
    meta.className = 'ekd-upd-meta';
    if (hasCore && status?.currentVersion) {
      meta.textContent = pluginsToShow.length > 0
        ? `KimiCode+ · 当前 v${status.currentVersion} · 另有 ${pluginsToShow.length} 个插件新版`
        : `KimiCode+ · 当前 v${status.currentVersion}`;
    } else {
      meta.textContent = 'KimiCode+ · 已安装官方插件热更新';
    }
    const close = markSelfManaged(document.createElement('button'));
    close.type = 'button';
    close.className = 'ekd-upd-close';
    close.setAttribute('aria-label', '关闭更新提示');
    close.textContent = '×';
    close.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      closeUpdatePopover();
    });
    const heading = markSelfManaged(document.createElement('div'));
    heading.className = 'ekd-upd-heading';
    heading.append(title, meta);
    head.append(heading, close);

    const body = markSelfManaged(document.createElement('div'));
    body.className = 'ekd-upd-body';
    if (hasCore && status) {
      const message = status.error || status.note || status.cannotApplyReason || '';
      if (status.state === 'downloading') {
        const percent = updatePercent(status);
        const bar = markSelfManaged(document.createElement('div'));
        bar.className = 'ekd-upd-bar';
        const fill = markSelfManaged(document.createElement('span'));
        fill.style.width = `${percent}%`;
        bar.append(fill);
        body.append(bar);
        const progress = markSelfManaged(document.createElement('p'));
        progress.className = 'ekd-upd-message';
        progress.textContent = `正在下载更新… ${percent}%`;
        body.append(progress);
        painted.fill = fill;
        painted.progress = progress;
      } else if (message) {
        const note = markSelfManaged(document.createElement('p'));
        note.className = 'ekd-upd-message';
        note.textContent = message;
        body.append(note);
      }
      if (status.releaseNotes) {
        const notes = markSelfManaged(document.createElement('div'));
        notes.className = 'ekd-upd-notes';
        const notesTitle = markSelfManaged(document.createElement('h4'));
        notesTitle.className = 'ekd-upd-notes-title';
        notesTitle.textContent = '更新内容';
        const notesBody = markSelfManaged(document.createElement('div'));
        notesBody.className = 'ekd-upd-notes-body';
        appendReleaseNotes(notesBody, status.releaseNotes);
        notes.append(notesTitle, notesBody);
        body.append(notes);
      }
    }

    if (hasPlugins) {
      const box = markSelfManaged(document.createElement('div'));
      box.className = 'ekd-upd-plugin-box';
      if (hasCore) {
        const subTitle = markSelfManaged(document.createElement('h4'));
        subTitle.className = 'ekd-upd-notes-title';
        subTitle.textContent = `已安装插件更新（${pluginsToShow.length}）`;
        box.append(subTitle);
      }
      if (state.pluginUpdateNote) {
        const note = markSelfManaged(document.createElement('p'));
        note.className = 'ekd-upd-message';
        note.textContent = state.pluginUpdateNote;
        box.append(note);
      }
      if (state.pluginUpdateError) {
        const err = markSelfManaged(document.createElement('p'));
        err.className = 'ekd-upd-message is-error';
        err.textContent = state.pluginUpdateError;
        box.append(err);
      }
      if (pluginsToShow.length > 0) {
        const list = markSelfManaged(document.createElement('div'));
        list.className = 'ekd-upd-plugin-list';
        for (const item of pluginsToShow) {
          const row = markSelfManaged(document.createElement('div'));
          row.className = 'ekd-upd-plugin-row';
          const copy = markSelfManaged(document.createElement('div'));
          copy.className = 'ekd-upd-plugin-copy';
          const name = markSelfManaged(document.createElement('span'));
          name.className = 'ekd-upd-plugin-name';
          name.textContent = item.name || item.id;
          const ver = markSelfManaged(document.createElement('span'));
          ver.className = 'ekd-upd-plugin-ver';
          ver.textContent = `v${item.currentVersion} → v${item.latestVersion}`;
          copy.append(name, ver);
          if (item.canApply && (item.needsConsent || item.addedCapabilities.length > 0)) {
            const capabilities = markSelfManaged(document.createElement('span'));
            capabilities.className = 'ekd-upd-plugin-permissions';
            capabilities.textContent = item.addedCapabilities.length > 0
              ? `新增权限：${item.addedCapabilities.join('、')}`
              : '更新需要确认新增权限';
            copy.append(capabilities);
          }
          if (item.canApply && item.addedPrivileged.length > 0) {
            const privileged = markSelfManaged(document.createElement('span'));
            privileged.className = 'ekd-upd-plugin-permissions';
            privileged.textContent = `新增高权限：${item.addedPrivileged.join('、')}`;
            copy.append(privileged);
          }
          const tag = markSelfManaged(document.createElement('span'));
          tag.className = `ekd-upd-plugin-tag${item.canApply ? '' : ' is-blocked'}`;
          tag.textContent = item.canApply ? '可热更新' : (item.requiresCoreUpdate ? '需先升核心' : '暂不可更新');
          if (!item.canApply && item.cannotApplyReason) tag.title = item.cannotApplyReason;
          row.append(copy, tag);
          list.append(row);
        }
        box.append(list);
      }
      body.append(box);
    }

    const foot = markSelfManaged(document.createElement('div'));
    foot.className = 'ekd-upd-foot';
    const links = markSelfManaged(document.createElement('div'));
    links.className = 'ekd-upd-links';
    if (hasCore && status) {
      const releaseUrl = typeof status.releaseUrl === 'string' ? status.releaseUrl : '';
      if (/^https:\/\//i.test(releaseUrl)) {
        appendUpdateAction(links, '查看发布页', 'ekd-upd-link', () => {
          openExternal(releaseUrl);
        });
      }
      appendUpdateAction(links, '更新设置', 'ekd-upd-link', () => {
        closeUpdatePopover();
        void openSettings('kimicode-plus').catch(() => {});
      });
    }
    if (hasPlugins) {
      appendUpdateAction(links, '打开插件页', 'ekd-upd-link', () => {
        closeUpdatePopover();
        void openSettings('plugins-ekd').catch(() => {});
      });
    }
    const actions = markSelfManaged(document.createElement('div'));
    actions.className = 'ekd-upd-actions';
    if (hasCore && status && status.state === 'available' && status.latestVersion) {
      const versionToDismiss = status.latestVersion;
      appendUpdateAction(actions, '忽略此版本', 'ekd-upd-secondary', () => {
        writeUpdateDismissed(versionToDismiss);
        closeUpdatePopover();
        syncUpdatePill();
      });
    }
    if (pluginsToShow.length > 0 && !state.pluginUpdateBusy) {
      const sigToDismiss = pluginUpdatesSignature(pluginsToShow);
      appendUpdateAction(actions, '忽略本次更新', 'ekd-upd-secondary', () => {
        writePluginUpdatesDismissed(sigToDismiss);
        closeUpdatePopover();
        syncUpdatePill();
      });
    }
    if (hasCore && status && status.state === 'available' && status.canApply) {
      const applyButton = appendUpdateAction(actions, '下载并更新', 'ekd-upd-primary', () => {
        if (applyButton.disabled) return;
        applyButton.disabled = true;
        body.querySelector('.ekd-upd-message.is-error')?.remove();
        void transport.request('update.apply')
          .then(next => { if (next && typeof next === 'object') applyUpdateStatus(next); })
          .catch((error: any) => {
            applyButton.disabled = false;
            const text = markSelfManaged(document.createElement('p'));
            text.className = 'ekd-upd-message is-error';
            text.textContent = error?.message || '更新启动失败';
            body.append(text);
          });
      });
    }
    if (targets.length > 0 || state.pluginUpdateBusy) {
      const needsPrivileged = targets.some(item => item.addedPrivileged.length > 0);
      const needsConsent = targets.some(item => item.needsConsent || item.addedCapabilities.length > 0);
      const confirmPrivileged = needsPrivileged ? markSelfManaged(document.createElement('input')) : null;
      if (confirmPrivileged && !state.pluginUpdateBusy) {
        const risk = markSelfManaged(document.createElement('label'));
        risk.className = 'ekd-upd-plugin-risk';
        confirmPrivileged.type = 'checkbox';
        const riskText = markSelfManaged(document.createElement('span'));
        riskText.textContent = '新增高权限可能允许插件访问敏感数据或执行操作。我已核对并同意授予这些权限。';
        risk.append(confirmPrivileged, riskText);
        body.append(risk);
      } else if (needsConsent && !state.pluginUpdateBusy) {
        const consent = markSelfManaged(document.createElement('p'));
        consent.className = 'ekd-upd-message';
        consent.textContent = '点击「一键全部更新」即同意授予以上新增权限。';
        body.append(consent);
      }
      const batchButton = appendUpdateAction(
        actions,
        state.pluginUpdateBusy ? '更新中…' : '一键全部更新',
        'ekd-upd-primary',
        () => {
          if (batchButton.disabled || state.pluginUpdateBusy) return;
          void runBatchPluginUpdates(Boolean(confirmPrivileged?.checked));
        },
      );
      batchButton.disabled = state.pluginUpdateBusy || needsPrivileged;
      confirmPrivileged?.addEventListener('change', () => {
        batchButton.disabled = state.pluginUpdateBusy || !confirmPrivileged.checked;
      });
    }
    if (links.childElementCount > 0) foot.append(links);
    if (actions.childElementCount > 0) foot.append(actions);
    popover.append(head, body);
    if (foot.childElementCount > 0) popover.append(foot);
  }
  function openUpdatePopover(): void {
    if (state.updatePopover || !state.updatePill || state.removed) return;
    const popover = markSelfManaged(document.createElement('div'));
    popover.className = 'ekd-upd-pop';
    popover.dataset.ekdUpdatePopover = 'true';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'KimiCode+ 更新');
    document.body.append(popover);
    state.updatePopover = popover;
    const feature = state.updatePill.dataset.state === 'feature' ? unreadFeatures()[0] : null;
    listingFeatures = Boolean(feature && noticeRelease());
    if (feature && !listingFeatures) {
      readFeature(feature);
    } else {
      paintUpdatePopover();
      positionUpdatePopover();
    }
    state.updateOutside = (event: Event) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path.includes(popover) || (state.updatePill && path.includes(state.updatePill))) return;
      dismissUpdatePopover();
    };
    state.updateKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissUpdatePopover();
        state.updatePill?.focus?.();
      }
    };
    document.addEventListener('pointerdown', state.updateOutside, true);
    document.addEventListener('keydown', state.updateKeydown, true);
    window.addEventListener('resize', positionUpdatePopover);
  }
  function syncUpdatePill(): void {
    const status = state.updateStatus;
    const hasCore = coreUpdateVisible(status);
    const hasPluginUpd = pluginUpdateVisible() || Boolean(state.pluginUpdateError);
    const isFeatureOnly = !hasCore && !hasPluginUpd;
    if (state.updatePopover && (isFeatureOnly !== Boolean(reading || listingFeatures) ||
      (listingFeatures && !noticeRelease()) || (reading && compareSemver(status?.currentVersion, reading.minVersion) < 0))) closeUpdatePopover();
    const features = isFeatureOnly ? unreadFeatures() : [];
    if (reading && (!noticeRelease() || !features.length)) features.unshift(reading);
    const visible = !state.removed && (!isFeatureOnly || features.length > 0);
    const tail = visible ? module.findChatHeaderTail(document) : null;
    if (!tail) {
      if (!state.updatePill && !state.updatePopover) return;
      closeUpdatePopover();
      state.updatePill?.remove();
      state.updatePill = null;
      state.updatePillDigest = '';
      return;
    }
    const pillState = hasCore && status
      ? status.state
      : (state.pluginUpdateBusy ? 'downloading' : (isFeatureOnly ? 'feature' : 'available'));
    const applicableCount = hasPluginUpd ? applicablePluginUpdates().length : 0;
    const label = updatePillLabel(status, features);
    const digest = [
      pillState,
      label,
      hasCore && status ? (status.latestVersion || '') : '',
      hasCore && status ? (status.canApply ? '1' : '0') : '0',
      hasCore && status ? (status.error || status.note || status.cannotApplyReason || '') : '',
      JSON.stringify(state.pluginUpdates),
      String(applicableCount),
      state.pluginUpdateBusy ? '1' : '0',
      state.pluginUpdateNote,
      state.pluginUpdateError,
      isFeatureOnly ? features.map(item => item.id).join(',') : '',
    ].join('|');
    const isChatHeader = tail.classList?.contains('chat-header') ?? false;
    const spacer = isChatHeader ? tail.querySelector('.ch-spacer') : null;
    const beforeEl = !spacer && isChatHeader
      ? (tail.querySelector('.ch-session-info') ?? tail.querySelector('.ch-toggles'))
      : null;
    const positioned = state.updatePill?.parentElement === tail
      && (spacer
        ? spacer.nextElementSibling === state.updatePill
        : (!beforeEl || state.updatePill.nextElementSibling === beforeEl));
    if (positioned && digest === state.updatePillDigest) {
      if (state.updatePopover && isFeatureOnly) {
        const lastPaint = state.updatePainted;
        paintUpdatePopover(false);
        if (lastPaint !== state.updatePainted) positionUpdatePopover();
      }
      return;
    }
    state.updatePillDigest = digest;
    if (!state.updatePill) {
      const pill = markSelfManaged(document.createElement('button'));
      pill.type = 'button';
      pill.className = 'upd-pill';
      pill.dataset.ekdUpdatePill = 'true';
      pill.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (state.updatePopover) dismissUpdatePopover();
        else openUpdatePopover();
      });
      state.updatePill = pill;
    }
    const pill = state.updatePill;
    if (spacer) {
      if (spacer.nextElementSibling !== pill) spacer.after(pill);
    } else if (beforeEl) {
      if (pill.nextElementSibling !== beforeEl) tail.insertBefore(pill, beforeEl);
    } else if (pill.parentElement !== tail) {
      tail.append(pill);
    }
    pill.dataset.state = pillState;
    pill.setAttribute('aria-label', `KimiCode+ ${label}`);
    if (hasCore && status?.state === 'available') {
      pill.title = applicableCount > 0
        ? `KimiCode+ v${status.latestVersion || ''} 及 ${applicableCount} 个已安装插件有新版本，点击查看`
        : `KimiCode+ v${status.latestVersion || ''} 可用，点击查看更新`;
    } else if (!hasCore && applicableCount > 0) {
      pill.title = `${applicableCount} 个已安装插件有新版本，点击查看`;
    } else if (isFeatureOnly) {
      pill.title = noticeRelease() ? `${label}（点击选择想了解的功能）` : `${label}（点击查看，看过即收起）`;
    } else {
      pill.title = label;
    }
    pill.replaceChildren();
    const icon = markSelfManaged(document.createElement('span'));
    icon.className = 'upd-pill-icon-wrap';
    icon.innerHTML = isFeatureOnly ? FEATURE_NOTICE_ICON : UPDATE_ICON;
    const text = markSelfManaged(document.createElement('span'));
    text.className = 'upd-pill-text';
    text.textContent = label;
    pill.append(icon, text);
    if (state.updatePopover) {
      paintUpdatePopover(false);
      positionUpdatePopover();
    }
  }
  function applyUpdateStatus(status: UpdateStatusPayload | null): void {
    if (state.removed) return;
    if (!status || typeof status !== 'object' || typeof status.state !== 'string') {
      if (status === null) {
        state.updateStatus = null;
        syncUpdatePill();
      }
      return;
    }
    state.updateStatus = status;
    extensions.refreshStatus();
    syncUpdatePill();
  }
  function applyPluginUpdates(items: PluginUpdateBannerItem[]): void {
    if (state.removed) return;
    state.pluginUpdates = Array.isArray(items) ? items : [];
    if (state.pluginUpdates.length === 0 && !state.pluginUpdateBusy) {
      state.pluginUpdateNote = '';
      state.pluginUpdateError = '';
    }
    syncUpdatePill();
  }
  function disposeUpdateSurface(): void {
    clearFeatureError();
    unsubscribeSeen();
    state.unsubscribeUpdate?.();
    state.unsubscribeUpdate = null;
    closeUpdatePopover();
    state.updatePill?.remove();
    state.updatePill = null;
    state.updatePillDigest = '';
    state.updateStatus = null;
    state.pluginUpdates = [];
    state.pluginUpdateBusy = false;
    state.pluginUpdateNote = '';
    state.pluginUpdateError = '';
  }

  // --- Session picker & official session switching -------------------------
  async function pickSession(exclude: string[] = []): Promise<string> {
    if (state.picker) { state.picker.close(); state.picker.remove(); }
    return new Promise((resolve, reject) => {
      let settled = false;
      let items: Array<{ id: string; title?: string; cwd?: string }> | null = null;
      let loadError = '';
      let retryTimer: ReturnType<typeof setTimeout> | undefined;
      const dialog = markSelfManaged(document.createElement('dialog'));
      dialog.className = 'ekd-session-picker';
      dialog.innerHTML = '<div class="ekd-picker-head"><div><strong>会话并排</strong><p>选择一个已有会话，与当前会话并排在主聊天区。</p></div><button type="button" class="ekd-picker-close" aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><label class="ekd-picker-search"><span>搜索</span><input type="search" placeholder="搜索会话标题" /></label><div class="ekd-picker-list"></div><p class="ekd-picker-foot">最多 3 个同屏。关闭窗格不会结束会话。</p>';
      const list = dialog.querySelector('.ekd-picker-list') as HTMLDivElement;
      const input = dialog.querySelector('input') as HTMLInputElement;
      function finish(id?: string): void {
        if (settled) return;
        settled = true;
        clearTimeout(retryTimer);
        if (state.picker === dialog) state.picker = null;
        if (id) resolve(id);
        else reject(new Error('已取消选择'));
        dialog.close();
        dialog.remove();
      }
      async function loadSessions(retries = 3): Promise<void> {
        try {
          const result = await transport.request('sessions.list');
          if (settled) return;
          const listed = Array.isArray(result?.items) ? result.items : [];
          const available = listed.filter((session: any) => session && typeof session.id === 'string' && !exclude.includes(session.id));
          if (!available.length && retries > 0) {
            retryTimer = setTimeout(() => void loadSessions(retries - 1), 500);
            return;
          }
          items = available;
        } catch (error: any) {
          if (settled) return;
          loadError = error?.message || '无法读取会话。';
        }
        render();
      }
      function render(): void {
        const query = input.value.trim().toLowerCase();
        const sessions = items?.filter(session => !query || (session.title || session.id).toLowerCase().includes(query)) || [];
        list.replaceChildren();
        if (!sessions.length) {
          const empty = markSelfManaged(document.createElement('p'));
          empty.className = 'ekd-picker-empty';
          empty.setAttribute('role', 'status');
          empty.textContent = loadError || (items === null ? '正在读取会话…' : '没有可添加的已有会话。');
          list.append(empty);
          if (loadError || items?.length === 0) {
            const retry = markSelfManaged(document.createElement('button'));
            retry.type = 'button';
            retry.textContent = '刷新会话';
            retry.addEventListener('click', () => {
              items = null;
              loadError = '';
              render();
              void loadSessions();
            });
            list.append(retry);
          }
          return;
        }
        for (const session of sessions) {
          const button = markSelfManaged(document.createElement('button'));
          button.type = 'button';
          button.dataset.sessionId = session.id;
          const titleEl = markSelfManaged(document.createElement('strong')); titleEl.textContent = session.title || session.id.slice(0, 8);
          const detail = markSelfManaged(document.createElement('small')); detail.textContent = session.cwd || session.id;
          button.append(titleEl, detail);
          button.addEventListener('click', () => finish(session.id));
          list.append(button);
        }
      }
      input.addEventListener('input', render);
      dialog.querySelector('.ekd-picker-close')?.addEventListener('click', () => finish());
      dialog.addEventListener('close', () => finish(), { once: true });
      state.picker = dialog;
      document.body.append(dialog);
      render();
      dialog.showModal();
      input.focus();
      void loadSessions();
    });
  }
  function isVisible(element: Element, requireLayout = true): boolean {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const html = node as HTMLElement;
      if (html.hidden || html.inert || node.hasAttribute('hidden') || node.hasAttribute('inert')
        || html.style?.display === 'none' || html.style?.visibility === 'hidden') return false;
      const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node)
        ?? (typeof getComputedStyle === 'function' ? getComputedStyle(node) : html.style);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    }
    // A document without layout (including synthetic DOMs) has no meaningful rects.
    return !requireLayout || !document.documentElement.getClientRects?.().length || element.getClientRects().length > 0;
  }

  function officialChatState(): 'blocked' | 'empty' | 'rendering' | 'visible' {
    if ([...state.pluginMainAreas.values()].some(handle => handle.mode === 'page')
      || document.querySelector('.ekdp-main-split[data-ekdp-mode="page"], .chat-main[data-ekdp-page]')) return 'blocked';
    for (const native of document.querySelectorAll('.chat-main .ekdp-main-native')) {
      if (!isVisible(native)) return 'blocked';
    }
    const settings = module.findSettingsDialogParts(document);
    if ((settings && isVisible(settings.dialog)) || module.hasActiveSettingsSubpage(document.body)) return 'blocked';
    for (const modal of document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
      // The managed update popover uses the dialog role without locking the
      // page. Settings, native dialogs and explicit modal locks still block.
      if (modal.matches('[data-ekdp-managed][role="dialog"]')
        && !modal.matches('dialog[open], [aria-modal="true"], .settings-dialog')
        && !modal.querySelector('.settings-region, .settings-tab-list')) continue;
      if (isVisible(modal)) return 'blocked';
    }
    let found = false;
    let rendering = false;
    for (const chat of document.querySelectorAll('.chat-main .chat')) {
      if (chat.closest('.ekdp-main-pane')) continue;
      found = true;
      if (isVisible(chat)) return 'visible';
      if (isVisible(chat, false)) rendering = true;
    }
    const main = document.querySelector('.chat-main');
    if (!main || !isVisible(main)) return 'blocked';
    if (!found) return 'empty';
    return rendering ? 'rendering' : 'blocked';
  }

  function activeSessionMatches(id: string): boolean {
    return probe('官方会话选择结果', () => piniaStore('kimi.sessions')?.activeSessionId === id, false);
  }

  let chatRecheck: ReturnType<typeof setTimeout> | undefined;
  function openOfficial(id: string): { opened: boolean } {
    clearTimeout(chatRecheck);
    closeSessions();
    // Capture the original layout before disposal. A page or split requires a
    // real selection even if the store already names the requested session.
    if (options.surface === 'host' && !options.sourceSessionId && !state.pluginMainAreas.size
      && probe('官方聊天页', () => activeSessionMatches(id)
        && !document.querySelector('.ekdp-main-split, .ekdp-main-native') && officialChatState() === 'visible', false)) {
      return { opened: true };
    }
    for (const handle of [...state.pluginMainAreas.values()]) {
      if (handle.mode !== 'page') continue;
      try {
        handle.dispose();
      } catch (error) {
        contractDegraded('插件主区关闭', error);
        throw new Error('无法关闭插件主区，请先返回官方聊天页');
      }
    }
    const result = activateSession(id);
    const layout = probe('官方聊天页恢复', officialChatState, 'blocked');
    const obstruction = '官方聊天页未恢复或仍被遮挡，请先关闭设置或对话框';
    if (layout === 'blocked') throw new Error(obstruction);
    // Windows and scheduler callers consume this synchronously. Pinia has
    // accepted the target and an unobstructed empty main is valid. Check once
    // after Vue's render without reselecting or overriding a newer navigation.
    if (layout !== 'visible') {
      chatRecheck = setTimeout(() => {
        chatRecheck = undefined;
        if (state.removed || isStale()) return;
        probe('官方聊天页渲染', () => {
          if (!activeSessionMatches(id)) return;
          const current = officialChatState();
          if (current === 'blocked' || current === 'rendering') throw new Error(obstruction);
        }, undefined);
      }, 40);
    }
    return result;
  }

  function officialSessionRow(id: string): HTMLElement | null {
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
    for (const selector of ['aside.side', 'div.side']) {
      for (const sidebar of document.querySelectorAll(selector)) {
        for (const item of sidebar.querySelectorAll('[data-session-id="' + escaped + '"]')) {
          const row = item.querySelector<HTMLElement>('.row');
          if (row && row.closest('[data-session-id]') === item && !row.closest('.session-info, [data-ekdp-managed]')) return row;
        }
      }
    }
    return null;
  }

  function activateSession(id: string): { opened: boolean } {
    const row = probe('官方会话行', () => officialSessionRow(id), null);
    if (row) {
      row.click();
      if (activeSessionMatches(id)) return { opened: true };
    }
    const store = piniaStore('kimi.sessions');
    if (typeof store?.setActiveSessionId !== 'function') throw new Error('官方会话选择契约未就绪');
    try {
      store.setActiveSessionId(id);
    } catch (error) {
      contractDegraded('官方会话选择', error);
      throw new Error('官方会话选择契约未就绪');
    }
    if (!activeSessionMatches(id)) throw new Error('官方宿主没有接受会话切换');
    return { opened: true };
  }

  // --- Style injection & entry mount manager -------------------------------
  const nativeStyle = markSelfManaged(document.createElement('style'));
  nativeStyle.textContent = NATIVE_RENDERER_STYLES;
  document.head.append(nativeStyle);
  if (!state.removed && !isStale()) {
    if (typeof module.ensureUIKitStyles === 'function') {
      state.kitStyles = module.ensureUIKitStyles(document, { cssText: module.UI_KIT_STYLES });
    } else if (typeof module.UI_KIT_STYLES === 'string' && module.UI_KIT_STYLES) {
      nativeStyle.setAttribute('data-ekd-kit-styles', 'true');
      nativeStyle.textContent += '\n' + module.UI_KIT_STYLES;
    }
  }
  state.entryMount = module.createEntryMountManager({
    document,
    openPanel: () => panelContract()?.showPanel?.(),
    onError: (pluginId, error) => {
      if (pluginId) { pluginHooks.noteFault(pluginId, error, error?.[FAULT_IDENTITY_SYMBOL]); return; }
      if (error?.message !== '已取消选择') console.warn('native entry failed', error?.message || error);
    },
  });

  function builtinEntryPlans(): Array<EntryPlan & { faultIdentity?: PluginFaultIdentity }> {
    if (!state.features.multiSession) return [];
    return [{
      action: 'split',
      title: '会话并排',
      icon: ENTRY_ICONS.split,
      async open() {
        if (state.sessionHandle) window.dispatchEvent(new CustomEvent('ekd:add-session'));
        else {
          const id = await pickSession([activeSession()]);
          if (id) await mountSessions([id]);
        }
      },
    }];
  }
  function pluginEntryPlans(): Array<EntryPlan & { faultIdentity?: PluginFaultIdentity }> {
    return [...state.pluginEntries].map(([key, entry]) => ({
      action: 'plugin:' + key,
      title: entry.definition.title,
      icon: entry.definition.icon,
      pluginId: entry.pluginId,
      faultIdentity: entry.faultIdentity,
      open: async () => {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'entry', pluginId: entry.pluginId } }));
        }
        try {
          return await entry.definition.open();
        } catch (error) {
          const wrapped = (error instanceof Error ? error : new Error(String(error))) as Error & { code?: string; [key: symbol]: unknown };
          if (!wrapped.code) wrapped.code = 'PLUGIN_ENTRY_FAILED';
          wrapped[FAULT_IDENTITY_SYMBOL] = entry.faultIdentity;
          throw wrapped;
        }
      },
    }));
  }
  function sidebarNavPlans(): Array<EntryPlan & { faultIdentity?: PluginFaultIdentity }> {
    return [...state.pluginSidebarNav].map(([key, entry]) => ({
      action: 'sidebar:' + key,
      title: entry.definition.title,
      icon: entry.definition.icon,
      pluginId: entry.pluginId,
      faultIdentity: entry.faultIdentity,
      open: async () => {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'entry', pluginId: entry.pluginId } }));
        }
        try {
          return await entry.definition.open();
        } catch (error) {
          const wrapped = (error instanceof Error ? error : new Error(String(error))) as Error & { code?: string; [key: symbol]: unknown };
          if (!wrapped.code) wrapped.code = 'PLUGIN_ENTRY_FAILED';
          wrapped[FAULT_IDENTITY_SYMBOL] = entry.faultIdentity;
          throw wrapped;
        }
      },
    }));
  }
  function allEntryPlans(): Array<EntryPlan & { faultIdentity?: PluginFaultIdentity }> {
    return [...builtinEntryPlans(), ...pluginEntryPlans()];
  }
  function syncOverlayEntries(entries: EntryPlan[]): void {
    if (options.popout || windowsLoopback) return;
    const next = entries.map(entry => ({ action: entry.action, title: entry.title, icon: entry.icon || '' }));
    const encoded = nativeStringify(next);
    if (encoded === lastOverlayPayload) return;
    lastOverlayPayload = encoded;
    void transport.request('host.syncOverlayEntries', { entries: next }).catch(() => {});
  }
  function invokeEntryPlan(action: string): boolean {
    const plan = allEntryPlans().find(item => item.action === action);
    if (!plan) return false;
    if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'overlay-entry', pluginId: plan.pluginId || '' } }));
    }
    void Promise.resolve()
      .then(() => plan.open())
      .catch((error: any) => {
        if (plan.pluginId) { pluginHooks.noteFault(plan.pluginId, error, error?.[FAULT_IDENTITY_SYMBOL] || plan.faultIdentity); return; }
        if (error?.message !== '已取消选择') console.warn('native entry failed', error?.message || error);
      });
    return true;
  }
  function scheduleContractReport(probes: DOMContractProbe[], immediate = false): void {
    if (options.surface !== 'host' || state.removed) return;
    const digest = nativeStringify(probes.map(p => [p.id, p.status, p.reason || '', p.detail || '']));
    if (digest === state.lastContractDigest) return;
    state.lastContractDigest = digest;
    const send = () => {
      state.contractReportTimer = null;
      if (state.removed) return;
      window.dispatchEvent(new CustomEvent('ekd:settings-probes', { detail: probes }));
      void transport.request('contracts.report', {
        appVersion: options.appVersion || '',
        electron: options.electron || '',
        probes,
      }).catch(() => {});
    };
    if (state.contractReportTimer) {
      clearTimeout(state.contractReportTimer);
      state.contractReportTimer = null;
    }
    if (immediate) send();
    else state.contractReportTimer = setTimeout(send, 120);
  }
  function syncEntryMount(gates: EntrySurfaceGates): void {
    const entries = allEntryPlans();
    state.entryMount?.sync(entries, sidebarNavPlans(), gates);
    syncOverlayEntries(gates?.rightPanel === false ? [] : entries);
  }
  function removeEntry(action: string): void {
    state.entryMount?.remove(action);
  }
  function applyFeatures(next: { multiSession?: boolean } | null | undefined, initial: boolean): void {
    const previous = state.features;
    state.features = { multiSession: next?.multiSession === true };
    if (!state.features.multiSession) {
      if (state.sessionContainer) closeSessions();
      removeEntry('split');
    }
    if (!nativeHud && !initial && previous.multiSession !== state.features.multiSession) {
      ensure();
      void syncActiveSessionWatch(shouldWatchActiveSession(state) ? activeSession() : '');
    }
  }
  async function refreshFeatures(signal?: AbortSignal): Promise<void> {
    const previous = state.features;
    try {
      const snapshot = await transport.request('features.get', {}, signal ? { signal } : undefined);
      // HUD startup and the initial read overlap. A newer event wins.
      if (nativeHud && (state.removed || isStale() || state.features !== previous || signal?.aborted)) return;
      applyFeatures(snapshot, true);
    } catch {
      if (!nativeHud) applyFeatures(null, true);
    }
  }

  // --- Plugin host DOM slot anchors ----------------------------------------
  const sidebarAnchor = (): SlotElement | null => {
    const footer = document.querySelector('.side-footer');
    const column = footer?.parentElement;
    if (!footer || !column) return null;
    let anchor = column.querySelector('[data-ekdp-sidebar-anchor]') as HTMLDivElement | null;
    if (!anchor) {
      anchor = markSelfManaged(document.createElement('div'));
      anchor.dataset.ekdpSidebarAnchor = '';
      anchor.className = 'ekdp-sidebar-anchor';
      column.insertBefore(anchor, footer);
    } else if (anchor.nextElementSibling !== footer) {
      column.insertBefore(anchor, footer);
    }
    return anchor as unknown as SlotElement;
  };
  const floatingLayerAnchor = (): SlotElement | null => {
    if (typeof module.ensureFloatingLayer === 'function') {
      return module.ensureFloatingLayer(document) as unknown as SlotElement | null;
    }
    if (!document.body) return null;
    let layer = document.querySelector('#ekdp-floating-layer') as HTMLDivElement | null;
    if (!layer) {
      layer = markSelfManaged(document.createElement('div'));
      layer.id = 'ekdp-floating-layer';
      layer.className = 'ekdp-floating-layer';
      layer.setAttribute('data-ekdp-floating-layer', 'true');
      layer.setAttribute('data-ekdp-managed', 'true');
      layer.style.position = 'fixed';
      layer.style.inset = '0';
      layer.style.pointerEvents = 'none';
      layer.style.zIndex = '9000';
      document.body.append(layer);
    }
    return layer as unknown as SlotElement;
  };
  const composerToolbarAnchor = (): SlotElement | null => {
    if (typeof module.findComposerToolbarAnchor === 'function') {
      return module.findComposerToolbarAnchor(document) as unknown as SlotElement | null;
    }
    const composer = document.querySelector('.composer');
    if (!composer) return null;
    return (
      composer.querySelector('.composer-toolbar')
      || composer.querySelector('.composer-actions')
      || composer.querySelector('.composer-footer')
      || composer.querySelector('.toolbar')
      || composer
    ) as unknown as SlotElement;
  };
  const providerFormAnchor = (): SlotElement | null => {
    if (state.contracts?.byId?.['dom.settings_providers']?.status === 'disabled') return null;
    if (typeof module.findProviderFormAnchor === 'function') {
      return module.findProviderFormAnchor(document) as unknown as SlotElement | null;
    }
    return findProviderFormAnchorFallback(document) as unknown as SlotElement | null;
  };
  const accountMenuAnchor = (): SlotElement | null => {
    if (state.contracts?.byId?.['dom.account_menu']?.status === 'disabled') return null;
    return (document.querySelector('.user-menu') ?? null) as unknown as SlotElement | null;
  };
  const pluginSlots: Record<string, () => SlotElement | null> = {
    sidebar: sidebarAnchor,
    settings: () => state.settingsBody as unknown as SlotElement | null,
    thinking: () => (document.querySelector('.chat-main') ?? null) as unknown as SlotElement | null,
    message: () => (document.querySelector('.chat-main') ?? null) as unknown as SlotElement | null,
    floating: floatingLayerAnchor,
    'composer-toolbar': composerToolbarAnchor,
    'provider-form': providerFormAnchor,
    'account-menu': accountMenuAnchor,
  };

  // --- Main DOM synchronization & RAF loop ---------------------------------
  function syncNativeEntries(): void {
    if (nativeHud) return;
    try {
      syncNativeEntriesInner();
    } catch (error) {
      contractDegraded('官方界面同步', error);
    }
    pluginHooks.triggerVisibleSlots();
  }
  function syncNativeEntriesInner(): void {
    const firstEvaluation = state.contracts === null;
    const evaluation = module.evaluateDOMContracts(document, state.contractState);
    state.contractState = evaluation.state;
    state.contracts = evaluation;
    const gates: EntrySurfaceGates = {
      sessionInfo: evaluation.byId['dom.session_info_available']?.status !== 'disabled',
      rightPanel: evaluation.byId['dom.right_panel']?.status !== 'disabled',
      sidebarNav: evaluation.byId['dom.sidebar_nav']?.status !== 'disabled',
    };
    syncEntryMount(gates);
    if (evaluation.byId['dom.sidebar_footer']?.status === 'disabled') {
      for (const anchor of document.querySelectorAll('[data-ekdp-sidebar-anchor]')) anchor.remove();
    }
    extensions.sync();
    if (evaluation.byId['dom.settings_dialog']?.status === 'disabled') {
      deactivateSettings();
      detachSettings();
    } else {
      syncSettingsTab();
      syncOfficialSettingsSections(evaluation);
    }
    syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
    syncUpdatePill();
    if (!gates.rightPanel) {
      // The native shell can disappear for a frame during a route change.
      // Keep the selection until a user action or a native tab supersedes it.
      for (const entry of state.pluginPanels.values()) {
        if (entry.wrapper.isConnected) entry.wrapper.remove();
      }
    } else {
      if (state.activePluginPanel && panelContract()?.activeTabId?.value) {
        pluginHooks.deactivatePluginPanel(state.activePluginPanel, false);
      }
      for (const [id, entry] of state.pluginPanels) {
        pluginHooks.syncPluginPanelTab(entry);
        if (state.activePluginPanel === id) {
          const body = panelBody();
          if (body) {
            body.dataset.ekdpPanel = id;
            if (entry.host.parentElement !== body) body.append(entry.host);
          }
        }
      }
    }
    if (state.sessionContainer && !state.sessionContainer.isConnected) closeSessions();
    if (state.sessionContainer) {
      state.sessionContainer.setAttribute('data-ekd-containment', 'sessions');
      syncSessionHeaderBound();
    }
    const composer = document.querySelector('.composer-card, .composer');
    const mainPageActive = [...state.pluginMainAreas.values()].some(h => h.mode === 'page')
      || Boolean(document.querySelector('.ekdp-main-split[data-ekdp-mode="page"]'));
    const dialogOpen = Boolean(document.querySelector('.settings-dialog, [role="dialog"] .settings-region, dialog[open]'));
    const docEl = document.documentElement;
    if (docEl) {
      const prevMain = docEl.dataset.ekdpMainPage === '1';
      const prevDialog = docEl.dataset.ekdpDialogOpen === '1';
      if (mainPageActive) docEl.dataset.ekdpMainPage = '1';
      else delete docEl.dataset.ekdpMainPage;
      if (dialogOpen) docEl.dataset.ekdpDialogOpen = '1';
      else delete docEl.dataset.ekdpDialogOpen;
      if ((!prevMain && mainPageActive) || (!prevDialog && dialogOpen)) {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: mainPageActive ? 'main-area' : 'dialog' } }));
        }
      }
    }
    pluginHooks.syncPluginSettingsSlots(evaluation);
    reconcileProbesNow();
    scheduleContractReport([...evaluation.probes, composerStyleProbe(composer)], firstEvaluation || Boolean(module.findSettingsDialogParts(document)));
  }

  function reconcileProbesNow(): void {
    if (options.surface !== 'host' || typeof document === 'undefined') return;
    const activeView = state.removed || state.safeMode ? null : observedSessionView;
    const hasProbes = Boolean(activeView && hasAnyKeepAliveProbeOrigin(buildTurnOriginLookup(activeView)));
    if (!hasProbes && !hasMountedProbeDom) return;
    reconcileKeepAliveProbeDom({
      doc: document,
      view: activeView,
      safeMode: state.removed || state.safeMode,
      sessionsStore: piniaStore('kimi.sessions'),
      userExpandedTurns,
    });
    hasMountedProbeDom = hasProbes && Boolean(document.querySelector(`[${KEEPALIVE_TOGGLE_ATTR}], [${KEEPALIVE_COLLAPSED_ATTR}]`));
  }

  function scheduleProbeReconcile(): void {
    if (state.removed || state.safeMode || isStale() || probeReconcileHandle !== null) return;
    const run = () => {
      probeReconcileHandle = null;
      probeReconcileCancel = null;
      if (state.removed || isStale()) return;
      reconcileProbesNow();
    };
    if (typeof requestAnimationFrame === 'function') {
      probeReconcileHandle = requestAnimationFrame(run);
      probeReconcileCancel = cancelAnimationFrame;
    } else {
      probeReconcileHandle = setTimeout(run, 16);
      probeReconcileCancel = clearTimeout;
    }
  }

  function stopProbeObserver(): void {
    if (probeReconcileHandle !== null) {
      probeReconcileCancel?.(probeReconcileHandle);
      probeReconcileHandle = null;
      probeReconcileCancel = null;
    }
    probeObserverDispose?.();
    probeObserverDispose = null;
  }

  function startProbeObserver(): void {
    if (probeObserverDispose || state.removed || state.safeMode || options.surface !== 'host') return;
    if (typeof document === 'undefined' || !document.body) return;
    probeObserverDispose = domObserver.observe({
      target: document.body,
      childList: true,
      subtree: true,
    }, records => {
      if (state.removed || state.safeMode || !observedSessionView) return;
      const touchesThread = records.some(record => {
        const targetEl = nodeToElement(record.target as Node | null | undefined);
        if (targetEl?.closest?.(`${KEEPALIVE_LIST_CONTAINERS}, .u-turn, .a-msg`)) return true;
        for (const node of Array.from(record.addedNodes ?? [])) {
          const addedEl = nodeToElement(node);
          if (addedEl && elementContainsMatch(addedEl, '.u-turn, .a-msg')) return true;
        }
        return false;
      });
      if (touchesThread) scheduleProbeReconcile();
    });
  }

  function resetProbeObservation(clearExpanded = false): void {
    sessionViewUnsubscribe?.();
    sessionViewUnsubscribe = null;
    stopProbeObserver();
    observedSessionId = '';
    observedSessionView = null;
    if (clearExpanded) userExpandedTurns.clear();
    reconcileProbesNow();
  }

  function applyObservedSessionView(sessionId: string, view: SessionView | null | undefined): void {
    if (state.removed || state.safeMode || options.surface !== 'host') return;
    if (!sessionId || sessionId !== observedSessionId || !view || typeof view !== 'object') return;
    observedSessionView = view;
    const hasProbes = hasAnyKeepAliveProbeOrigin(buildTurnOriginLookup(view));
    if (hasProbes) {
      startProbeObserver();
      reconcileProbesNow();
    } else {
      stopProbeObserver();
      if (hasMountedProbeDom) reconcileProbesNow();
    }
  }

  const ENSURE_THROTTLE_MS = 120;
  function scheduleEnsureFrame(): void {
    if (state.ensureFrame !== null) return;
    const run = () => {
      state.ensureFrame = null;
      if (state.removed || isStale()) return;
      runEnsure();
    };
    state.ensureFrame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : setTimeout(run, 16);
    state.ensureCancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;
  }
  function ensure(urgent = false): void {
    if (state.removed || isStale()) {
      state.observer?.();
      state.settingsObserver?.();
      return;
    }
    const hasUserMenu = Boolean(document.querySelector('.user-menu'));
    const userMenuChanged = hasUserMenu !== lastHadUserMenu;
    const isCritical = urgent
      || lastEnsureAt === 0
      || userMenuChanged
      || Boolean(state.settingsDialog?.isConnected)
      || Boolean(state.officialPluginsTabPending)
      || Boolean(document.querySelector('.settings-dialog, [role="dialog"] .settings-region'));
    if (isCritical) {
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      scheduleEnsureFrame();
      return;
    }
    const elapsed = Date.now() - lastEnsureAt;
    if (elapsed >= ENSURE_THROTTLE_MS) {
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      scheduleEnsureFrame();
      return;
    }
    if (state.ensureFrame !== null || ensureThrottleTimer !== null) return;
    ensureThrottleTimer = setTimeout(() => {
      ensureThrottleTimer = null;
      if (state.removed || isStale()) return;
      scheduleEnsureFrame();
    }, ENSURE_THROTTLE_MS - elapsed);
  }
  function scheduleThinkingCheck(): void {
    if (state.removed || isStale() || thinkingCheckTimer !== null) return;
    thinkingCheckTimer = setTimeout(() => {
      thinkingCheckTimer = null;
      if (state.removed || isStale()) return;
      pluginHooks.triggerSlotIfAvailable('thinking');
      state.plugins?.syncSlots?.();
    }, ENSURE_THROTTLE_MS);
  }
  function runEnsure(): void {
    if (state.removed || isStale()) {
      state.observer?.();
      state.settingsObserver?.();
      return;
    }
    lastEnsureAt = Date.now();
    lastHadUserMenu = Boolean(document.querySelector('.user-menu'));
    syncNativeEntries();
  }

  function syncActiveSessionWatch(targetId: string): Promise<void> {
    watchChain = watchChain.then(async () => {
      try {
        // Plugin reconciliation also requests this host watch. Empty targets
        // still release an old subscription and never affect SDK watches.
        const next = nativeHud || state.removed || !shouldWatchActiveSession(state) ? '' : (targetId || '');
        const prev = state.watchedSession || '';
        if (next === prev && (!next || sessionViewUnsubscribe !== null)) return;
        if (prev || (!next && (observedSessionId || sessionViewUnsubscribe))) {
          state.watchedSession = '';
          resetProbeObservation(true);
          if (prev) await transport.request('session.unwatch', { id: prev }).catch(() => {});
        }
        if (next && !state.removed && shouldWatchActiveSession(state)) {
          observedSessionId = next;
          observedSessionView = null;
          userExpandedTurns.clear();
          if (options.surface === 'host' && !state.safeMode) {
            sessionViewUnsubscribe = state.channel.subscribe?.(`session:${next}`, payload => {
              if (state.removed || state.safeMode || observedSessionId !== next) return;
              if (payload && typeof payload === 'object') {
                applyObservedSessionView(next, payload as SessionView);
              }
            }) ?? null;
          }
          const result = await transport.request('session.watch', { id: next });
          if (result?.watching === false) {
            state.watchedSession = '';
            sessionViewUnsubscribe?.();
            sessionViewUnsubscribe = null;
            if (result?.view && !state.removed && !state.safeMode && observedSessionId === next) {
              applyObservedSessionView(next, result.view as SessionView);
            } else {
              resetProbeObservation();
            }
          } else if (state.removed || !shouldWatchActiveSession(state)) {
            resetProbeObservation();
            await transport.request('session.unwatch', { id: next }).catch(() => {});
            state.watchedSession = '';
          } else {
            state.watchedSession = next;
            if (result?.view) applyObservedSessionView(next, result.view as SessionView);
          }
        }
      } catch (error) {
        resetProbeObservation();
        contractDegraded('官方会话实时订阅', error);
      }
    });
    return watchChain;
  }
  function unwatchActiveSession(): Promise<void> {
    return syncActiveSessionWatch('');
  }

  function publishNativeUI(): NativePublishedUI {
    const ui: NativePublishedUI = {
      mainBridgeCore: options.coreURL || '',
      bundleHash: options.bundleHash || '',
      remove: () => {
        if (installCtrl.seq === mySeq) installCtrl.seq += 1;
        return state.remove!();
      },
      mountSessions: extraIds => mountSessions(extraIds),
      pickSession: exclude => pickSession(exclude),
      openOfficial: id => openOfficial(id),
      activateSession: id => activateSession(id),
      openSettings: tab => openSettings(tab),
      invokeEntry: action => invokeEntryPlan(action),
      contracts: () => (state.contracts?.probes || []).map((item: DOMContractProbe) => ({ ...item })),
      get plugins() {
        const runtime = state.plugins;
        if (!runtime) return null;
        return { stats: () => runtime.stats?.(), eventLoops: () => runtime.eventLoops?.() };
      },
      get sidebarRefs() { return state.sidebarRefs; },
      get sidebarCollapsed() { return state.sidebarCollapsed; },
    };
    if (freeze) freeze(ui);
    publishedUI = ui;
    window.__ekdNativeUI = ui;
    return ui;
  }

  function createRemove(): () => Promise<void> {
    let removePromise: Promise<void> | null = null;
    return () => (removePromise ??= (async () => {
      if (state.removed) return;
      state.removed = true;
      clearTimeout(chatRecheck);
      if (state.ensureFrame !== null) {
        state.ensureCancel?.(state.ensureFrame);
        state.ensureFrame = null;
      }
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      if (thinkingCheckTimer !== null) {
        clearTimeout(thinkingCheckTimer);
        thinkingCheckTimer = null;
      }
      window.removeEventListener('ekd:settings-slot-fallback-ready', syncSettingsFallback);
      state.observer?.();
      state.settingsObserver?.();
      state.settingsObserver = null;
      sessionViewUnsubscribe?.();
      sessionViewUnsubscribe = null;
      stopProbeObserver();
      observedSessionId = '';
      observedSessionView = null;
      userExpandedTurns.clear();
      reconcileProbesNow();
      state.unsubscribeSession?.();
      state.unsubscribeConfig?.();
      state.unsubscribeAccounts?.();
      state.unsubscribeSchedule?.();
      state.unsubscribeFeatures?.();
      state.unsubscribePlugins?.();
      disposeUpdateSurface();
      state.channel?.close();
      if (onConfigSaved) window.removeEventListener('ekd:config-saved', onConfigSaved);
      if (onAccountSwitched) window.removeEventListener('ekd:account-switched', onAccountSwitched);
      for (const node of document.querySelectorAll('[data-ekd-update-pill],[data-ekd-update-popover],[data-ekd-plugins-tab],[data-ekd-settings-tab],[data-ekd-official-section]')) node.remove();
      if (pluginRefresh) {
        document.removeEventListener('visibilitychange', pluginRefresh);
        window.removeEventListener('focus', pluginRefresh);
      }
      pluginHooks.disposePluginHost();
      if (nativeTabClick) document.removeEventListener('click', nativeTabClick, true);
      if (sidebarResetClick) document.removeEventListener('click', sidebarResetClick, true);
      if (settingsTabClick) document.removeEventListener('click', settingsTabClick, true);
      if (settingsScroll) document.removeEventListener('scroll', settingsScroll, true);
      clearTimeout(state.settingsScrollTimer ?? undefined);
      clearTimeout(state.contractReportTimer ?? undefined);
      state.contractReportTimer = null;
      state.picker?.close();
      extensions.dispose();
      deactivateSettings();
      detachSettings();
      closeSessions();
      for (const handle of [...state.handles]) unmountHandle(handle);
      state.entryMount?.dispose();
      state.entryMount = null;
      state.pluginSidebarNav.clear();
      lastOverlayPayload = '';
      syncOverlayEntries([]);
      state.providerEnhance?.remove();
      state.providerEnhance = null;
      nativeStyle.remove();
      state.kitStyles?.dispose?.();
      state.kitStyles = null;
      document.head?.querySelector?.('style[data-ekd-kit-styles]')?.remove?.();
      URL.revokeObjectURL(moduleURL);
      if ((publishedUI && window.__ekdNativeUI === publishedUI) || window.__ekdNativeUI === pendingUI) delete window.__ekdNativeUI;
      if (!nativeHud || state.watchedSession) {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([unwatchActiveSession(), new Promise(resolve => { timeout = setTimeout(resolve, 250); })]);
        } finally {
          clearTimeout(timeout);
        }
      }
    })());
  }

  return {
    contractDegraded,
    probe,
    piniaStore,
    activeSession,
    makeHost,
    mount,
    unmountHandle,
    contain,
    listen,
    panel,
    panelBody,
    panelContract,
    acquireSidebarCollapse: acquireSidebarCollapseBound,
    closeSessions,
    mountSessions,
    pickSession,
    openOfficial,
    activateSession,
    openSettings,
    deactivateSettings,
    detachSettings,
    applyFeatures,
    refreshFeatures,
    applyUpdateStatus,
    applyPluginUpdates,
    disposeUpdateSurface,
    syncNativeEntries,
    removeEntry,
    ensure,
    scheduleThinkingCheck,
    runEnsure,
    publishNativeUI,
    syncActiveSessionWatch,
    unwatchActiveSession,
    pluginSlots,
    resolveSettingsSlotTarget: (section, evaluation) => resolveHostSettingsSlotTarget(state, module, section, evaluation, document),
    refreshOfficialAuth,
    setListeners(listeners) {
      if (listeners.nativeTabClick !== undefined) nativeTabClick = listeners.nativeTabClick;
      if (listeners.sidebarResetClick !== undefined) sidebarResetClick = listeners.sidebarResetClick;
      if (listeners.settingsTabClick !== undefined) settingsTabClick = listeners.settingsTabClick;
      if (listeners.settingsScroll !== undefined) settingsScroll = listeners.settingsScroll;
      if (listeners.onConfigSaved !== undefined) onConfigSaved = listeners.onConfigSaved;
      if (listeners.onAccountSwitched !== undefined) onAccountSwitched = listeners.onAccountSwitched;
      if (listeners.pluginRefresh !== undefined) pluginRefresh = listeners.pluginRefresh;
      if (listeners.refreshPluginUpdates !== undefined) refreshPluginUpdates = listeners.refreshPluginUpdates;
    },
    createRemove,
  };
}
