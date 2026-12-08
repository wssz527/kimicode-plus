import { lineBreakLength, isBlankLineAt, isEscaped, parseLinkParen, scanAngleInline, pushPlainWithBareUrls, UNCLOSED_URL_RE } from "./links.js";
import { isTargetLanguage } from "./language.js";

const MAX_CHARS = 1500;
const FENCE_OPEN_RE = /^ {0,3}(`{3,})[^`\n]*(?:\n|$)|^ {0,3}(~{3,})[^\n]*(?:\n|$)/gm;
function splitFencedSegments(text) {
  const segments = [];
  const re = new RegExp(FENCE_OPEN_RE.source, "gm");
  let last = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ start: last, end: match.index, fenced: false, unclosed: false });
    }
    const fence = match[1] || match[2];
    const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*\\r?$`, "gm");
    closing.lastIndex = re.lastIndex;
    const end = closing.exec(text);
    const fenceEnd = end ? closing.lastIndex : text.length;
    segments.push({ start: match.index, end: fenceEnd, fenced: true, unclosed: !end });
    re.lastIndex = fenceEnd;
    last = fenceEnd;
  }
  if (last < text.length) {
    segments.push({ start: last, end: text.length, fenced: false, unclosed: false });
  }
  return segments;
}

function fencedTexts(text) {
  return splitFencedSegments(text)
    .filter(seg => seg.fenced)
    .map(seg => text.slice(seg.start, seg.end));
}

function codeMatches(source, translated) {
  const code = text => analyzeMarkdownSegments(text).pieces
    .filter(piece => piece.fenced || piece.inlineCode).map(piece => piece.text);
  const original = code(source);
  const result = code(translated);
  return original.length === result.length && original.every((text, index) => text === result[index]);
}

function codeValidationError() {
  return Object.assign(new Error("译文的代码校验失败，相关原文已保留。"), { code: "CODE_VALIDATION" });
}

function preserveFencedCode(source, translated) {
  return codeMatches(source, translated) ? translated : source;
}

function findClosingBackticks(text, searchStart, tickLen) {
  const len = text.length;
  let p = searchStart;
  while (p < len) {
    const lb = lineBreakLength(text, p);
    if (lb > 0) {
      if (isBlankLineAt(text, p, lb)) return { status: "blank" };
      p += lb;
      continue;
    }
    if (text[p] === "`") {
      let q = p + 1;
      while (q < len && text[q] === "`") q += 1;
      if (q - p === tickLen) return { status: "closed", end: q };
      p = q;
      continue;
    }
    p += 1;
  }
  return { status: "unclosed" };
}
// 块级围栏优先，非围栏段内按 CommonMark 优先级联动扫描行内代码、行内 HTML/自动链接、行内链接/图片与裸 URL。
function analyzeMarkdownSegments(text) {
  const segments = splitFencedSegments(text);
  const pieces = [];
  let unclosedStart = null;
  const noteUnclosed = pos => {
    if (unclosedStart === null || pos < unclosedStart) unclosedStart = pos;
  };

  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const seg = segments[segIdx];
    if (seg.fenced) {
      if (seg.unclosed) noteUnclosed(seg.start);
      pieces.push({
        text: text.slice(seg.start, seg.end),
        start: seg.start,
        end: seg.end,
        skip: true,
        fenced: true,
        unclosed: seg.unclosed,
      });
      continue;
    }

    const nextSeg = segments[segIdx + 1];
    const pendingBacktickFence = Boolean(
      nextSeg &&
      nextSeg.fenced &&
      nextSeg.unclosed &&
      !text.slice(nextSeg.start, nextSeg.end).includes("\n") &&
      text.slice(nextSeg.start, nextSeg.end).trimStart().startsWith("`")
    );
    const canUnclose = seg.end === text.length || pendingBacktickFence;

    const raw = text.slice(seg.start, seg.end);
    const len = raw.length;
    const lastCloseParen = raw.lastIndexOf(")");
    const lastCloseAngle = raw.lastIndexOf(">");
    const ranges = [];
    const stack = [];
    let i = 0;

    while (i < len) {
      const lb = lineBreakLength(raw, i);
      if (lb > 0) {
        if (isBlankLineAt(raw, i, lb)) stack.length = 0;
        i += lb;
        continue;
      }
      const ch = raw[i];
      if (ch === "\\") {
        if (i + 1 >= len) {
          if (canUnclose) noteUnclosed(seg.start + i);
          break;
        }
        if (raw[i + 1] === "\r" || raw[i + 1] === "\n") i += 1;
        else i += 2;
        continue;
      }
      if (ch === "`") {
        let q = i + 1;
        while (q < len && raw[q] === "`") q += 1;
        const tickLen = q - i;
        const closed = findClosingBackticks(raw, q, tickLen);
        if (closed.status === "closed") {
          ranges.push({ start: seg.start + i, end: seg.start + closed.end, inlineCode: true });
          i = closed.end;
          continue;
        }
        if (closed.status === "unclosed" && canUnclose) {
          const firstActive = stack.find(entry => entry.active);
          noteUnclosed(seg.start + (firstActive ? firstActive.start : i));
        }
        i = q;
        continue;
      }
      if (ch === "<") {
        const firstActive = canUnclose ? stack.find(entry => entry.active) : null;
        const candidateUnclosed = seg.start + (firstActive ? firstActive.start : i);
        const canClose = i < lastCloseAngle;
        const needsUnclosedCheck = canUnclose && (unclosedStart === null || candidateUnclosed < unclosedStart);
        if (canClose || needsUnclosedCheck) {
          const angle = scanAngleInline(raw, i, canUnclose);
          if (angle.status === "closed") {
            ranges.push({ start: seg.start + i, end: seg.start + angle.end, angleInline: true });
            i = angle.end;
            continue;
          }
          if (angle.status === "unclosed" && canUnclose) {
            noteUnclosed(candidateUnclosed);
          }
        }
        i += 1;
        continue;
      }
      if (ch === "[") {
        const isImage = i > 0 && raw[i - 1] === "!" && !isEscaped(raw, i - 1);
        stack.push({ start: isImage ? i - 1 : i, isImage, active: true });
        i += 1;
        continue;
      }
      if (ch === "]") {
        const opener = stack.pop();
        if (!opener || !opener.active) {
          i += 1;
          continue;
        }
        if (i + 1 >= len) {
          if (canUnclose) noteUnclosed(seg.start + opener.start);
          i += 1;
          continue;
        }
        if (raw[i + 1] === "(") {
          const canComplete = i + 1 < lastCloseParen;
          const needsUnclosedCheck = canUnclose && (unclosedStart === null || seg.start + opener.start < unclosedStart);
          if (canComplete || needsUnclosedCheck) {
            const parsed = parseLinkParen(raw, i + 1);
            if (parsed.status === "complete") {
              const absStart = seg.start + opener.start;
              const absEnd = seg.start + parsed.end;
              while (ranges.length && ranges[ranges.length - 1].start >= absStart) {
                ranges.pop();
              }
              ranges.push({ start: absStart, end: absEnd, link: true });
              if (!opener.isImage) {
                for (const entry of stack) {
                  if (!entry.isImage) entry.active = false;
                }
              }
              i = parsed.end;
              continue;
            }
            if (parsed.status === "unclosed" && canUnclose) {
              noteUnclosed(seg.start + opener.start);
            }
          }
        }
        i += 1;
        continue;
      }
      i += 1;
    }

    if (canUnclose) {
      for (const entry of stack) {
        if (entry.active) {
          noteUnclosed(seg.start + entry.start);
          break;
        }
      }
    }

    let cursor = seg.start;
    for (const range of ranges) {
      pushPlainWithBareUrls(pieces, text, cursor, range.start);
      pieces.push({
        text: text.slice(range.start, range.end),
        start: range.start,
        end: range.end,
        skip: true,
        inlineCode: !!range.inlineCode,
        link: !!range.link,
        angleInline: !!range.angleInline,
      });
      cursor = range.end;
    }
    pushPlainWithBareUrls(pieces, text, cursor, seg.end);
  }

  let limit = unclosedStart === null ? text.length : unclosedStart;
  if (limit > 0) {
    for (const piece of pieces) {
      if (piece.start >= limit) break;
      if (piece.end >= limit) {
        if (!piece.skip || piece.url) {
          const head = piece.text.slice(0, limit - piece.start);
          const unclosedUrl = UNCLOSED_URL_RE.exec(head);
          if (unclosedUrl) limit = Math.min(limit, piece.start + unclosedUrl.index);
        }
        break;
      }
    }
  }

  return { pieces, limit };
}

