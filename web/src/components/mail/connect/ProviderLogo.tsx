'use client';
/* eslint-disable @next/next/no-img-element */
import { useState } from 'react';
import { Mail } from 'lucide-react';

const TILE: Record<string, [string, string]> = {
  zoho: ['#E42527', 'Z'], titan: ['#2A6EF5', 'T'], godaddy: ['#111111', 'G'], hostinger: ['#673DE6', 'H'], namecheap: ['#DE3723', 'N'],
  yahoo: ['#6001D2', 'Y'], icloud: ['#3693F3', ''], aol: ['#000000', 'A'], fastmail: ['#0067B9', 'F'], yandex: ['#FC3F1D', 'Я'], rackspace: ['#C40022', 'R'],
};

function Google({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function Microsoft({ size }: { size: number }) {
  const s = size / 2 - 1;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <rect x="0" y="0" width={s} height={s} fill="#F25022" /><rect x={s + 2} y="0" width={s} height={s} fill="#7FBA00" />
      <rect x="0" y={s + 2} width={s} height={s} fill="#00A4EF" /><rect x={s + 2} y={s + 2} width={s} height={s} fill="#FFB900" />
    </svg>
  );
}

export default function ProviderLogo({ providerKey, logo, size = 32 }: { providerKey?: string | null; logo?: string; size?: number }) {
  const key = (providerKey || '').toLowerCase();
  const box = { width: size, height: size };
  if (key.startsWith('google') || key === 'gmail') return <span className="inline-flex items-center justify-center shrink-0" style={box}><Google size={size * 0.8} /></span>;
  if (key.startsWith('microsoft') || key === 'outlook' || key === 'office365') return <span className="inline-flex items-center justify-center shrink-0" style={box}><Microsoft size={Math.round(size * 0.66)} /></span>;
  const base = key.split(/[-_]/)[0];
  const tile = TILE[base];
  if (tile) {
    return (
      <span className="inline-flex items-center justify-center rounded-lg text-white font-black shrink-0" style={{ ...box, background: tile[0], fontSize: size * 0.45 }}>
        {tile[1] || <Mail size={size * 0.5} />}
      </span>
    );
  }
  if (logo?.startsWith('/')) return <LogoImg src={logo} size={size} />;
  return <Fallback size={size} />;
}

function Fallback({ size }: { size: number }) {
  return <span className="inline-flex items-center justify-center rounded-lg bg-[#102638] text-[#C3A16A] shrink-0" style={{ width: size, height: size }}><Mail size={size * 0.5} /></span>;
}

function LogoImg({ src, size }: { src: string; size: number }) {
  const [bad, setBad] = useState(false);
  if (bad) return <Fallback size={size} />;
  return <img src={src} alt="" onError={() => setBad(true)} style={{ width: size, height: size }} className="object-contain shrink-0" />;
}
