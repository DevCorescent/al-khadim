'use client';
import { Component, useEffect, useRef, useState } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { fontsHref, normalizeFooter, normalizeHomepage, normalizeNavbar, themeVars, type HomeSection } from '@/lib/homepage/config';
import type { WebsiteContent } from '@/server/siteContent';
import Hero from './sections/Hero';
import {
  About, Awards, Banner, ContentBlock, Cta, CvUpload, Emirates, Faq, Features, Industries,
  Leadership, Logos, Process, Services, Stats, Testimonials,
} from './sections/Content';
import { Candidates, Jobs } from './sections/Live';
import { GlobalHiring, ServiceStrip } from './sections/Showcase';
import Gallery from './sections/Gallery';

const REVEAL_SELECTOR = '.hp-reveal, .hp-reveal-zoom, .hp-reveal-left, .hp-reveal-right, .hp-draw';

const RENDERERS: Record<string, React.ComponentType<{ s: HomeSection }>> = {
  gallery: Gallery,
  hero: Hero, logos: Logos, about: About, stats: Stats, services: Services, process: Process,
  industries: Industries, features: Features, emirates: Emirates, jobs: Jobs, candidates: Candidates,
  testimonials: Testimonials, awards: Awards, leadership: Leadership, cvUpload: CvUpload, faq: Faq,
  cta: Cta, banner: Banner, content: ContentBlock, serviceStrip: ServiceStrip, globalHiring: GlobalHiring,
};

/** One broken section (say, a hand-edited value of the wrong type) must not take the page down. */
class SectionBoundary extends Component<{ id: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.error(`[homepage] section ${this.props.id} failed to render`, err); }
  componentDidUpdate(prev: { children: React.ReactNode }) {
    if (this.state.failed && prev.children !== this.props.children) this.setState({ failed: false });
  }
  render() { return this.state.failed ? null : this.props.children; }
}

export const PREVIEW_MSG = {
  ready: 'hp:ready',     // preview → builder: listening, send the draft
  update: 'hp:update',   // builder → preview: { homepage, navbar, footer }
  select: 'hp:select',   // builder → preview: { id } scroll to and outline a section
  pick: 'hp:pick',       // preview → builder: { id } a section was clicked
} as const;

