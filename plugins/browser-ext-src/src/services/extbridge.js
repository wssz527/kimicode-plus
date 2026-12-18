import { requestWithTimeout as callExtBridge } from "../../../build/shared/request.js";
export { callExtBridge };

const ERROR_MESSAGES = {
  sysproxy_read_failed: "读取系统分流设置失败，请检查网络服务后重试。",
  sysproxy_busy: "另一项系统分流操作正在进行，请在它完成后重试。",
  sysproxy_owner_changed: "系统分流已由另一款应用接管。已保留当前设置，请刷新后再点击切回。",
  ext_bridge_rollback_failed: "设置保存失败且未能完整恢复，请核对监听端口和系统分流。",
  cert_install_cancelled: "你已取消系统证书安装授权。",
  cert_install_failed: "安装本机专用证书失败，请重试或检查系统权限。",
  cert_uninstall_cancelled: "你已取消卸载系统证书。",
  cert_uninstall_failed: "卸载本机专用证书失败，请重试。",
  cert_trust_unsupported_platform: "当前系统不支持自动安装根证书，请手动信任本机证书。",
  cert_not_trusted: "本机专用证书尚未受系统信任，请先完成证书安装。",
  sysproxy_apply_cancelled: "你已取消系统分流（PAC）配置授权。",
  sysproxy_apply_failed: "配置系统自动分流失败，请检查网络设置或改用手动分流规则。",
  sysproxy_restore_cancelled: "你已取消还原系统分流授权。",
  sysproxy_restore_failed: "还原系统自动分流失败，请在系统网络设置中手动关闭自动代理配置。",
  sysproxy_conflict_pac: "检测到系统正在使用其他自动代理脚本（PAC），为免覆盖未自动替换；请在「高级与手动分流」查看手动规则。",
  sysproxy_no_network_service: "未找到活跃的系统网络接口，请确认已联网后重试。",
  sysproxy_unsupported_platform: "当前系统不支持自动写入系统 PAC，请使用「高级与手动分流」中的地址手动配置。",
  ext_bridge_port_in_use: "监听端口已被占用，请在「高级与手动分流」中更换其他端口（如 28768）。",
  invalid_ext_bridge_port: "监听端口必须在 1024–65535 之间。",
  ext_bridge_not_running: "扩展桥接服务尚未启动，请先开启接入。",
  ext_bridge_unavailable: "浏览器扩展桥接引擎尚未就绪，请重启 KimiCode+ 核心后重试。",
  SAFE_MODE: "当前处于安全模式，已暂停浏览器扩展桥接操作。",
};

export function formatExtBridgeError(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  const raw = typeof cause === "string"
    ? cause.trim()
    : (typeof cause?.message === "string" && cause.message.trim())
      || (typeof cause?.code === "string" && cause.code.trim())
      || String(cause);
  if (ERROR_MESSAGES[raw]) return ERROR_MESSAGES[raw];
  for (const [code, text] of Object.entries(ERROR_MESSAGES)) {
    if (raw.includes(code)) return text;
  }
  return raw || "操作失败，请稍后重试。";
}

export function cleanModelDisplayName(model) {
  if (!model) return "";
  let name = String(model.displayName || model.id || "").trim();
  const slash = name.indexOf("/");
  if (slash > 0 && slash < name.length - 1 && !/\s/.test(name.slice(0, slash))) {
    name = name.slice(slash + 1).trim();
  }
  return name || String(model.id || "");
}
