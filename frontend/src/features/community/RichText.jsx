import { Fragment, useMemo } from 'react';
import { parseRichText } from './rich-text.js';

function Inline({ tokens }) {
  return tokens.map((token, index) => {
    if (token.type === 'bold') return <strong key={index}><Inline tokens={token.children} /></strong>;
    if (token.type === 'italic') return <em key={index}><Inline tokens={token.children} /></em>;
    if (token.type === 'code') return <code key={index} className="rounded bg-subtle px-1 py-0.5 font-mono text-[0.9em]">{token.value}</code>;
    if (token.type === 'link') return <a key={index} className="break-all text-teal-700 underline" href={token.href} target="_blank" rel="noopener noreferrer nofollow">{token.href}</a>;
    return <Fragment key={index}>{token.value}</Fragment>;
  });
}

export default function RichText({ text, className = '' }) {
  const blocks = useMemo(() => parseRichText(text), [text]);
  return (
    <div className={`grid gap-2 break-words text-sm leading-relaxed text-ink ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === 'code') return <pre key={index} tabIndex={0} className="overflow-x-auto rounded-xl border border-hairline bg-subtle p-3 font-mono text-xs"><code>{block.value}</code></pre>;
        if (block.type === 'paragraph') {
          return <p key={index}>{block.lines.map((tokens, line) => <Fragment key={line}>{line > 0 && <br />}<Inline tokens={tokens} /></Fragment>)}</p>;
        }
        const List = block.type === 'bullets' ? 'ul' : 'ol';
        return <List key={index} className={`${block.type === 'bullets' ? 'list-disc' : 'list-decimal'} space-y-1 pl-5`}>{block.items.map((tokens, item) => <li key={item}><Inline tokens={tokens} /></li>)}</List>;
      })}
    </div>
  );
}
