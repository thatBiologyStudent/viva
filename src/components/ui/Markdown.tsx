import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

const remark = [remarkGfm, remarkMath];
const rehype = [rehypeKatex];
const inlineOnly: Components = { p: ({ children }) => <>{children}</> };

/** Markdown with formulas. HTML in the text is shown as text, never run; images are left out. */
export const Markdown = memo(function Markdown({ text, inline, components, className = '' }: { text: string; inline?: boolean; components?: Components; className?: string }) {
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag className={inline ? className : `md ${className}`}>
      <ReactMarkdown remarkPlugins={remark} rehypePlugins={rehype} disallowedElements={['img']} components={inline ? { ...inlineOnly, ...components } : components}>
        {text}
      </ReactMarkdown>
    </Tag>
  );
});
