import JsonLd from '@/components/seo/JsonLd';
import { STATIC_PAGES } from '@/lib/seo/staticPages';
import { getSeoSettings } from '@/server/seo/settings';
import { breadcrumbLd } from '@/server/seo/jsonld';
import CareersClient from './CareersClient';

/** Server shell: breadcrumbs for the careers list; the list itself is a client component. */
export default async function CareersPage() {
  const seo = await getSeoSettings();
  return (
    <>
      <JsonLd data={breadcrumbLd(seo, [{ name: STATIC_PAGES.careers.name, path: STATIC_PAGES.careers.path }])} />
      <CareersClient />
    </>
  );
}
