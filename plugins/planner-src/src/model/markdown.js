/** Splits assistant text into plain runs and fenced code blocks, so a fence gets
 * its own “交接此段” button instead of a markdown renderer dependency. */
export function splitCodeBlocks(text) {
  const source = String(text || "");
  const out = [];
  const pattern = /```([\w-]*)\n([\s\S]*?)```/g;
  let index = 0;
  let match;
  while ((match = pattern.exec(source))) {
    if (match.index > index) out.push({ type: "text", text: source.slice(index, match.index) });
    out.push({ type: "code", lang: match[1] || "", code: match[2].replace(/\n$/, "") });
    index = pattern.lastIndex;
  }
  if (index < source.length) out.push({ type: "text", text: source.slice(index) });
  return out.length ? out : [{ type: "text", text: source }];
}


const planListItem = /^(\s*)(?:(\d+)[.)、]|[-*+•])\s+(.+)$/;
const planHeading = /^(#{1,6})\s+(.+)$/;
const planTableRule = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function planTableCells(line) {
  return line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"));
}

function parseTail(text, streaming) {
  let offset = 0;
  const lines = (text.match(/[^\n]*\n|[^\n]+$/g) || []).map(raw => {
    offset += raw.length;
    const complete = raw.endsWith("\n");
    return { text: complete ? raw.slice(0, -1) : raw, end: offset, complete };
  });
  const blocks = [];
  let stableCount = 0;
  let stableEnd = 0;
  let prefixClosed = true;
  const lineAt = index => lines[index]?.text || "";
  const tableAt = index => lineAt(index).includes("|") && planTableRule.test(lineAt(index + 1));
  const fence = /^\s*(`{3,}|~{3,})([\w-]*)\s*$/;
  for (let i = 0; i < lines.length;) {
    const line = lineAt(i).trim();
    const opening = line.match(fence);
    const heading = line.match(planHeading);
    const item = lineAt(i).match(planListItem);
    let block;
    let closed;
    if (!line) {
      closed = lines[i++].complete;
    } else if (opening) {
      const code = [];
      const closing = new RegExp("^\\s*" + opening[1][0] + "{" + opening[1].length + ",}\\s*$");
      i++;
      while (i < lines.length && !closing.test(lineAt(i))) code.push(lineAt(i++));
      closed = Boolean(lines[i]?.complete);
      if (i < lines.length) i++;
      block = { type: "code", lang: opening[2], code: code.join("\n") };
    } else if (heading) {
      block = { type: "heading", level: heading[1].length, text: heading[2] };
      closed = lines[i++].complete;
    } else if (tableAt(i)) {
      const header = planTableCells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lineAt(i).includes("|")) rows.push(planTableCells(lineAt(i++)));
      block = { type: "table", header, rows };
      closed = Boolean(lines[i]?.complete);
    } else if (item) {
      const items = [];
      for (let match = item; match; match = lineAt(++i).match(planListItem)) {
        items.push({ indent: match[1].replace(/\t/g, "    ").length, order: Number(match[2]) || 0, text: match[3] });
      }
      block = { type: "list", items };
      closed = Boolean(lines[i]?.complete);
    } else {
      const paragraph = [line];
      i++;
      while (i < lines.length && lineAt(i).trim() && !planHeading.test(lineAt(i).trim()) && !planListItem.test(lineAt(i))
        && !fence.test(lineAt(i)) && !tableAt(i)) {
        paragraph.push(lineAt(i++).trim());
      }
      block = { type: "paragraph", text: paragraph.join("\n") };
      closed = Boolean(lines[i]?.complete && (!tableAt(i) || lines[i + 1]?.complete));
    }
    if (block) blocks.push(block);
    prefixClosed = prefixClosed && (!streaming || closed);
    if (prefixClosed) {
      stableCount = blocks.length;
      stableEnd = lines[i - 1].end;
    }
  }
  return { blocks, stableCount, stableEnd };
}

export function parsePlanMarkdown(text) {
  return parseTail(String(text || "").replace(/\r\n/g, "\n"), false).blocks;
}

export function createPlanMarkdownCache() {
  let previous = "";
  let offset = 0;
  let stable = [];
  return {
    update(text) {
      const source = String(text || "").replace(/\r\n/g, "\n");
      if (!source.startsWith(previous) || (offset === previous.length && source !== previous && previous && !previous.endsWith("\n"))) {
        offset = 0;
        stable = [];
      }
      const retained = stable.length;
      const next = parseTail(source.slice(offset), true);
      const blocks = stable.concat(next.blocks);
      if (next.stableCount) stable = stable.concat(next.blocks.slice(0, next.stableCount));
      offset += next.stableEnd;
      previous = source;
      return { blocks, retained };
    },
  };
}

export function planHandoffSummary(text) {
  const sections = [];
  let section = null;
  for (const block of parsePlanMarkdown(text)) {
    if (block.type === "heading") {
      if (section && block.level > section.level && !/(决策|取舍|验证|验收|测试|decision|validation|verification|test)/i.test(block.text)) {
        section.lines.push(block.text);
        continue;
      }
      const heading = /(决策|取舍|decision|trade.off)/i.test(block.text) ? "关键决策"
        : /(验证|验收|测试|validation|verification|test)/i.test(block.text) ? "验证步骤" : "";
      section = heading ? { title: heading, level: block.level, lines: [] } : null;
      if (section) sections.push(section);
    } else if (section && block.type === "list") {
      section.lines.push(...block.items.map(item => item.text));
    } else if (section && block.type === "paragraph") {
      section.lines.push(...block.text.split("\n"));
    } else if (section && block.type === "code") {
      section.lines.push("```" + block.lang + "\n" + block.code + "\n```");
    } else if (section && block.type === "table") {
      section.lines.push(...block.rows.map(row => row.join(" · ")));
    }
  }
  return sections.filter(item => item.lines.length).map(item => {
    const summary = item.lines.slice(0, 5).map(line => line.startsWith("```")
      ? line.slice(0, 1200).replace(/\n```$/, "") + "\n```" : "- " + line.slice(0, 300)).join("\n");
    return "### " + item.title + "\n" + summary;
  }).join("\n\n");
}
