import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

/** Branded 404 for unknown URLs, unpublished pages and closed/removed jobs (replaces Next's bare default). */
// Next.js already adds <meta name="robots" content="noindex"> to every not-found response.
// `robots: null` drops any robots tag inherited from a layout (e.g. /careers sets
// "index, follow"), so the 404 carries exactly one robots tag: noindex.
export const metadata: Metadata = {
  title: 'Page not found',
  robots: null,
};

export default function NotFound() {
  return (
    <>
      <Navbar />
      <main className="pt-[84px] bg-[#F7F5F0] min-h-[70vh] flex items-center">
        <section className="max-w-2xl mx-auto px-5 py-16 text-center">
          <p className="text-[#C3A16A] text-xs md:text-sm font-semibold tracking-widest uppercase mb-3">Error 404</p>
          <h1 className="font-heading text-3xl md:text-5xl font-bold text-[#102638] leading-tight">We couldn&rsquo;t find that page</h1>
          <p className="mt-4 text-gray-600">
            The link may be out of date, or the page has moved. If you were looking for a job, it may have closed.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/" className="inline-flex items-center justify-center rounded-xl bg-[#102638] text-white font-bold px-6 py-3 hover:brightness-110">Go to the homepage</Link>
            <Link href="/careers" className="inline-flex items-center justify-center rounded-xl border border-[#102638]/20 text-[#102638] font-semibold px-6 py-3 hover:border-[#102638]/40">See current jobs</Link>
            <Link href="/contact" className="inline-flex items-center justify-center rounded-xl border border-[#102638]/20 text-[#102638] font-semibold px-6 py-3 hover:border-[#102638]/40">Contact us</Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