function createPieceSlicer(pieces) {
  let index = 0;
  let offset = 0;
  return (start, end) => {
    const result = [];
    while (index < pieces.length && offset + pieces[index].text.length <= start) {
      offset += pieces[index].text.length;
      index += 1;
    }
    let i = index;
    let pos = offset;
    while (i < pieces.length && pos < end) {
      const piece = pieces[i];
      const pieceEnd = pos + piece.text.length;
      const from = Math.max(start, pos) - pos;
      const to = Math.min(end, pieceEnd) - pos;
      if (to > from) result.push({ text: piece.text.slice(from, to), skip: piece.skip });
      if (pieceEnd <= end) {
        pos = pieceEnd;
        i += 1;
      } else {
        break;
      }
    }
    index = i;
    offset = pos;
    return result;
  };
}
function endsWithAbbreviation(text) {
  return /\b(?:Dr\.|Mr\.|Mrs\.|Ms\.|e\.g\.|i\.e\.|etc\.|vs\.|v?\d+(?:\.\d+)+\.?)$/i.test(text.trimEnd());
}

function sentenceUnits(text) {
  const units = [];
  let last = 0;
  for (const match of text.matchAll(/\n+|[。！？]|[.!?](?:[ \t]+|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]))/gu)) {
    if (match[0][0] === "." && endsWithAbbreviation(text.slice(last, match.index + 1))) continue;
    const end = match.index + match[0].length;
    units.push(text.slice(last, end));
    last = end;
  }
  if (last < text.length) units.push(text.slice(last));
  return units;
}

