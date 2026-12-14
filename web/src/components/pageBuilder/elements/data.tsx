'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Briefcase, CheckCircle2, Clock, Loader2, MapPin, Wallet } from 'lucide-react';
import api from '@/lib/api';
import { trackEvent } from '@/lib/analytics/client';
import { IconBadge, PBButton, RawHtml, clr, colsVars, n, usePB } from '../ui';
import { PBIcon } from '../icons';
import type { ElProps } from './basic';

/* ─── Form ──────────────────────────────────────────────────────────────── */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function FormEl({ node, p }: ElProps) {
  const { editing, slug } = usePB();
  const fields: any[] = Array.isArray(p.fields) ? p.fields : [];
  const [values, setValues] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [serverError, setServerError] = useState('');
  const dark = p.look === 'dark';

  const validate = () => {
    const e: Record<string, string> = {};
    fields.forEach((f, i) => {
      const v = values[i];
      const empty = f.type === 'checkbox' ? !v : !String(v ?? '').trim();
      if (f.required && empty) e[i] = 'This field is required';
      else if (!empty && f.type === 'email' && !EMAIL_RE.test(String(v).trim())) e[i] = 'Enter a valid email address';
      else if (!empty && f.type === 'tel' && String(v).replace(/\D/g, '').length < 7) e[i] = 'Enter a valid phone number';
    });
    if (p.consent && !consent) e.consent = 'Please confirm to continue';
    setErrors(e);
    return !Object.keys(e).length;
  };

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (editing) return;
    if (!validate()) return;
    setState('sending');
    setServerError('');
    try {
      await api.post('/pages/submit', {
        slug, elementId: node.id, website: hp,
        values: fields.map((_, i) => (typeof values[i] === 'boolean' ? (values[i] ? 'Yes' : 'No') : String(values[i] ?? ''))),
      });
      setState('done');
      trackEvent('enquiry_submitted', { via: 'page_form', page: String(slug || '').slice(0, 60) });
      const to = String(p.redirect || '');
      if (to && (to.startsWith('/') || /^https?:\/\//i.test(to))) window.location.href = to;
    } catch (e: any) {
      setServerError(e?.response?.data?.error || 'Something went wrong — please try again.');
      setState('idle');
    }
  }

  const card = p.card === 'card' ? { background: '#fff', color: 'rgb(var(--hp-text))', padding: 'clamp(22px, 4cqi, 36px)', borderRadius: 'var(--hp-radius-card)', boxShadow: '0 1px 2px rgba(8,21,32,.05), 0 30px 60px -30px rgba(8,21,32,.3)' }
    : p.card === 'glass' ? { background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.16)', backdropFilter: 'blur(14px)', padding: 'clamp(22px, 4cqi, 36px)', borderRadius: 'var(--hp-radius-card)' }
      : {};

  if (state === 'done') {
    return (
      <div style={{ ...card, textAlign: 'center', padding: card.padding || 32 }}>
        <span className="pb-ibox-icon pb-shape-circle" style={{ width: 64, height: 64, background: 'rgb(16 185 129 / .12)', color: '#059669', marginBottom: 16 }}><CheckCircle2 size={30} /></span>
        <h3 className="pb-h pb-h-md">{p.successTitle || 'Thank you!'}</h3>
        <p className="pb-muted" style={{ margin: '8px auto 0', maxWidth: 420, lineHeight: 1.6 }}>{p.successText}</p>
      </div>
    );
  }

  const floating = p.labels === 'floating';
  return (
    <div style={card}>
      {p.title && <h3 className="pb-h pb-h-md" style={{ marginBottom: p.intro ? 6 : 20 }}>{p.title}</h3>}
      {p.intro && <p className="pb-muted" style={{ margin: '0 0 22px', lineHeight: 1.6 }}>{p.intro}</p>}
      <form className={`pb-form pb-in-${p.look || 'outlined'}`} onSubmit={submit} noValidate>
        <label className="pb-hp" aria-hidden>Website<input tabIndex={-1} autoComplete="off" value={hp} onChange={e => setHp(e.target.value)} /></label>
        {fields.map((f, i) => {
          const id = `pb-f-${node.id}-${i}`;
          const err = errors[i];
          const set = (v: any) => { setValues(s => ({ ...s, [i]: v })); if (err) setErrors(e => { const x = { ...e }; delete x[i]; return x; }); };
          const ph = floating ? `${f.label}${f.required ? ' *' : ''}` : f.placeholder;
          const options = String(f.options || '').split('\n').map((s: string) => s.trim()).filter(Boolean);
          const common = { id, className: `pb-input ${err ? 'is-error' : ''}`, 'aria-invalid': !!err, 'aria-describedby': err ? `${id}-e` : undefined };
          let input: React.ReactNode;
          if (f.type === 'textarea') input = <textarea {...common} rows={4} placeholder={ph} value={values[i] ?? ''} onChange={e => set(e.target.value)} maxLength={4000} />;
          else if (f.type === 'select') input = (
            <select {...common} value={values[i] ?? ''} onChange={e => set(e.target.value)}>
              <option value="">{floating ? f.label : f.placeholder || 'Select…'}</option>
              {options.map((o: string) => <option key={o} value={o}>{o}</option>)}
            </select>
          );
          else if (f.type === 'radio') input = (
            <div role="radiogroup" aria-labelledby={`${id}-l`}>
              {options.map((o: string) => (
                <label key={o} className="pb-choice"><input type="radio" name={id} checked={values[i] === o} onChange={() => set(o)} />{o}</label>
              ))}
            </div>
          );
          else if (f.type === 'checkbox') input = (
            <label className="pb-choice" style={{ borderRadius: 12 }}><input type="checkbox" checked={!!values[i]} onChange={e => set(e.target.checked)} />{f.placeholder || f.label}</label>
          );
          else input = <input {...common} type={['email', 'tel', 'date', 'number'].includes(f.type) ? f.type : 'text'} placeholder={ph} value={values[i] ?? ''} onChange={e => set(e.target.value)} maxLength={300}
            autoComplete={f.map === 'email' ? 'email' : f.map === 'phone' ? 'tel' : f.map === 'contactName' ? 'name' : f.map === 'companyName' ? 'organization' : undefined} />;
          return (
            <div key={i} className={f.width === 'half' ? '' : 'is-full'}>
              {!floating && f.type !== 'checkbox' && <label htmlFor={id} id={`${id}-l`} className="pb-label">{f.label}{f.required && <span className="req">*</span>}</label>}
              {input}
              {err && <p id={`${id}-e`} className="pb-err">{err}</p>}
            </div>
          );
        })}
        {p.consent && (
          <div className="is-full">
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '.85rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ marginTop: 3, accentColor: 'rgb(var(--hp-primary))' }} />
              <span className="pb-muted">{p.consent}</span>
            </label>
            {errors.consent && <p className="pb-err">{errors.consent}</p>}
          </div>
        )}
        {serverError && <p className="is-full pb-err" role="alert" style={{ fontSize: '.85rem' }}>{serverError}</p>}
        <div className="is-full" style={{ marginTop: 4 }}>
          <button type="submit" disabled={state === 'sending'} className={`pb-btn pb-btn-${p.submitVariant || 'primary'} pb-btn-lg`} style={{ width: p.submitFull ? '100%' : undefined, opacity: state === 'sending' ? 0.75 : 1, color: dark && p.submitVariant === 'outline' ? '#fff' : undefined }}>
            {state === 'sending' && <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />}
            {p.submitLabel || 'Submit'}
          </button>
          {editing && <p className="pb-muted" style={{ fontSize: 12, marginTop: 8 }}>Submissions are disabled in the editor. They arrive in CRM → Enquiries once the page is live.</p>}
        </div>
      </form>
    </div>
  );
}

/* ─── Live jobs ─────────────────────────────────────────────────────────── */

const pretty = (v?: string | null) => String(v || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export function Jobs({ p }: ElProps) {
  const limit = Math.max(1, Math.min(24, n(p.limit, 6)));
  const { data, isLoading } = useQuery({
    queryKey: ['pb-public-jobs', limit],
    queryFn: () => api.get(`/jobs/public?limit=${limit}`).then(r => r.data),
    staleTime: 5 * 60 * 1000,
  });
  const jobs: any[] = (Array.isArray(data) ? data : data?.jobs || []).slice(0, limit);
  return (
    <div>
      {isLoading ? (
        <div className="pb-grid" style={colsVars(p, 'cols', 16)}>
          {Array.from({ length: Math.min(limit, 6) }).map((_, i) => <div key={i} className="pb-card pb-card-bordered" style={{ height: 150, animation: 'pb-pulse 1.4s ease-in-out infinite' }} />)}
        </div>
      ) : !jobs.length ? (
        <div className="pb-card pb-card-filled" style={{ textAlign: 'center', padding: 40 }}>
          <Briefcase size={26} style={{ color: 'var(--pb-gold-text)', margin: '0 auto 10px' }} />
          <p className="pb-muted" style={{ margin: 0 }}>{p.emptyText}</p>
        </div>
      ) : (
        <div className="pb-grid" style={colsVars(p, 'cols', 16)}>
          {jobs.map(j => (
            <a key={j.id} href={`/careers?job=${encodeURIComponent(j.id)}`} className="pb-card pb-card-shadow pb-hover-lift" style={{ display: 'flex', flexDirection: 'column', color: 'rgb(var(--hp-text))', textDecoration: 'none', padding: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 999, background: 'rgb(var(--hp-primary) / .1)', color: 'rgb(var(--hp-primary))' }}>{pretty(j.jobType) || 'Full Time'}</span>
                <ArrowUpRight size={18} style={{ color: 'rgb(var(--hp-muted))' }} />
              </div>
              <h3 className="pb-h pb-h-sm" style={{ marginBottom: 14 }}>{j.title}</h3>
              <div className="pb-muted" style={{ marginTop: 'auto', display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 12.5 }}>
                {(j.location || j.country) && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><MapPin size={13} />{[j.location, j.country].filter(Boolean).join(', ')}</span>}
                {j.experience && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Briefcase size={13} />{j.experience}</span>}
                {j.salaryMin && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Wallet size={13} />{j.currency || 'AED'} {Math.round(j.salaryMin / 1000)}k{j.salaryMax ? `–${Math.round(j.salaryMax / 1000)}k` : '+'}</span>}
                {j.createdAt && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Clock size={13} />{new Date(j.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>}
              </div>
            </a>
          ))}
        </div>
      )}
      {p.ctaLabel && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 28 }}><PBButton b={{ label: p.ctaLabel, href: p.ctaHref, variant: 'outline', icon: 'ArrowRight' }} /></div>}
    </div>
  );
}

/* ─── Custom HTML ───────────────────────────────────────────────────────── */

/** The code is sanitised by the API when the page is saved (no scripts or handlers). */
export function HtmlEl({ p }: ElProps) {
  const { editing } = usePB();
  return <RawHtml style={{ pointerEvents: editing ? 'none' : undefined }} html={String(p.code || '')} />;
}

/* ─── Service cards (published service pages) ───────────────────────────── */

interface SvcCard {
  slug: string; href: string; title: string; tagline: string; summary: string; icon: string; image: string;
  category: string; highlights: string[]; badge: string; accent: string; featured: boolean; order: number;
}

/** Spotlight + tilt follow the pointer through CSS variables, so React never re-renders on move. */
function trackPointer(e: React.PointerEvent<HTMLElement>, tilt: boolean) {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
  el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  if (tilt) {
    el.style.setProperty('--rx', `${((0.5 - y) * 7).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((x - 0.5) * 8).toFixed(2)}deg`);
  }
}
function resetPointer(e: React.PointerEvent<HTMLElement>) {
  e.currentTarget.style.removeProperty('--rx');
  e.currentTarget.style.removeProperty('--ry');
}

export function ServicesEl({ p }: ElProps) {
  const { editing, slug } = usePB();
  const limit = Math.max(1, Math.min(24, n(p.limit, 12)));
  const { data, isLoading } = useQuery({
    queryKey: ['pb-public-services'],
    queryFn: () => api.get('/pages/services').then(r => r.data),
    staleTime: 60 * 1000,
  });
  let cards: SvcCard[] = Array.isArray(data) ? data : [];
  const only = String(p.only || '').split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean);
  if (only.length) cards = only.map(s => cards.find(c => c.slug === s)).filter(Boolean) as SvcCard[];
  if (p.category) cards = cards.filter(c => c.category.toLowerCase() === String(p.category).trim().toLowerCase());
  if (p.excludeCurrent && slug) cards = cards.filter(c => c.slug !== slug);
  cards = cards.slice(0, limit);

  const layout = String(p.layout || 'cards');
  const fx = String(p.hoverFx || 'spotlight');
  const accent = clr(p.accent);
  const vars: React.CSSProperties = { ...colsVars(p, 'cols', n(p.gap, 20)), ...(accent ? { ['--svc-accent-el' as any]: accent } : {}) };
  const fxCls = `pb-svc-fx-${fx}`;
  const move = fx === 'spotlight' || fx === 'tilt' ? (e: React.PointerEvent<HTMLElement>) => trackPointer(e, fx === 'tilt') : undefined;
  const leave = fx === 'tilt' ? resetPointer : undefined;
  const link = (c: SvcCard) => (editing ? undefined : c.href);
  const aspect = p.aspect && p.aspect !== 'auto' ? String(p.aspect) : '4/3';

  if (isLoading) {
    return (
      <div className="pb-grid" style={vars}>
        {Array.from({ length: Math.min(limit, 6) }).map((_, i) => <div key={i} className="pb-card pb-card-bordered" style={{ height: 220, animation: 'pb-pulse 1.4s ease-in-out infinite' }} />)}
      </div>
    );
  }
  if (!cards.length) {
    return (
      <div className="pb-card pb-card-filled" style={{ textAlign: 'center', padding: 40 }}>
        <PBIcon name="LayoutGrid" size={26} style={{ color: 'var(--pb-gold-text)', margin: '0 auto 10px' }} />
        <p className="pb-muted" style={{ margin: 0 }}>{editing ? 'Publish pages with the type “Service page” and they will be listed here.' : p.emptyText}</p>
      </div>
    );
  }

  const meta = (c: SvcCard, dark = false) => (
    <>
      {p.showCategory && c.category && <span className={`pb-svc-cat ${dark ? 'is-dark' : ''}`}>{c.category}</span>}
      <h3 className="pb-h pb-h-sm pb-svc-title">{c.title}</h3>
      {p.showTagline && c.tagline && <p className="pb-svc-tagline">{c.tagline}</p>}
    </>
  );
  const body = (c: SvcCard) => (
    <>
      {p.showSummary && c.summary && <p className="pb-muted pb-svc-summary">{c.summary}</p>}
      {p.showHighlights && c.highlights.length > 0 && (
        <ul className="pb-svc-hl">{c.highlights.slice(0, 4).map((h, i) => <li key={i}><CheckCircle2 size={14} />{h}</li>)}</ul>
      )}
    </>
  );
  const more = (dark = false) => p.linkLabel ? <span className={`pb-svc-more ${dark ? 'is-dark' : ''}`}>{p.linkLabel} <ArrowUpRight size={15} /></span> : null;
  const badge = (c: SvcCard) => p.showBadge && c.badge ? <span className="pb-svc-badge">{c.badge}</span> : null;
  const icon = (c: SvcCard, look: string = 'gradient') => p.showIcon ? <IconBadge name={c.icon} size={22} shape="rounded" look={look} bg={c.accent || accent} className="pb-svc-icon" /> : null;
  const cardStyle = (c: SvcCard): React.CSSProperties => (c.accent ? { ['--svc-accent' as any]: c.accent } : {});

  let content: React.ReactNode;
  if (layout === 'overlay' || layout === 'bento') {
    content = (
      <div className={layout === 'bento' ? 'pb-svc-bento' : 'pb-grid'} style={vars}>
        {(() => {
          const isBig = (c: typeof cards[number], i: number) => layout === 'bento' && (c.featured || (i === 0 && !cards.some(x => x.featured)));
          // Stretch the last bento tile so the final row has no empty cells (4 cols desktop, 2 tablet).
          const cells = cards.reduce((t, c, i) => t + (isBig(c, i) ? 4 : 1), 0);
          const d = cells % 4, last = cards.length - 1;
          const tailVars = { '--ls-d': d ? `span ${5 - d}` : 'auto', '--ls-t': cells % 2 ? 'span 2' : 'auto' } as React.CSSProperties;
          return cards.map((c, i) => {
          const big = isBig(c, i);
          const tail = layout === 'bento' && i === last && !big && i > 0;
          return (
            <a key={c.slug} href={link(c)} onPointerMove={move} onPointerLeave={leave}
              className={`pb-svc pb-svc-tile ${fxCls} ${big ? 'is-big' : ''} ${tail ? 'is-tail' : ''}`} style={{ ...cardStyle(c), ...(tail ? tailVars : {}), ...(layout === 'overlay' ? { aspectRatio: aspect } : {}) }}>
              {c.image ? <img src={c.image} alt="" loading="lazy" className="pb-svc-img" /> : <span className="pb-svc-img pb-svc-img-fallback" />}
              <span className="pb-svc-shade" />
              {badge(c)}
              <div className="pb-svc-tile-body">
                {p.showIcon && <span className="pb-svc-tile-icon"><PBIcon name={c.icon} fallback="Briefcase" size={20} /></span>}
                {meta(c, true)}
                {p.showSummary && c.summary && <p className="pb-svc-tile-summary">{c.summary}</p>}
                {more(true)}
              </div>
            </a>
          );
          });
        })()}
      </div>
    );
  } else if (layout === 'list') {
    content = (
      <div className="pb-svc-list" style={vars}>
        {cards.map((c, i) => (
          <a key={c.slug} href={link(c)} onPointerMove={move} onPointerLeave={leave} className={`pb-svc pb-svc-row pb-card pb-card-${p.card || 'bordered'} ${fxCls}`} style={cardStyle(c)}>
            <span className="pb-svc-num">{String(i + 1).padStart(2, '0')}</span>
            {icon(c, 'soft')}
            <div className="pb-svc-row-main">{meta(c)}{p.showSummary && c.summary && <p className="pb-muted pb-svc-summary">{c.summary}</p>}</div>
            {badge(c)}
            <span className="pb-svc-row-arrow"><ArrowUpRight size={20} /></span>
          </a>
        ))}
      </div>
    );
  } else if (layout === 'minimal') {
    content = (
      <div className="pb-grid" style={vars}>
        {cards.map(c => (
          <a key={c.slug} href={link(c)} className="pb-svc pb-svc-mini" style={cardStyle(c)}>
            <span className="pb-svc-mini-icon"><PBIcon name={c.icon} fallback="Briefcase" size={18} /></span>
            <span className="pb-svc-mini-title">{c.title}</span>
            <ArrowUpRight size={16} className="pb-svc-mini-arrow" />
          </a>
        ))}
      </div>
    );
  } else {
    const withImage = layout === 'image';
    content = (
      <div className="pb-grid" style={vars}>
        {cards.map(c => (
          <a key={c.slug} href={link(c)} onPointerMove={move} onPointerLeave={leave}
            className={`pb-svc pb-svc-card pb-card pb-card-${p.card || 'shadow'} ${fxCls} ${withImage ? 'has-image' : ''}`} style={cardStyle(c)}>
            {withImage && (
              <div className="pb-svc-media" style={{ aspectRatio: aspect }}>
                {c.image ? <img src={c.image} alt="" loading="lazy" className="pb-svc-img" /> : <span className="pb-svc-img pb-svc-img-fallback" />}
              </div>
            )}
            {badge(c)}
            <div className="pb-svc-card-body">
              {icon(c)}
              {meta(c)}
              {body(c)}
              {more()}
            </div>
            <span className="pb-svc-bar" aria-hidden />
          </a>
        ))}
      </div>
    );
  }

  return (
    <div>
      {content}
      {p.ctaLabel && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 32 }}><PBButton b={{ label: p.ctaLabel, href: p.ctaHref, variant: 'outline', icon: 'ArrowRight' }} /></div>}
    </div>
  );
}
