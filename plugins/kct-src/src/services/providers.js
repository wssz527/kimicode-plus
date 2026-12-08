import { targetFor } from "../model/language.js";
import { messageOf } from "../state/settings.js";

const LOCAL_ENDPOINT_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);
async function translateGoogle(ctx, text, lang) {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", "auto");
  url.searchParams.set("tl", targetFor("google", lang));
  url.searchParams.set("dt", "t");
  const response = await request(ctx, url.href, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ q: text }).toString(),
  });
  const first = Array.isArray(response) ? response[0] : null;
  if (!Array.isArray(first) || first.length === 0) throw new Error("google bad shape");
  return [first.map(segment => (Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : "")).join("")];
}

async function translateBing(ctx, texts, lang) {
  const url = new URL("https://edge.microsoft.com/translate/translatetext");
  url.searchParams.set("to", targetFor("bing", lang));
  url.searchParams.set("isEnterpriseClient", "false");
  const payload = await request(ctx, url.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(texts),
  });
  if (!Array.isArray(payload) || payload.length !== texts.length) throw new Error("bing bad shape");
  return payload.map(item => {
    const translated = item?.translations?.[0]?.text;
    return typeof translated === "string" && translated.trim() ? translated : null;
  });
}

async function translateCustom(ctx, texts, lang, settings) {
  const numbered = texts.length > 1;
  const text = numbered ? texts.map((item, i) => `${i + 1}. ${item}`).join("\n") : texts[0];
  const endpoint = customEndpoint(settings);
  if (!endpoint) throw new Error("自定义端点未设置");
  const headers = { "content-type": "application/json" };
  const init = {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: settings.customModel || undefined,
      messages: [
        {
          role: "system",
          content:
            `You are a translation engine. Translate the user's text into ${lang}. ` +
            "Preserve line breaks, Markdown and code exactly. Output only the translation." +
            (numbered ? " Keep each numbered item and its number, starting each item on a new line." : ""),
        },
        { role: "user", content: text },
      ],
      temperature: 0,
    }),
  };
  if (settings.useCredential) {
    // 明文只在核心进程内注入，插件看不到，也写不进缓存或日志。
    init.credential = "translator";
    init.credentialHeader = "Authorization";
    init.credentialPrefix = "Bearer ";
  }
  const payload = await request(ctx, endpoint, init);
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content === "") throw new Error("custom bad shape");
  if (!numbered) return [content];
  const lines = [...content.matchAll(/^(\d+)\.[ \t]+/gm)];
  if (lines.length !== texts.length || content.slice(0, lines[0]?.index).trim() ||
    lines.some((line, i) => Number(line[1]) !== i + 1)) return texts.map(() => null);
  const results = lines.map((line, i) =>
    content.slice(line.index + line[0].length, lines[i + 1]?.index ?? content.length).trim());
  return results.every(Boolean) ? results : texts.map(() => null);
}

function customEndpoint(settings) {
  const raw = String(settings.customEndpoint || "").trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.username || url.password || url.hash) return "";
  // 远程端点由清单的 net:https 授权（只允许 TLS）；本机服务用清单列出的字面目标。
  if (url.protocol === "https:") return url.href;
  if (url.protocol === "http:" && LOCAL_ENDPOINT_HOSTS.has(url.hostname)) return url.href;
  return "";
}

async function request(ctx, url, init) {
  let response;
  try {
    response = await ctx.net.fetch(url, init);
  } catch (error) {
    // 核心的错误信息说明了拒绝原因（DNS、代理、能力、凭据……），换掉它会让
    // 用户只能看到“失败”而无法判断该改哪里。
    throw Object.assign(new Error(messageOf(error) || "网络请求失败"), {
      status: Number(error?.status) || 0,
      cause: error,
    });
  }
  if (response.status < 200 || response.status >= 300) {
    const error = Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    const retryAfter = response.headers?.["retry-after"] ?? response.headers?.["Retry-After"];
    if (retryAfter) {
      const seconds = Number(retryAfter);
      error.retryAfterMs = Number.isFinite(seconds) ? seconds * 1000 : Math.max(0, Date.parse(retryAfter) - Date.now());
    }
    if (response.status === 429 && !Number.isFinite(error.retryAfterMs)) error.retryAfterMs = 60000;
    throw error;
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw Object.assign(new Error("响应不是 JSON"), { status: 0 });
  }
}
// 状态药丸只放得下一句短话；完整原因在 title 里。分类覆盖用户最常遇到的失败：
// 限流、被拒绝、服务错误、DNS、代理/连接与超时。
export function describeDestination(settings) {
  const endpoint = settings.provider === "custom" ? customEndpoint(settings)
    : settings.provider === "google" ? "https://translate.googleapis.com/translate_a/single"
      : "https://edge.microsoft.com/translate/translatetext";
  if (!endpoint) return "尚未配置自定义端点，翻译已暂停。";
  const address = new URL(endpoint);
  const local = LOCAL_ENDPOINT_HOSTS.has(address.hostname);
  const query = address.search ? "（含已配置的查询参数）" : "";
  return `${local ? "本机服务" : "外发至"} ${address.origin}${address.pathname}${query} · 仅发送需要翻译的思考文本，代码和链接保留在本机。`;
}

function errorBrief(error) {
  const status = Number(error?.status) || 0;
  const text = String(error?.message || error || "").trim();
  if (error?.code === "CODE_VALIDATION" || /代码校验失败/.test(text)) return "代码校验失败";
  if (status === 429) return "请求过多";
  if (status === 401 || status === 403 || status === 423 || /凭据|密钥/.test(text)) return "无权限或凭据被拒绝";
  if (status >= 500) return `服务返回 ${status}`;
  if (status >= 400) return `HTTP ${status}`;
  if (/无法解析|no such host|lookup|dns/i.test(text)) return "DNS 解析失败";
  if (/proxy|代理|tunnel|connect/i.test(text)) return "连接失败";
  if (/超时|timeout|deadline/i.test(text)) return "请求超时";
  if (!text) return "网络请求失败";
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

export { translateGoogle, translateBing, translateCustom, customEndpoint, errorBrief };
