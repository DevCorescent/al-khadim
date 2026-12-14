/**
 * The brand Open Graph card (1200×630) rendered by next/og: navy field, gold
 * accents, ivory type. Shared by /og (any title) and per-route
 * opengraph-image.tsx files. Only flexbox and inline styles (Satori).
 */
export const OG_SIZE = { width: 1200, height: 630 };

const NAVY = '#102638';
const NAVY_DEEP = '#0B1B29';
const GOLD = '#C3A16A';
const IVORY = '#F7F3EA';

export function OgCard({ title, eyebrow, subtitle, meta }: { title: string; eyebrow?: string; subtitle?: string; meta?: string[] }) {
  const t = title.length > 90 ? `${title.slice(0, 88)}…` : title;
  const size = t.length > 60 ? 58 : t.length > 34 ? 68 : 80;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: `linear-gradient(135deg, ${NAVY} 0%, ${NAVY_DEEP} 100%)`, color: IVORY, padding: '64px 72px', position: 'relative', fontFamily: 'sans-serif' }}>
      {/* corner ornaments */}
      <div style={{ position: 'absolute', top: -160, right: -160, width: 460, height: 460, borderRadius: 9999, border: `2px solid ${GOLD}`, opacity: 0.25, display: 'flex' }} />
      <div style={{ position: 'absolute', top: -90, right: -90, width: 320, height: 320, borderRadius: 9999, border: `2px solid ${GOLD}`, opacity: 0.18, display: 'flex' }} />
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 12, background: GOLD, display: 'flex' }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <div style={{ width: 64, height: 64, borderRadius: 9999, background: GOLD, color: NAVY, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 800 }}>AK</div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: -0.5 }}>Al Khadim</div>
          <div style={{ fontSize: 18, color: GOLD, letterSpacing: 3, textTransform: 'uppercase' }}>HR Consultancy · UAE</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', marginBottom: 'auto', paddingTop: 30 }}>
        {eyebrow && (
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, color: GOLD, letterSpacing: 4, textTransform: 'uppercase', marginBottom: 18 }}>{eyebrow}</div>
        )}
        <div style={{ display: 'flex', fontSize: size, fontWeight: 800, lineHeight: 1.08, letterSpacing: -1.5, maxWidth: 1000 }}>{t}</div>
        {subtitle && (
          <div style={{ display: 'flex', fontSize: 28, lineHeight: 1.35, color: 'rgba(247,243,234,0.72)', marginTop: 22, maxWidth: 980 }}>
            {subtitle.length > 130 ? `${subtitle.slice(0, 128)}…` : subtitle}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: `1px solid rgba(195,161,106,0.35)`, paddingTop: 22, fontSize: 22 }}>
        <div style={{ display: 'flex', gap: 28, color: 'rgba(247,243,234,0.85)' }}>
          {(meta && meta.length ? meta : ['Placement', 'Recruitment', 'Outsourcing', 'Consultancy']).slice(0, 4).map(m => (
            <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 8, height: 8, borderRadius: 9999, background: GOLD, display: 'flex' }} />
              {m}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', color: GOLD, fontWeight: 700 }}>Since 2017</div>
      </div>
    </div>
  );
}
