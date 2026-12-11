import { createElement, Fragment, memo, useEffect, useRef, useState, type ReactNode } from "react";
import { BRIDGE_RECONNECT_TEXT, isBridgeCredentialError } from "../../api";
import type { NativeMessage, NativeToolCall, NativeTurnOrigin } from "../../native";
import { Icon } from "../Icon";
import { Badge, Spinner } from "../ui";

export { BRIDGE_RECONNECT_TEXT, isBridgeCredentialError } from "../../api";

export function errorText(error: unknown): string {
  if (isBridgeCredentialError(error)) return BRIDGE_RECONNECT_TEXT;
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "操作没有完成，请稍后重试。";
}

export function fmtClock(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function statusTone(status: string): "neutral" | "success" | "warn" | "danger" | "info" {
  switch (status) {
    case "running":
    case "busy":
      return "info";
    case "idle":
    case "done":
    case "ready":
      return "success";
    case "quota":
    case "waiting":
      return "warn";
    case "error":
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

const STATUS_LABEL: Record<string, string> = {
  idle: "空闲",
  running: "生成中",
  quota: "额度用尽",
  error: "出错",
  ready: "就绪",
  waiting: "等待恢复",
  suspended: "已挂起",
  busy: "执行中",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

export function RunBadge({ status }: { status: string }) {
  return (
    <Badge tone={statusTone(status)}>
      {status === "running" ? <Spinner size={9} /> : null}
      {statusLabel(status)}
    </Badge>
  );
}

export function ClockBadge({ children }: { children: ReactNode }) {
  return <span className="wb-clock">{children}</span>;
}

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * Markdown can carry `javascript:` and other schemes; a message from a model or
 * a tool must not turn that into a live link in the workbench. Only an explicit
 * http/https/mailto URL survives: a protocol-relative `//host` or a bare
 * relative path is refused too, because both resolve against whatever origin
 * the workbench happens to run on.
 */
export function safeHref(href?: string): string | null {
  if (!href) return null;
  const raw = href.trim();
  if (!raw || raw.startsWith("//")) return null;
  // The scheme is what authorizes the link, so it is read directly instead of
  // through URL: a relative path has no scheme and must stay text.
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(raw);
  if (!match?.[1]) return null;
  const protocol = `${match[1].toLowerCase()}:`;
  return SAFE_LINK_PROTOCOLS.has(protocol) ? raw : null;
}

const inlineOpening = /[\\`\[!*_~<&]|https?:\/\/|www\.|(?<![\w.+-])[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi;
const emphasisOpening = /^(\*{1,3}|_{1,3}|~~?)(?=\S)/;
const namedEntities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function markdownLink(key: number, href: string, children: ReactNode) {
  const safe = safeHref(href);
  return safe
    ? <a key={key} href={safe} target="_blank" rel="noopener noreferrer">{children}</a>
    : <span key={key} className="wb-link-blocked" title={href ? `已拦截不安全的链接协议：${href}` : undefined}>{children}</span>;
}

function closingDelimiter(text: string, start: number, open: string, close: string): number {
  let nesting = 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === open) nesting++;
    else if (text[i] === close && --nesting === 0) return i;
  }
  return -1;
}

function inlineMarkdown(text: string, depth = 0, allowLinks = true): ReactNode {
  if (depth >= 16) return text;
  const children: ReactNode[] = [];
  let start = 0;
  let plain = 0;
  const openings = new RegExp(inlineOpening.source, inlineOpening.flags);
  while (start < text.length) {
    openings.lastIndex = start;
    const match = openings.exec(text);
    if (!match) break;
    const at = match.index;
    const token = match[0];
    let end = at + token.length;
    let node: ReactNode;
    if (token === "\\" && /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~\n]/.test(text[end] ?? "")) {
      node = text[end] === "\n" ? <br key={at} /> : text[end];
      end++;
    } else if (token === "`") {
      const mark = /^`+/.exec(text.slice(at))![0];
      const close = new RegExp(`(?<!\x60)${mark}(?!\x60)`, "g");
      close.lastIndex = at + mark.length;
      const pair = close.exec(text);
      end = at + mark.length;
      if (pair) {
        let value = text.slice(end, pair.index).replace(/\n/g, " ");
        if (value.startsWith(" ") && value.endsWith(" ") && /\S/.test(value)) value = value.slice(1, -1);
        node = <code key={at}>{value}</code>;
        end = pair.index + mark.length;
      }
    } else if (token === "[" || (token === "!" && text[end] === "[")) {
      const image = token === "!";
      const labelStart = end + Number(image);
      const labelEnd = closingDelimiter(text, labelStart, "[", "]");
      if ((allowLinks || image) && labelEnd >= 0 && text[labelEnd + 1] === "(") {
        const hrefStart = labelEnd + 2;
        const hrefEnd = closingDelimiter(text, hrefStart, "(", ")");
        if (hrefEnd >= 0) {
          const label = text.slice(labelStart, labelEnd);
          const raw = text.slice(hrefStart, hrefEnd).trim();
          const href = /^(?:<([^<>]*)>|(\S*?))(?:\s+["'][\s\S]*["'])?$/.exec(raw);
          if (href) {
            node = image ? <span key={at}>{label || "图片"}</span>
              : markdownLink(at, href[1] ?? href[2]!, inlineMarkdown(label, depth + 1, false));
            end = hrefEnd + 1;
          }
        }
      }
    } else if (token === "*" || token === "_" || token === "~") {
      const mark = emphasisOpening.exec(text.slice(at))?.[0];
      if (mark && !(token === "_" && /\w/.test(text[at - 1] ?? ""))) {
        const close = new RegExp(`(?<![\\\\\\s])${mark.replace(/\*/g, "\\*")}(?!${token === "_" ? "[\\w_]" : `\\${token}`})`, "g");
        close.lastIndex = at + mark.length;
        const pair = close.exec(text);
        if (pair) {
          const content = inlineMarkdown(text.slice(at + mark.length, pair.index), depth + 1, allowLinks);
          node = token === "~" ? <del key={at}>{content}</del>
            : mark.length === 3 ? <em key={at}><strong>{content}</strong></em>
            : mark.length === 2 ? <strong key={at}>{content}</strong> : <em key={at}>{content}</em>;
          end = pair.index + mark.length;
        }
      }
    } else if (token === "&") {
      const entity = /^&(#x[\da-f]+|#\d+|[a-z]+);/i.exec(text.slice(at));
      if (entity) {
        const name = entity[1]!;
        if (name.startsWith("#")) {
          const code = name[1]?.toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
          node = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
        } else if (Object.hasOwn(namedEntities, name)) node = namedEntities[name];
        end = at + entity[0].length;
      }
    } else if (allowLinks && token === "<") {
      const link = /^<([a-z][\w+.-]*:[^<>\s]+|[\w.+-]+@[\w.-]+\.[a-z]{2,})>/i.exec(text.slice(at));
      if (link) {
        node = markdownLink(at, link[1]!.includes(":") ? link[1]! : `mailto:${link[1]}`, link[1]);
        end = at + link[0].length;
      }
    } else if (allowLinks && token.length > 1 && !/[\w@]/.test(text[at - 1] ?? "")) {
      let label = token.includes("@") ? token : /^[^\s<>]+/.exec(text.slice(at))![0].replace(/[.,!?;:*_~]+$/, "");
      if (label.endsWith(")")) {
        let balance = 0;
        for (const ch of label) balance += Number(ch === "(") - Number(ch === ")");
        while (balance++ < 0 && label.endsWith(")")) label = label.slice(0, -1);
      }
      if (label.length > token.length || token.includes("@")) {
        const href = token.includes("@") ? `mailto:${label}` : /^www\./i.test(label) ? `http://${label}` : label;
        node = markdownLink(at, href, label);
        end = at + label.length;
      }
    }
    if (node !== undefined) {
      if (plain < at) children.push(text.slice(plain, at));
      children.push(node);
      plain = end;
    }
    start = end;
  }
  if (plain < text.length) children.push(text.slice(plain));
  return children;
}

const fencePattern = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*).*$/;
const headingPattern = /^ {0,3}(#{1,6})(?:\s+|$)(.*)$/;
const quotePattern = /^ {0,3}> ?/;
const dividerPattern = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const listPattern = /^( {0,3})([-+*]|\d{1,9}[.)])(?:([ \t]+)|$)(.*)$/;
const tableDelimiter = /^:?-{1,}:?$/;

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map(cell => cell.trim());
}

