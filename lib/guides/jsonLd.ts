import { SITE, type Guide } from "./content";

/** The publisher is the company: no person is named as author, and no date is claimed. */
export function guideJsonLd(guide: Guide): string {
  const url = `${SITE}/guides/${guide.slug}`;
  const company = { "@type": "Organization", name: "West Peek Productions", url: SITE };
  const data = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: guide.h1,
      description: guide.description,
      mainEntityOfPage: url,
      author: company,
      publisher: company,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "West Peek Live", item: SITE },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE}/guides` },
        { "@type": "ListItem", position: 3, name: guide.h1, item: url },
      ],
    },
  ];
  // "<" is escaped so no text can close the script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
