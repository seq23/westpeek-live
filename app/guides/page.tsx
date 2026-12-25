import Link from "next/link";
import type { Metadata } from "next";
import { LegalFooter } from "@/components/legal/LegalFooter";
import { WestPeekProductionsLogoHomeLink } from "@/components/brand/WestPeekProductionsLogo";
import { GuideCta } from "@/components/guides/GuideCta";
import { GUIDES, HUB_GROUPS, SITE } from "@/lib/guides/content";

export const metadata: Metadata = {
  title: "Virtual and hybrid event planning guides | West Peek Live",
  description:
    "Plain answers on planning, pricing and running virtual and hybrid events, from West Peek Productions, with published price bands.",
  alternates: { canonical: `${SITE}/guides` },
};

export default function GuidesHubPage() {
  return (
    <>
      <main className="min-h-screen bg-brand-ash px-5 py-10 text-brand-black sm:px-8 lg:px-12">
        <section className="mx-auto max-w-3xl rounded-[2rem] border border-brand-line bg-white p-6 shadow-brand sm:p-10">
          <WestPeekProductionsLogoHomeLink size="md" />
          <p className="mt-6 text-xs font-black uppercase tracking-[0.35em] text-brand-orange">West Peek Productions</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight">Planning guides</h1>
          <p className="mt-4 leading-7 text-brand-muted">
            Plain answers about planning, pricing and running virtual and hybrid events.
          </p>

          <div className="mt-7 rounded-2xl border-l-4 border-brand-orange bg-brand-ash p-5">
            <p className="text-sm font-black">Our published bands (directional, not a quote)</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4"><dt>Webinar, moderated</dt><dd className="font-bold">$2,500 to $7,500</dd></div>
              <div className="flex flex-wrap justify-between gap-x-4"><dt>Summit, conference or hybrid</dt><dd className="font-bold">$10,000 to $50,000 and up</dd></div>
            </dl>
            <p className="mt-3 text-sm">
              Where a job lands:{" "}
              <Link href="/pricing" className="font-bold underline underline-offset-4 hover:text-brand-orange">see what moves a job inside a band</Link>.
            </p>
          </div>

          {HUB_GROUPS.map((group) => (
            <div key={group.title}>
              <h2 className="mt-10 text-2xl font-black tracking-tight">{group.title}</h2>
              <p className="mt-2 text-sm leading-6 text-brand-muted">{group.intro}</p>
              <ul className="mt-4 space-y-3">
                {group.slugs.map((slug) => {
                  const guide = GUIDES.find((g) => g.slug === slug);
                  if (!guide) return null;
                  return (
                    <li key={slug} className="rounded-2xl border border-brand-line p-4">
                      <Link prefetch={false} href={`/guides/${slug}`} className="font-black underline-offset-4 hover:text-brand-orange hover:underline">{guide.h1}</Link>
                      <p className="mt-1 text-sm leading-6 text-brand-muted">{guide.blurb}</p>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <GuideCta />
          <Link href="/" className="mt-8 inline-flex min-h-[44px] items-center text-sm font-bold text-brand-muted underline-offset-4 hover:underline">← Back to West Peek Live</Link>
        </section>
      </main>
      <LegalFooter variant="standard" />
    </>
  );
}
