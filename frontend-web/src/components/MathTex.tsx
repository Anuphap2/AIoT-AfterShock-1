import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

interface MathTexProps {
  tex: string;
  display?: boolean;
  className?: string;
}

export function MathTex({ tex, display = true, className = '' }: MathTexProps) {
  const html = useMemo(
    () =>
      katex.renderToString(tex, {
        displayMode: display,
        throwOnError: false,
        strict: 'ignore',
      }),
    [tex, display]
  );

  if (display) {
    return (
      <div
        tabIndex={0}
        className={`overflow-x-auto no-scrollbar py-1.5 text-base-content [&_.katex-display]:m-0 [&_.katex]:text-[13.5px] sm:[&_.katex]:text-[14.5px] ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className={`[&_.katex]:text-[12px] ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
