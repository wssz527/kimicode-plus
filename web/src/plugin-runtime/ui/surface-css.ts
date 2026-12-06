export const PLUGIN_SURFACE_CSS = `
.ekdp-p-root { color:var(--ekdp-text); font:var(--ekdp-text-sm)/1.5 var(--ekdp-font-ui); min-width:0 }
.ekdp-p-card { padding:var(--ekdp-space-3); background:var(--ekdp-surface); border:1px solid var(--ekdp-line); border-radius:var(--ekdp-radius-lg); min-width:0 }
.ekdp-p-row,.ekdp-p-col,.ekdp-p-wrap,.ekdp-p-between,.ekdp-p-tabs { display:flex; gap:var(--ekdp-space-2); min-width:0 }
.ekdp-p-row,.ekdp-p-between { align-items:center }
.ekdp-p-col { flex-direction:column }
.ekdp-p-wrap { flex-wrap:wrap }
.ekdp-p-tabs { flex-wrap:nowrap; overflow-x:auto }
.ekdp-p-between { justify-content:space-between }
.ekdp-p-muted { color:var(--ekdp-text-muted) }
.ekdp-p-mono { font-family:var(--ekdp-font-mono); font-variant-numeric:tabular-nums }
.ekdp-p-title { margin:0; font-size:var(--ekdp-text-md); font-weight:600 }
.ekdp-p-btn,.ekdp-p-tab,.ekdp-p-input,.ekdp-p-select,.ekdp-p-textarea { box-sizing:border-box; min-width:0; border:1px solid var(--ekdp-border); border-radius:var(--ekdp-radius-sm); background:var(--ekdp-surface); color:var(--ekdp-text); font:inherit }
.ekdp-p-btn,.ekdp-p-tab { display:inline-flex; align-items:center; justify-content:center; gap:var(--ekdp-space-1); min-height:28px; padding:0 10px; font-weight:500; line-height:1; white-space:nowrap; flex-shrink:0; cursor:pointer; transition:background-color .12s ease,border-color .12s ease,color .12s ease,opacity .12s ease }
.ekdp-p-btn:hover:not(:disabled),.ekdp-p-tab:hover:not(:disabled) { background:var(--ekdp-hover); border-color:color-mix(in srgb,var(--ekdp-text) 22%,transparent) }
.ekdp-p-btn:active:not(:disabled),.ekdp-p-tab:active:not(:disabled) { background:var(--ekdp-active) }
.ekdp-p-btn:disabled,.ekdp-p-tab:disabled { opacity:.55; cursor:default }
.ekdp-p-btn-primary,.ekdp-p-btn-primary:hover:not(:disabled) { border-color:transparent; background:var(--ekdp-accent); color:#fff }
.ekdp-p-btn-primary:hover:not(:disabled),.ekdp-p-btn-danger:hover:not(:disabled) { filter:brightness(.94) }
.ekdp-p-btn-danger,.ekdp-p-btn-danger:hover:not(:disabled) { border-color:color-mix(in srgb,var(--ekdp-danger) 42%,transparent); background:color-mix(in srgb,var(--ekdp-danger) 12%,transparent); color:var(--ekdp-danger) }
.ekdp-p-btn-ghost,.ekdp-p-tab { border-color:transparent; background:transparent }
.ekdp-p-btn-sm { min-height:24px; padding:2px 7px; font-size:var(--ekdp-text-xs) }
.ekdp-p-input,.ekdp-p-select,.ekdp-p-textarea { min-height:30px; padding:4px 8px; max-width:100% }
.ekdp-p-textarea { min-height:72px; resize:vertical }
.ekdp-p-input:focus-visible,.ekdp-p-select:focus-visible,.ekdp-p-textarea:focus-visible,.ekdp-p-btn:focus-visible,.ekdp-p-tab:focus-visible { outline:2px solid var(--ekdp-accent); outline-offset:1px }
.ekdp-p-tab.is-active { background:color-mix(in srgb,var(--ekdp-accent) 12%,transparent); color:var(--ekdp-accent) }
.ekdp-p-badge,.ekdp-p-banner { --ekdp-p-tone:var(--ekdp-text-secondary); color:var(--ekdp-p-tone); background:color-mix(in srgb,var(--ekdp-p-tone) 10%,transparent) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="info"] { --ekdp-p-tone:var(--ekdp-accent) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="success"] { --ekdp-p-tone:var(--ekdp-success) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="warning"] { --ekdp-p-tone:var(--ekdp-warning) }
:is(.ekdp-p-badge,.ekdp-p-banner)[data-tone="danger"] { --ekdp-p-tone:var(--ekdp-danger) }
.ekdp-p-badge { display:inline-flex; align-items:center; padding:1px 7px; border-radius:999px; font-size:var(--ekdp-text-xs) }
.ekdp-p-banner { padding:var(--ekdp-space-2) var(--ekdp-space-3); border-radius:var(--ekdp-radius-md) }
.ekdp-p-empty { padding:var(--ekdp-space-4); text-align:center; color:var(--ekdp-text-muted) }
`;
