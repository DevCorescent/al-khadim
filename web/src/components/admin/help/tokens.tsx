'use client';
/** Brand tokens and tiny text helpers shared by the help components. */
import { Fragment } from 'react';

export const NAVY = '#102638';
export const GOLD = '#C3A16A';
export const IVORY = '#F7F5F0';
export const GOLD_TEXT = '#8A6D42';

/** Renders `**bold**` markdown inline. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**')
          ? <strong key={i} className="font-semibold text-gray-900">{p.slice(2, -2)}</strong>
          : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  );
}

export const firstBold = (s: string) => s.match(/\*\*([^*]+)\*\*/)?.[1] ?? '';
export const plain = (s: string) => s.replace(/\*\*/g, '');