function splitLong(text) {
  const parts = [];
  while (text.length > MAX_CHARS) {
    const prefix = text.slice(0, MAX_CHARS);
    const boundaries = [...prefix.matchAll(/(?:[。！？.!?]\s+|\n+|\s+)/g)]
      .filter(match => !endsWithAbbreviation(prefix.slice(0, match.index + match[0].length)));
    const boundary = boundaries.at(-1);
    let end = boundary && boundary.index > MAX_CHARS / 2 ? boundary.index + boundary[0].length : MAX_CHARS;
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  if (text) parts.push(text);
  return parts;
}

function splitParagraphs(text) {
  const parts = [];
  const re = /(\r?\n[ \t]*\r?\n)/g;
  let last = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    parts.push({ body: text.slice(last, match.index), sep: match[1] });
    last = match.index + match[1].length;
  }
  parts.push({ body: text.slice(last), sep: "" });
  return parts;
}
function translationPieces(source, lang) {
  const { pieces: allPieces } = analyzeMarkdownSegments(source);
  const masked = allPieces.map(piece => (piece.skip ? " ".repeat(piece.text.length) : piece.text)).join("");
  const sliceRange = createPieceSlicer(allPieces);
  let offset = 0;
  return splitParagraphs(masked).flatMap(({ body, sep }) => {
    const groups = [];
    for (const unit of sentenceUnits(body)) {
      const skip = unit.trim() ? isTargetLanguage(unit, lang, { proseOnly: true }) : groups.at(-1)?.skip ?? true;
      for (const piece of sliceRange(offset, offset + unit.length)) {
        const last = groups.at(-1);
        const preserve = skip || piece.skip;
        if (last && last.skip === preserve) last.text += piece.text;
        else groups.push({ text: piece.text, skip: preserve });
      }
      offset += unit.length;
    }
    const separator = source.slice(offset, offset + sep.length);
    offset += sep.length;
    const expanded = groups.flatMap(({ text, skip }) => {
      if (skip) return [{ text, skip }];
      return splitLong(text).flatMap(text => {
        const body = text.trim();
        if (!body) return [{ text, skip: true }];
        const start = text.indexOf(body);
        return [
          { text: text.slice(0, start), skip: true },
          { text: body, skip: false },
          { text: text.slice(start + body.length), skip: true },
        ].filter(item => item.text);
      });
    });
    return [...expanded, { text: separator, skip: true }];
  });
}

export { MAX_CHARS, fencedTexts, codeMatches, codeValidationError, preserveFencedCode, analyzeMarkdownSegments, sentenceUnits, splitParagraphs, translationPieces };
