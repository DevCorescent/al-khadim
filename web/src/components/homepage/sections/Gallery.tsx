'use client';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { safeHref, type HomeSection } from '@/lib/homepage/config';
import { mediaUrl } from '@/lib/mediaUrl';
import { Container, HpButton, Section, SectionHeading, sectionTone } from '../primitives';

const list = (v: any) => (Array.isArray(v) ? v : []);

/**
 * Photo mosaic: one large tile and up to four smaller ones, each with an
 * English title, an Arabic word and a caption that slides up on hover.
 * Tiles reveal with a soft zoom as they scroll into view.
 */
export default function Gallery({ s }: { s: HomeSection }) {
  const dark = sectionTone(s) === 'dark';
  const items = list(s.items).filter((x: any) => x?.image || x?.title).slice(0, 5);
  if (!items.length) return null;
  const action = s.ctaLabel ? <HpButton href={s.ctaHref} label={s.ctaLabel} variant={dark ? 'gold' : 'primary'} /> : null;

  const tile = (x: any, i: number) => {
    const img = mediaUrl(x.image);
    const to = safeHref(x.href);
    const big = i === 0;
    const body = (
      <>
        {img
          ? <img src={img} alt={x.alt || x.title || ''} loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-[1.2s] ease-[cubic-bezier(.22,1,.36,1)] group-hover:scale-[1.07]" />
          : <div className="absolute inset-0" style={{ background: 'linear-gradient(150deg, rgb(var(--hp-primary)), rgb(var(--hp-primary-dark)))' }} />}
        <div className="absolute inset-0 bg-gradient-to-t from-hp-ink/80 via-hp-ink/15 to-transparent transition-opacity duration-500 group-hover:opacity-90" />
        {x.arabic && <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-hp-ink/40 to-transparent" />}
        {x.arabic && (
          <p dir="rtl" lang="ar" className={`hp-arabic absolute top-3 right-4 sm:top-4 sm:right-5 font-bold text-white/85 drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)] transition-transform duration-500 group-hover:-translate-y-1 ${big ? 'text-3xl sm:text-4xl' : 'text-2xl'}`}>
            {x.arabic}
          </p>
        )}
        {to && (
          <span className="absolute top-4 left-4 grid place-items-center w-9 h-9 rounded-full bg-white/90 text-hp-ink opacity-0 -translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">
            <ArrowUpRight size={16} />
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6">
          {x.tag && <span className="inline-block mb-2 rounded-full bg-white/15 backdrop-blur px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/90 ring-1 ring-white/25">{x.tag}</span>}
          {x.title && <h3 className={`text-white font-semibold leading-tight ${big ? 'text-2xl sm:text-[28px]' : 'text-lg'}`}>{x.title}</h3>}
          {x.caption && (
            <p className={`text-white/80 text-[13px] leading-relaxed mt-1.5 max-w-md ${big ? '' : 'hidden sm:block lg:max-h-0 lg:opacity-0 lg:group-hover:max-h-24 lg:group-hover:opacity-100'} transition-all duration-500 overflow-hidden`}>
              {x.caption}
            </p>
          )}
        </div>
      </>
    );
    const cls = `hp-reveal-zoom group relative overflow-hidden rounded-hp-card bg-hp-ink shadow-[0_20px_50px_-28px_rgba(8,21,32,0.55)] ${big
      ? 'col-span-2 lg:row-span-2 aspect-[16/11] lg:aspect-auto'
      : 'aspect-[4/5] sm:aspect-[4/3] lg:aspect-auto'}`;
    return to ? <Link key={i} href={to} className={cls}>{body}</Link> : <div key={i} className={cls}>{body}</div>;
  };

  return (
    <Section s={s}>
      <Container>
        <SectionHeading s={s} action={s.align === 'center' ? null : action} />
        <div className="grid grid-cols-2 lg:grid-cols-4 lg:grid-rows-[repeat(2,minmax(0,260px))] gap-3 sm:gap-4">
          {items.map(tile)}
        </div>
        {s.align === 'center' && action && <div className="mt-12 text-center">{action}</div>}
      </Container>
    </Section>
  );
}
