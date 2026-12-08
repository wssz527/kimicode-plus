import { analyzeMarkdownSegments, fencedTexts, MAX_CHARS, sentenceUnits, splitParagraphs } from "./segments.js";

const STREAM_DEBOUNCE_MS = 700;
const STREAM_MAX_WAIT_MS = 3000;
function hasSafePrefixBoundary(baseSource, source) {
  const boundary = baseSource.length;
  if (!boundary || boundary >= source.length || !source.startsWith(baseSource)) return false;
  const { pieces } = analyzeMarkdownSegments(source);
  for (const piece of pieces) {
    if (piece.skip && piece.start < boundary && piece.end > boundary) return false;
  }
  const combinedFences = [...fencedTexts(baseSource), ...fencedTexts(source.slice(boundary))];
  const fullFences = pieces.filter(piece => piece.fenced).map(piece => piece.text);
  return combinedFences.length === fullFences.length && fullFences.every((text, i) => text === combinedFences[i]);
}
function closedStreamPrefix(text, analyzed = analyzeMarkdownSegments(text)) {
  return analyzed.limit;
}

// 流式输出时只翻译已经稳定的段落，最后一句永远等它写完。
function stableStreamSource(text, waited = false) {
  const analyzed = analyzeMarkdownSegments(text);
  const limit = closedStreamPrefix(text, analyzed);
  if (!limit) return "";
  const safe = text.slice(0, limit);
  const pieces = limit === text.length ? analyzed.pieces : analyzeMarkdownSegments(safe).pieces;
  const masked = pieces.map(piece => (piece.skip ? " ".repeat(piece.text.length) : piece.text)).join("");
  const scan = limit < text.length ? `${masked}x` : masked;
  const paragraphs = splitParagraphs(scan);
  let end = paragraphs.slice(0, -1).reduce((length, part) => length + part.body.length + part.sep.length, 0);
  const tail = scan.slice(end);
  if (masked.length - end >= MAX_CHARS || waited) {
    end += sentenceUnits(tail).slice(0, -1).reduce((length, unit) => length + unit.length, 0);
  }
  return safe.slice(0, Math.min(end, limit));
}

export { STREAM_DEBOUNCE_MS, STREAM_MAX_WAIT_MS, hasSafePrefixBoundary, stableStreamSource };