export default function HomeRenderer({ initial, preview = false }: { initial: WebsiteContent; preview?: boolean }) {
  const [content, setContent] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { homepage, navbar, footer } = content;
  const theme = homepage.theme;

  // Builder preview: take drafts from the parent window, report clicked sections.
  useEffect(() => {
    if (!preview || window.parent === window) return;
    const origin = window.location.origin;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || !e.data || typeof e.data !== 'object') return;
      if (e.data.type === PREVIEW_MSG.update) {
        setContent({
          homepage: normalizeHomepage(e.data.homepage),
          navbar: normalizeNavbar(e.data.navbar),
          footer: normalizeFooter(e.data.footer),
        });
      } else if (e.data.type === 'hp:slide') {
        window.dispatchEvent(new CustomEvent('hp-slide', { detail: Number(e.data.index) || 0 }));
      } else if (e.data.type === PREVIEW_MSG.select) {
        setSelected(e.data.id || null);
        const el = e.data.id && document.querySelector(`[data-hp-section="${CSS.escape(e.data.id)}"]`);
        if (el && e.data.scroll !== false) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Links and forms stay inert in the preview, so a click selects instead of navigating away.
      if (target.closest('a, button[type="submit"]')) e.preventDefault();
      const sec = target.closest('[data-hp-section]') as HTMLElement | null;
      if (sec) window.parent.postMessage({ type: PREVIEW_MSG.pick, id: sec.dataset.hpSection }, origin);
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    window.parent.postMessage({ type: PREVIEW_MSG.ready }, origin);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
    };
  }, [preview]);

  useEffect(() => {
    if (!preview) return;
    document.querySelectorAll('[data-hp-section].hp-selected').forEach(el => el.classList.remove('hp-selected'));
    if (selected) document.querySelector(`[data-hp-section="${CSS.escape(selected)}"]`)?.classList.add('hp-selected');
  }, [preview, selected, content]);

  // Scroll reveal. Elements already on screen are marked visible before the
  // animate class goes on, so nothing above the fold blinks out and back in.
  // Siblings in a grid get a small stagger, and elements that mount later
  // (live jobs / candidates arriving from the API) are picked up as they appear.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (!theme.animations || typeof IntersectionObserver === 'undefined') {
      root.classList.remove('hp-animate');
      return;
    }
    const SEL = REVEAL_SELECTOR.split(',').map(s => `${s.trim()}:not(.is-visible)`).join(',');
    const timers: number[] = [];
    const obs = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add('is-visible');
        obs.unobserve(el);
        // Drop the stagger once revealed, so hover transitions on the same element stay instant.
        if (el.dataset.hpStagger) timers.push(window.setTimeout(() => { el.style.removeProperty('--hp-d'); delete el.dataset.hpStagger; }, 1600));
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    const track = (els: HTMLElement[], initial: boolean) => {
      for (const el of els) {
        if (el.dataset.hpTracked) continue;
        el.dataset.hpTracked = '1';
        if (initial && el.getBoundingClientRect().top < window.innerHeight) { el.classList.add('is-visible'); continue; }
        if (!el.style.getPropertyValue('--hp-d') && el.parentElement) {
          const sibs = Array.from(el.parentElement.children).filter(c => c.matches(REVEAL_SELECTOR));
          const i = sibs.indexOf(el);
          if (sibs.length > 1 && i > 0) { el.style.setProperty('--hp-d', `${Math.min(i, 8) * 80}ms`); el.dataset.hpStagger = '1'; }
        }
        obs.observe(el);
      }
    };
    track(Array.from(root.querySelectorAll<HTMLElement>(SEL)), true);
    root.classList.add('hp-animate');
    const mo = new MutationObserver(() => track(Array.from(root.querySelectorAll<HTMLElement>(SEL)), false));
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      mo.disconnect();
      timers.forEach(t => clearTimeout(t));
      root.querySelectorAll<HTMLElement>('[data-hp-tracked]').forEach(el => { delete el.dataset.hpTracked; });
    };
  }, [theme.animations, content]);

  // Reading progress bar, written straight to the DOM once per frame.
  const progressRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = progressRef.current;
    if (!bar || preview || !theme.animations) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(raf); };
  }, [preview, theme.animations]);

  // Cursor spotlight on .hp-spot cards and a soft tilt on .hp-tilt ones (mouse only).
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !theme.animations) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let last: HTMLElement | null = null;
    const reset = (el: HTMLElement | null) => { if (el) { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); } };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as HTMLElement).closest?.('.hp-spot, .hp-tilt') as HTMLElement | null;
      if (el !== last) { reset(last); last = el; }
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      if (el.classList.contains('hp-tilt')) {
        el.style.setProperty('--rx', `${((0.5 - y) * 6).toFixed(2)}deg`);
        el.style.setProperty('--ry', `${((x - 0.5) * 7).toFixed(2)}deg`);
      }
    };
    const onLeave = () => { reset(last); last = null; };
    root.addEventListener('pointermove', onMove, { passive: true });
    root.addEventListener('pointerleave', onLeave);
    return () => { root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerleave', onLeave); };
  }, [theme.animations]);

  const sections = homepage.sections.filter(s => s.enabled && RENDERERS[s.type]);
  const first = sections[0];
  const heroFirst = first?.type === 'hero';
  const lightHero = first?.layout === 'slider' && first?.heroTone === 'light';
  const overDarkHero = heroFirst && !['split', 'showcase'].includes(first.layout) && !lightHero;
  const topBar = navbar.topBarEnabled;

  return (
    <div ref={rootRef} className={`hp-root bg-hp-surface ${preview ? 'hp-preview' : ''}`} style={themeVars(theme) as React.CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={fontsHref(theme)} />
      {!preview && theme.animations && <div ref={progressRef} aria-hidden className="hp-progress" />}
      <Navbar config={navbar} footerConfig={footer} overDarkHero={overDarkHero} flagStripe={theme.flagStripe} />
      <main>
        {!heroFirst && <div aria-hidden className={topBar ? 'h-[67px] md:h-[103px] lg:h-[111px]' : 'h-[67px] lg:h-[75px]'} />}
        {sections.map(s => {
          const R = RENDERERS[s.type];
          return <SectionBoundary key={s.id} id={s.id}><R s={s} /></SectionBoundary>;
        })}
      </main>
      <Footer config={footer} navConfig={navbar} />
    </div>
  );
}
