'use client';
/**
 * Public-site only extras, mounted once in the root layout:
 *  - first-party page-view tracking (cookie-less, handles client navigations)
 *  - a lightweight cookie-consent banner, shown only when third-party tags
 *    (GA4 / Google Tag Manager / Meta Pixel) are configured in Admin → SEO
 *  - those tags, loaded only after the visitor accepts
 * Nothing here runs on /admin, the portals, previews or sign-in pages.
 */
import { Suspense, useEffect, useState } from 'react';
import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { UNTRACKED_PATH, trackPageview } from '@/lib/analytics/client';
import type { PublicTrackingConfig } from '@/lib/seo/settings';

const CONSENT_KEY = 'ak-consent';
const CONFIG_KEY = 'ak-tracking-config';
type Consent = 'granted' | 'denied' | null;

async function loadConfig(): Promise<PublicTrackingConfig | null> {
  try {
    const cached = sessionStorage.getItem(CONFIG_KEY);
    if (cached) return JSON.parse(cached);
  } catch { /* ignore */ }
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || ''}/api/seo/public`);
    if (!res.ok) return null;
    const cfg = await res.json();
    try { sessionStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
    return cfg;
  } catch {
    return null;
  }
}

function PageviewTracker({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const qs = search?.toString() || '';
  useEffect(() => {
    if (!enabled) return;
    // Let the new page set its <title> first.
    const t = window.setTimeout(trackPageview, 60);
    return () => window.clearTimeout(t);
  }, [enabled, pathname, qs]);
  return null;
}

export default function PublicSiteExtras() {
  const pathname = usePathname() || '/';
  const isPublic = !UNTRACKED_PATH.test(pathname);
  const [cfg, setCfg] = useState<PublicTrackingConfig | null>(null);
  const [consent, setConsent] = useState<Consent>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isPublic || ready) return;
    try { setConsent((localStorage.getItem(CONSENT_KEY) as Consent) || null); } catch { /* ignore */ }
    loadConfig().then(c => { setCfg(c); setReady(true); });
  }, [isPublic, ready]);

  if (!isPublic || !ready) return null;

  // Tracking defaults to on if the config could not be loaded.
  const analyticsOn = cfg ? cfg.analyticsEnabled : true;
  const hasTags = !!cfg && !!(cfg.ga4Id || cfg.gtmId || cfg.metaPixelId);
  const needsConsent = hasTags && cfg!.consentEnabled;
  const tagsAllowed = hasTags && (!needsConsent || consent === 'granted');

  const choose = (c: Exclude<Consent, null>) => {
    try { localStorage.setItem(CONSENT_KEY, c); } catch { /* ignore */ }
    setConsent(c);
  };

  return (
    <>
      <Suspense fallback={null}><PageviewTracker enabled={analyticsOn} /></Suspense>
      {tagsAllowed && <ThirdPartyTags cfg={cfg!} />}
      {needsConsent && consent === null && (
        <div role="dialog" aria-live="polite" aria-label="Cookie consent"
          className="fixed z-[60] left-3 right-3 bottom-[96px] lg:bottom-4 lg:left-4 lg:right-auto lg:max-w-md rounded-2xl border border-[#C3A16A]/30 bg-[#102638] text-[#F7F3EA] shadow-2xl p-4">
          <p className="text-[13px] leading-relaxed text-white/80">
            {cfg!.consentMessage}{' '}
            {cfg!.policyUrl && <a href={cfg!.policyUrl} className="underline text-[#C3A16A]">Privacy policy</a>}
          </p>
          <div className="mt-3 flex gap-2 justify-end">
            <button type="button" onClick={() => choose('denied')}
              className="px-4 py-2 rounded-xl text-[13px] font-semibold text-white/80 hover:text-white border border-white/15 hover:border-white/30">Decline</button>
            <button type="button" onClick={() => choose('granted')}
              className="px-4 py-2 rounded-xl text-[13px] font-bold bg-[#C3A16A] text-[#102638] hover:brightness-105">Accept</button>
          </div>
        </div>
      )}
    </>
  );
}

/** IDs were validated server-side against strict patterns before reaching here. */
function ThirdPartyTags({ cfg }: { cfg: PublicTrackingConfig }) {
  return (
    <>
      {cfg.gtmId && (
        <Script id="ak-gtm" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${cfg.gtmId}');`}
        </Script>
      )}
      {cfg.ga4Id && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${cfg.ga4Id}`} strategy="afterInteractive" />
          <Script id="ak-ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${cfg.ga4Id}');`}
          </Script>
        </>
      )}
      {cfg.metaPixelId && (
        <Script id="ak-meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${cfg.metaPixelId}');fbq('track','PageView');`}
        </Script>
      )}
    </>
  );
}
