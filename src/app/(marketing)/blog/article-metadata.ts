import type { Metadata, ResolvingMetadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MARKETING_OPEN_GRAPH } from '@/lib/seo';
import { ARTICLES, type ArticleKey } from './articles';

export async function articleMetadata(
  key: ArticleKey,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const t = await getTranslations('marketing.blog.articles');
  const article = ARTICLES.find((a) => a.key === key);
  // Redefinir `openGraph` efface l'image du groupe vitrine: on la reprend du parent.
  const images = (await parent).openGraph?.images ?? [];
  return {
    ...(article ? { alternates: { canonical: `/blog/${article.slug}` } } : {}),
    title: t(`${key}.title`),
    description: t(`${key}.metaDescription`),
    openGraph: {
      ...MARKETING_OPEN_GRAPH,
      title: t(`${key}.title`),
      description: t(`${key}.ogDescription`),
      type: 'article',
      publishedTime: article?.date,
      images,
    },
  };
}
