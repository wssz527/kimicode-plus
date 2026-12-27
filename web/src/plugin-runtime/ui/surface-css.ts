export const PLUGIN_SURFACE_CSS = `
.ekdp-p-root { color:var(--ekdp-text); font:var(--ekdp-text-sm)/1.5 var(--ekdp-font-ui); min-width:0 }
.ekdp-p-card { padding:var(--ekdp-space-3); background:var(--ekdp-surface); border:1px solid transparent; border-radius:var(--radius-xl,16px); min-width:0 }
.ekdp-p-row,.ekdp-p-col,.ekdp-p-wrap,.ekdp-p-between,.ekdp-p-tabs { display:flex; gap:var(--ekdp-space-2); min-width:0 }
.ekdp-p-row,.ekdp-p-between { align-items:center }
.ekdp-p-col { flex-direction:column }
.ekdp-p-wrap { flex-wrap:wrap }
.ekdp-p-tabs { flex-wrap:nowrap; overflow-x:auto }
.ekdp-p-between { justify-content:space-between }
.ekdp-p-muted { color:var(--ekdp-text-muted) }
.ekdp-p-mono { font-family:var(--ekdp-font-mono); font-variant-numeric:tabular-nums }
.ekdp-p-title { margin:0; font-size:var(--ekdp-text-md); font-weight:600 }
.ekdp-p-btn,.ekdp-p-tab,.ekdp-p-input,.ekdp-p-select,.ekdp-p-textarea { box-sizing:border-box; min-width:0; border:1px solid var(--color-line-strong,var(--ekdp-border)); border-radius:var(--ekdp-radius-md); background:transparent; color:var(--ekdp-text); font:inherit }
.ekdp-p-btn,.ekdp-p-tab { display:inline-flex; align-items:center; justify-content:center; gap:var(--ekdp-space-1); min-height:32px; padding:0 10px; border-color:transparent; border-radius:var(--radius-button,10px); background:var(--ekdp-hover); font-size:var(--ekdp-text-md); font-weight:500; line-height:1; white-space:nowrap; flex-shrink:0; cursor:pointer; transition:background-color .12s ease,border-color .12s ease,color .12s ease,opacity .12s ease }
.ekdp-p-btn:hover:not(:disabled),.ekdp-p-tab:where(:not(.is-active,[aria-selected="true"])):hover:not(:disabled) { background:var(--ekdp-active); border-color:transparent }
.ekdp-p-btn:active:not(:disabled),.ekdp-p-tab:active:not(:disabled) { background:var(--ekdp-active) }
.ekdp-p-btn:disabled,.ekdp-p-tab:disabled { opacity:.55; cursor:default }
.ekdp-p-btn-primary,.ekdp-p-btn-primary:hover:not(:disabled) { border-color:transparent; background:var(--ekdp-accent); color:var(--color-text-on-accent,#fff) }
.ekdp-p-btn-primary:hover:not(:disabled),.ekdp-p-btn-danger:hover:not(:disabled) { filter:brightness(.94) }
.ekdp-p-btn-danger,.ekdp-p-btn-danger:hover:not(:disabled) { border-color:color-mix(in srgb,var(--ekdp-danger) 42%,transparent); background:color-mix(in srgb,var(--ekdp-danger) 12%,transparent); color:var(--ekdp-danger) }
.ekdp-p-btn-ghost,.ekdp-p-tab { border-color:transparent; background:transparent }
.ekdp-p-btn-sm { min-height:26px; padding:2px 8px; border-radius:var(--ekdp-radius-md); font-size:var(--ekdp-text-xs) }
.ekdp-p-input,.ekdp-p-select,.ekdp-p-textarea { min-height:32px; padding:5px 10px; max-width:100% }
select:is(.ekdp-p-select,.ekdp-kit-select,.ekdp-select):not([multiple]):not([size]) {
  appearance:none; padding-right:30px; cursor:pointer;
  background-image:linear-gradient(45deg, transparent 45%, var(--ekdp-text-muted) 45% 65%, transparent 65%),linear-gradient(-45deg, transparent 45%, var(--ekdp-text-muted) 45% 65%, transparent 65%);
  background-size:6px 6px; background-position:right 15px center,right 10px center; background-repeat:no-repeat;
}
select:is(.ekdp-p-select,.ekdp-kit-select,.ekdp-select) option { color:var(--ekdp-text); background:var(--ekdp-surface) }
select:is(.ekdp-p-select,.ekdp-kit-select,.ekdp-select):disabled { cursor:not-allowed }
@media (forced-colors:active) {
  select:is(.ekdp-p-select,.ekdp-kit-select,.ekdp-select):not([multiple]):not([size]) { appearance:auto; background-image:none }
}
.ekdp-kit-switch {
  position: relative;
  flex: none;
  width: 32px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ekdp-text) 17%, transparent);
  cursor: pointer;
}

.ekdp-kit-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
}

.ekdp-kit-switch.is-checked {
  border-color: transparent;
  background: var(--ekdp-accent);
}

.ekdp-kit-switch.is-checked .ekdp-kit-switch-thumb {
  transform: translateX(14px);
  background: #ffffff;
}

input.ekdp-p-switch[type="checkbox"] {
  appearance:none; position:relative; flex:none; box-sizing:border-box; width:32px; height:18px;
  min-width:32px; min-height:18px; margin:0; padding:0; border:0; border-radius:var(--radius-full,999px);
  background:color-mix(in srgb,var(--ekdp-text) 17%,transparent); cursor:pointer; vertical-align:middle;
}
input.ekdp-p-switch::after {
  content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%;
  background:#fff; box-shadow:var(--ekdp-shadow-sm);
}
input.ekdp-p-switch:checked { background:var(--ekdp-accent) }
input.ekdp-p-switch:checked::after { transform:translateX(14px) }
input.ekdp-p-switch:focus-visible { outline:2px solid var(--ekdp-accent); outline-offset:2px }
input.ekdp-p-switch:disabled { opacity:.5; cursor:not-allowed }
@media (prefers-reduced-motion:no-preference) {
  .ekdp-kit-switch { transition:background-color .14s ease }
  .ekdp-kit-switch-thumb, input.ekdp-p-switch::after { transition:transform .14s ease }
}
@media (forced-colors:active) {
  input.ekdp-p-switch[type="checkbox"] { appearance:auto }
  input.ekdp-p-switch::after { content:none }
}
.ekdp-p-textarea { min-height:72px; resize:vertical }
.ekdp-p-input:focus-visible,.ekdp-p-select:focus-visible,.ekdp-p-textarea:focus-visible,.ekdp-p-btn:focus-visible,.ekdp-p-tab:focus-visible { outline:2px solid var(--ekdp-accent); outline-offset:1px }
.ekdp-p-tab.is-active { background:var(--color-surface-raised,var(--ekdp-active)); color:var(--ekdp-text) }
.ekdp-p-badge,.ekdp-p-banner { --ekdp-p-tone:var(--ekdp-text-secondary); color:var(--ekdp-p-tone); background:color-mix(in srgb,var(--ekdp-p-tone) 10%,transparent) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="info"] { --ekdp-p-tone:var(--ekdp-accent) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="success"] { --ekdp-p-tone:var(--ekdp-success) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="warning"] { --ekdp-p-tone:var(--ekdp-warning) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="danger"] { --ekdp-p-tone:var(--ekdp-danger) }
.ekdp-p-badge { display:inline-flex; align-items:center; padding:1px 7px; border-radius:999px; font-size:var(--ekdp-text-xs) }
.ekdp-p-banner { padding:var(--ekdp-space-2) var(--ekdp-space-3); border-radius:var(--ekdp-radius-md) }
.ekdp-p-empty { padding:var(--ekdp-space-4); text-align:center; color:var(--ekdp-text-muted) }
`;
