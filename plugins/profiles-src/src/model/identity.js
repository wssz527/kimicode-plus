export const PLUGIN_ID = "kimicode-plus.profiles";
export const ENTRY_ID = "profiles-panel";
export const COMMAND_OPEN = "kimicode-plus.profiles.open";
export const COMMAND_CAPTURE = "kimicode-plus.profiles.captureCurrent";


export const SYNC_EVENT = "ekdp-ac:state-changed";
export const OFFICIAL_CONFIG_EVENT = "ekd:official-config-changed";
export const ACTIVE_SESSION_EVENT = "ekd:active-session";

let uidSeq = 0;

export function nextId(prefix = "pf") {
  uidSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidSeq.toString(36)}`;
}
