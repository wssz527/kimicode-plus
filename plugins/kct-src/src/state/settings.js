import { AUTO, resolveTarget } from "../model/language.js";

const SETTINGS_KEY = "settings.v1";
const PROVIDERS = ["bing", "google", "custom"];
const CREDENTIAL = "translator";
const PROVIDER_LABELS = { bing: "Bing 翻译", google: "Google 翻译", custom: "自定义服务" };
const DEFAULTS = {
  targetLanguage: AUTO,
  provider: "bing",
  autoTranslate: true,
  customEndpoint: "",
  customModel: "",
  useCredential: true,
};
// 译文取决于哪个服务、哪种语言，以及自定义端点和模型；自动翻译与凭据开关
// 只影响是否/如何请求，不改变已显示译文的内容。
function translationSignature(settings) {
  const provider = settings.provider;
  const scope = provider === "custom"
    ? `${String(settings.customEndpoint || "").trim()}\u0000${String(settings.customModel || "").trim()}`
    : "";
  return `${provider}\u0000${resolveTarget(settings)}\u0000${scope}`;
}
function messageOf(error) {
  const text = String(error?.message || error || "");
  return text.length > 200 ? text.slice(0, 200) + "…" : text;
}

export { SETTINGS_KEY, PROVIDERS, PROVIDER_LABELS, CREDENTIAL, DEFAULTS, translationSignature, messageOf };
