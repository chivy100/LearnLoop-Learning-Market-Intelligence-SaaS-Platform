/**
 * The small set of formatting posts and comments understand: **bold**, *italic*, `code`, fenced code,
 * lists and web links. It is read into plain objects so the page builds elements itself; nothing a
 * person writes is ever treated as HTML.
 */
const INLINE = /(`[^`\n]+`)|(\*\*(?=\S)[^\n]+?(?<=\S)\*\*)|(\*(?=[^\s*])[^*\n]+?(?<=[^\s*])\*)|(https?:\/\/[^\s<>"']+)/gu;
const BULLET = /^\s*[-*]\s+(.*)$/u;
const NUMBER = /^\s*\d{1,3}[.)]\s+(.*)$/u;
const FENCE = /^\s*```/u;

export function parseInline(text) {
  const tokens = [];
  let last = 0;
  const plain = (end) => { if (end > last) tokens.push({ type: 'text', value: text.slice(last, end) }); };
  for (const match of text.matchAll(INLINE)) {
    let [found] = match;
    let token;
    if (match[1]) token = { type: 'code', value: found.slice(1, -1) };
    else if (match[2]) token = { type: 'bold', children: parseInline(found.slice(2, -2)) };
    else if (match[3]) token = { type: 'italic', children: parseInline(found.slice(1, -1)) };
    else {
      // The punctuation that ends a sentence is not part of the address.
      found = found.replace(/[.,;:!?)\]]+$/u, '');
      token = { type: 'link', href: found };
    }
    plain(match.index);
    tokens.push(token);
    last = match.index + found.length;
  }
  plain(text.length);
  return tokens;
}

export function parseRichText(source) {
  const lines = String(source ?? '').replaceAll('\r\n', '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', lines: paragraph.map(parseInline) });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE.test(line)) {
      endParagraph();
      const code = [];
      for (index += 1; index < lines.length && !FENCE.test(lines[index]); index += 1) code.push(lines[index]);
      blocks.push({ type: 'code', value: code.join('\n') });
      continue;
    }
    const bullet = BULLET.exec(line);
    const item = bullet ?? NUMBER.exec(line);
    if (item) {
      endParagraph();
      const type = bullet ? 'bullets' : 'numbers';
      if (blocks.at(-1)?.type !== type || blocks.at(-1).closed) blocks.push({ type, items: [] });
      blocks.at(-1).items.push(parseInline(item[1]));
      continue;
    }
    // A blank line separates paragraphs and ends a list.
    if (!line.trim()) { endParagraph(); if (blocks.at(-1)?.items) blocks.at(-1).closed = true; continue; }
    paragraph.push(line);
  }
  endParagraph();
  return blocks.map(({ closed, ...block }) => block);
}

/** Puts marks around the selection, or around a sample word, and says where the cursor goes. */
export function wrapSelection(value, start, end, before, after, sample) {
  const chosen = value.slice(start, end) || sample;
  return { value: `${value.slice(0, start)}${before}${chosen}${after}${value.slice(end)}`, start: start + before.length, end: start + before.length + chosen.length };
}

/** Starts every selected line with a list mark. */
export function prefixLines(value, start, end, prefix) {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const chosen = value.slice(from, end);
  const marked = chosen.split('\n').map((line) => `${prefix}${line}`).join('\n');
  return { value: `${value.slice(0, from)}${marked}${value.slice(end)}`, start: from + prefix.length, end: from + marked.length };
}

const words = (tokens) => tokens.map((token) => (token.children ? words(token.children) : token.value ?? token.href)).join('');

/** The text without its marks, for short previews in lists. */
export function plainText(source) {
  return parseRichText(source).map((block) => {
    if (block.type === 'code') return block.value;
    return (block.lines ?? block.items).map(words).join(' ');
  }).join(' ').replace(/\s+/gu, ' ').trim();
}
