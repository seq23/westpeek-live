import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LegalFooter } from "@/components/legal/LegalFooter";
import { WestPeekProductionsLogoHomeLink } from "@/components/brand/WestPeekProductionsLogo";
import { GuideBlock, GuideLine } from "@/components/guides/GuideText";
import { GuideCta } from "@/components/guides/GuideCta";
import { GUIDES, SITE } from "@/lib/guides/content";
import { guideJsonLd } from "@/lib/guides/jsonLd";

type Props = { params: Promise<{ slug: string }> };

const findGuide = (slug: string) => GUIDES.find((g) => g.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = findGuide((await params).slug);
  if (!guide) return {};
  return {
    title: `${guide.title} | West Peek Live`,
    description: guide.description,
    alternates: { canonical: `${SITE}/guides/${guide.slug}` },
  };
}

export default async function GuidePage({ params }: Props) {
  const guide = findGuide((await params).slug);
  if (!guide) notFound();

  return (
    <>
      <main className="min-h-screen bg-brand-ash px-5 py-10 text-brand-black sm:px-8 lg:px-12">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: guideJsonLd(guide) }} />
        <article className="mx-auto max-w-3xl rounded-[2rem] border border-brand-line bg-white p-6 shadow-brand sm:p-10">
          <WestPeekProductionsLogoHomeLink size="md" />
          <nav aria-label="Breadcrumb" className="mt-6 text-sm text-brand-muted">
            <Link href="/" className="inline-flex min-h-[44px] items-center underline-offset-4 hover:underline">West Peek Live</Link>
            {" / "}
            <Link href="/guides" className="inline-flex min-h-[44px] items-center underline-offset-4 hover:underline">Guides</Link>
          </nav>
          <h1 className="mt-2 text-4xl font-black tracking-tight">{guide.h1}</h1>

          <div className="mt-7 rounded-2xl border-l-4 border-brand-orange bg-brand-ash p-5 leading-7">
            <p><GuideLine parts={guide.answer} /></p>
          </div>

          {guide.slug === "run-of-show" ? (
            <a href="/guides/downloads/run-of-show-template.csv" download className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-brand-black px-5 py-3 text-sm font-bold text-white hover:bg-brand-charcoal">
              Download the run of show template (CSV)
            </a>
          ) : null}

          <h2 className="mt-8 text-lg font-black">At a glance</h2>
          <dl className="mt-3 space-y-3 rounded-2xl border border-brand-line p-4 text-sm leading-6">
            {guide.facts.map(([label, value]) => (
              <div key={label}>
                <dt className="font-black">{label}</dt>
                <dd className="text-brand-muted">{value}</dd>
              </div>
            ))}
          </dl>

          {guide.body.map((block, i) => <GuideBlock key={i} block={block} />)}

          <GuideCta />

          <h2 className="mt-10 text-lg font-black">Related guides</h2>
          <ul className="mt-3 space-y-2">
            {guide.related.map((slug) => {
              const other = findGuide(slug);
              if (!other) return null;
              return (
                <li key={slug}>
                  <Link prefetch={false} href={`/guides/${slug}`} className="inline-flex min-h-[44px] items-center font-bold underline underline-offset-4 hover:text-brand-orange">{other.h1}</Link>
                </li>
              );
            })}
          </ul>
        </article>
      </main>
      <LegalFooter variant="standard" />
    </>
  );
}