function blockMarkdown(lines: string[], depth = 0): ReactNode {
  if (depth >= 16) return <p>{lines.join("\n")}</p>;
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const key = index;
    const line = lines[index++]!;
    if (!line.trim()) continue;
    const fence = fencePattern.exec(line);
    const heading = headingPattern.exec(line);
    const list = listPattern.exec(line);
    const underlined = /^ {0,3}(=+|-+)\s*$/.exec(lines[index] ?? "");
    const header = line.includes("|") ? tableCells(line) : [];
    const delimiters = header.length && index < lines.length ? tableCells(lines[index]!) : [];
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[1]![0]}{${fence[1]!.length},}\\s*$`);
      const code: string[] = [];
      while (index < lines.length && !close.test(lines[index]!)) code.push(lines[index++]!);
      if (index < lines.length) index++;
      blocks.push(<MarkdownCode key={key} language={fence[2]} text={code.join("\n")} />);
    } else if (heading) {
      blocks.push(createElement(`h${heading[1]!.length}`, { key }, inlineMarkdown(heading[2]!.replace(/\s+#+\s*$/, ""))));
    } else if (dividerPattern.test(line)) {
      blocks.push(<hr key={key} />);
    } else if (quotePattern.test(line)) {
      const quote = [line.replace(quotePattern, "")];
      while (index < lines.length && quotePattern.test(lines[index]!)) quote.push(lines[index++]!.replace(quotePattern, ""));
      blocks.push(<blockquote key={key}>{blockMarkdown(quote, depth + 1)}</blockquote>);
    } else if (list) {
      const ordered = /^\d/.test(list[2]!);
      const marker = list[2]!.at(-1);
      const List = ordered ? "ol" : "ul";
      const items: ReactNode[] = [];
      let next: RegExpExecArray | null = list;
      let hasTasks = false;
      while (next && next[2]!.at(-1) === marker) {
        const indent = next[1]!.length + next[2]!.length + (next[3]?.length || 1);
        const task = /^\[([ xX])\]\s+/.exec(next[4]!);
        hasTasks ||= Boolean(task);
        const item = [task ? next[4]!.slice(task[0].length) : next[4]!];
        const itemKey = items.length;
        while (index < lines.length) {
          const continuation = lines[index]!;
          if (continuation.startsWith(" ".repeat(indent))) item.push(continuation.slice(indent));
          else if (!continuation.trim() && lines[index + 1]?.startsWith(" ".repeat(indent))) item.push("");
          else break;
          index++;
        }
        items.push(<li key={itemKey} className={task ? "task-list-item" : undefined}>
          {task ? <><input type="checkbox" checked={task[1] !== " "} disabled />{" "}</> : null}
          {item.length === 1 ? inlineMarkdown(item[0]!) : blockMarkdown(item, depth + 1)}
        </li>);
        next = listPattern.exec(lines[index] ?? "");
        if (next?.[2]!.at(-1) === marker) index++;
      }
      const start = ordered ? Number.parseInt(list[2]!, 10) : undefined;
      blocks.push(<List key={key} start={start === 1 ? undefined : start} className={hasTasks ? "contains-task-list" : undefined}>{items}</List>);
    } else if (header.length && delimiters.length === header.length && delimiters.every(cell => tableDelimiter.test(cell))) {
      index++;
      const align = delimiters.map(cell => cell.endsWith(":") ? cell.startsWith(":") ? "center" : "right" : cell.startsWith(":") ? "left" : undefined);
      const rows: ReactNode[] = [];
      while (index < lines.length && lines[index]!.includes("|")) {
        const cells = tableCells(lines[index]!);
        rows.push(<tr key={index++}>{align.map((side, cell) => <td key={cell} style={{ textAlign: side }}>{inlineMarkdown(cells[cell] ?? "")}</td>)}</tr>);
      }
      blocks.push(<table key={key}><thead><tr>{header.map((cell, column) => <th key={column} style={{ textAlign: align[column] }}>{inlineMarkdown(cell)}</th>)}</tr></thead>{rows.length ? <tbody>{rows}</tbody> : null}</table>);
    } else if (underlined) {
      index++;
      blocks.push(createElement(underlined[1]!.startsWith("=") ? "h1" : "h2", { key }, inlineMarkdown(line.trim())));
    } else if (/^(?: {4}|\t)/.test(line)) {
      const code = [line.replace(/^(?: {4}|\t)/, "")];
      while (index < lines.length && /^(?: {4}|\t)/.test(lines[index]!)) code.push(lines[index++]!.replace(/^(?: {4}|\t)/, ""));
      blocks.push(<MarkdownCode key={key} text={code.join("\n")} />);
    } else {
      const paragraph = [line.trimStart()];
      while (index < lines.length) {
        const next = lines[index]!;
        if (!next.trim() || fencePattern.test(next) || headingPattern.test(next) || quotePattern.test(next) || dividerPattern.test(next) || listPattern.test(next)) break;
        paragraph.push(next.trimStart());
        index++;
      }
      blocks.push(<p key={key}>{paragraph.join("\n").split(/ {2,}\n/).map((part, i) => <Fragment key={i}>{i ? <br /> : null}{inlineMarkdown(part.trimEnd())}</Fragment>)}</p>);
    }
  }
  return blocks;
}

export const MarkdownBlock = memo(function MarkdownBlock({ text }: { text: string }) {
  return <div className="wb-markdown">{blockMarkdown(text.replace(/\r\n?/g, "\n").split("\n"))}</div>;
});

function useCopyStatus(text: string) {
  const [status, setStatus] = useState("");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制");
    } catch {
      setStatus("复制失败，请选择文字后复制");
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus(""), 2400);
  }
  return { status, copy };
}

function MarkdownCode({ language, text }: { language?: string; text: string }) {
  const [wrap, setWrap] = useState(false);
  const { status, copy } = useCopyStatus(text);
  return <div className="wb-code-block">
    <div className="wb-code-head">
      <span>{language || "纯文本"}</span>
      <span role="status">{status}</span>
      <button type="button" aria-pressed={wrap} onClick={() => setWrap(value => !value)}>自动换行</button>
      <button type="button" aria-label="复制代码" title="复制代码" onClick={() => void copy()}><Icon name="copy" size={14} /></button>
    </div>
    <pre className={wrap ? "is-wrapped" : undefined}><code>{text}</code></pre>
  </div>;
}

export function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  return <details className="wb-reasoning" data-ekdp-thinking="" data-streaming={streaming || undefined}>
    <summary><Icon name="chevronDown" size={14} /><span>{streaming ? "思考中" : "思考过程"}</span>
      {streaming ? <span className="wb-breath" aria-hidden="true" /> : null}
    </summary>
    <div data-ekdp-thinking-body="" data-ekdp-thinking-source={text}><MarkdownBlock text={text} /></div>
  </details>;
}

const toolStatuses: Record<string, { tone: string; label: string }> = {
  running: { tone: "info", label: "运行中" },
  waiting: { tone: "warn", label: "等待确认" },
  completed: { tone: "success", label: "已完成" },
  failed: { tone: "danger", label: "失败" },
  error: { tone: "danger", label: "失败" },
  cancelled: { tone: "muted", label: "已取消" },
  interrupted: { tone: "muted", label: "已中断" },
};

function toolValue(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export function ToolCallCard({ tool }: { tool: NativeToolCall }) {
  const { tone, label } = toolStatuses[tool.status] ?? { tone: "muted", label: tool.status || "状态未知" };
  const duration = tool.duration === undefined ? "" : tool.duration < 1000 ? `${tool.duration} ms` : `${(tool.duration / 1000).toLocaleString("zh-CN", { maximumFractionDigits: 1 })} 秒`;
  return <details className="wb-tool">
    <summary><Icon name="chevronDown" size={14} /><span className="wb-tool-name">{tool.name || "工具调用"}</span>
      <span className="wb-tool-state" data-tone={tone}>{label}</span>{duration ? <span>{duration}</span> : null}
    </summary>
    {tool.input !== undefined ? <div className="wb-tool-detail"><span>输入</span><pre>{toolValue(tool.input)}</pre></div> : null}
    {tool.output !== undefined ? <div className="wb-tool-detail"><span>输出</span><pre>{toolValue(tool.output)}</pre></div> : null}
  </details>;
}

function MessageActions({ message, onReply }: { message: NativeMessage; onReply: (text: string) => void }) {
  const { status, copy } = useCopyStatus(message.text);
  return <div className="wb-message-actions">
    {message.text ? <>
      <button type="button" className="wb-icon-btn" aria-label="复制消息" title="复制消息" onClick={() => void copy()}><Icon name="copy" size={14} /></button>
      <button type="button" className="wb-icon-btn" aria-label="引用回复" title="引用回复" onClick={() => onReply(message.text)}><Icon name="handoff" size={14} /></button>
    </> : null}
    {message.at ? <time dateTime={message.at}>{fmtClock(message.at)}</time> : null}
    {status ? <span role="status">{status}</span> : null}
  </div>;
}

function ThreadMessage({ message, onReply }: { message: NativeMessage; onReply: (text: string) => void }) {
  const tools = message.toolCalls ?? (message.tool ? [{ id: message.id, name: message.tool, status: "", output: message.text }] : []);
  return <div className={`wb-exec-msg${message.role === "user" ? " is-mine" : ""}`}>
    {message.attachments?.length ? <ul className="wb-attachments" aria-label="消息附件">
      {message.attachments.map((item, index) => <li key={index}><Icon name="file" size={13} /><span>{item.name || item.kind}</span></li>)}
    </ul> : null}
    {message.reasoning ? <ReasoningBlock text={message.reasoning} streaming={Boolean(message.streaming)} /> : null}
    {tools.map(tool => <ToolCallCard key={tool.id} tool={tool} />)}
    {message.text && !message.tool ? <div className="wb-msg-text"><MarkdownBlock text={message.text} /></div> : null}
    {!message.tool && (message.text || message.attachments?.length) ? <MessageActions message={message} onReply={onReply} /> : null}
  </div>;
}

export function groupThread(messages: NativeMessage[]) {
  const turns: { id: string; messages: NativeMessage[] }[] = [];
  for (const message of messages) {
    const id = message.turnId ?? message.id;
    const last = turns.at(-1);
    if (last?.id === id) last.messages.push(message);
    else turns.push({ id, messages: [message] });
  }
  return turns;
}

function equalOrigin(a?: NativeTurnOrigin, b?: NativeTurnOrigin): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind
    && a.intentId === b.intentId
    && a.leaseId === b.leaseId
    && a.state === b.state
    && Boolean(a.anomalous) === Boolean(b.anomalous)
    && a.anomalyReason === b.anomalyReason;
}

function equalMessage(a: NativeMessage, b: NativeMessage) {
  return a === b || a.id === b.id && a.role === b.role && a.text === b.text && a.at === b.at
    && a.tool === b.tool && a.reasoning === b.reasoning && a.streaming === b.streaming
    && equalOrigin(a.origin, b.origin)
    && JSON.stringify(a.attachments) === JSON.stringify(b.attachments)
    && JSON.stringify(a.toolCalls) === JSON.stringify(b.toolCalls);
}

export const ConversationTurn = memo(function ConversationTurn({ messages, origin, onReply }: {
  messages: NativeMessage[]; origin?: NativeTurnOrigin; onReply: (text: string) => void;
}) {
  const resolvedOrigin = origin ?? messages.find(message => message.origin)?.origin;
  if (resolvedOrigin?.kind === "keepalive_probe" && !resolvedOrigin.anomalous) {
    return (
      <li className="wb-conversation-turn">
        <details className="wb-keepalive-probe">
          <summary aria-label="保活探针（点击展开详情）">
            <Icon name="chevronDown" size={14} />
            <span>保活探针</span>
            {resolvedOrigin.state ? <span className="wb-hint">{resolvedOrigin.state}</span> : null}
          </summary>
          <div className="wb-keepalive-probe-body">
            {messages.map(message => <ThreadMessage key={message.id} message={message} onReply={onReply} />)}
          </div>
        </details>
      </li>
    );
  }
  if (resolvedOrigin?.kind === "keepalive_probe" && resolvedOrigin.anomalous) {
    return (
      <li className="wb-conversation-turn is-keepalive-probe-anomalous" data-keepalive-anomalous="true">
        <div className="wb-keepalive-probe-alert" role="note">
          <span>保活探针异常</span>
          {resolvedOrigin.anomalyReason ? <span> · {resolvedOrigin.anomalyReason}</span> : null}
        </div>
        {messages.map(message => <ThreadMessage key={message.id} message={message} onReply={onReply} />)}
      </li>
    );
  }
  return <li className="wb-conversation-turn">{messages.map(message => <ThreadMessage key={message.id} message={message} onReply={onReply} />)}</li>;
}, (previous, next) => previous.onReply === next.onReply
  && equalOrigin(previous.origin, next.origin)
  && previous.messages.length === next.messages.length
  && previous.messages.every((message, index) => equalMessage(message, next.messages[index]!)));
