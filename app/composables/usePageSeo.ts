import type { SeoFields } from "~/data/site";

/** Apply the one metadata pattern: canonical, robots, and Open Graph. */
export function usePageSeo(seo: SeoFields): void {
  useSeoMeta({
    title: seo.title,
    description: seo.description,
    robots: seo.robots,
    ogTitle: seo.ogTitle,
    ogDescription: seo.ogDescription,
    ogUrl: seo.ogUrl,
    ogImage: seo.ogImage,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: seo.ogImageAlt,
    ogSiteName: seo.ogSiteName,
    ogType: "website",
    twitterCard: "summary_large_image",
    twitterTitle: seo.ogTitle,
    twitterDescription: seo.ogDescription,
    twitterImage: seo.ogImage,
    twitterImageAlt: seo.ogImageAlt,
  });
  useHead({
    link: [{ rel: "canonical", href: seo.canonical }],
  });
}
