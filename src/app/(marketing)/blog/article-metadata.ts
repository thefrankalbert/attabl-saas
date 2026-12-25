import type { Metadata, ResolvingMetadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { marketingOpenGraph } from '@/lib/seo';
import { ARTICLES, articlePublishedAt, type ArticleKey } from './articles';

export async function articleMetadata(
  key: ArticleKey,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const t = await getTranslations('marketing.blog.articles');
  const article = ARTICLES.find((a) => a.key === key);
  // Redefinir `openGraph` efface l'image du groupe vitrine: on la reprend du parent.
  const images = (await parent).openGraph?.images ?? [];
  const description = t(`${key}.metaDescription`);
  return {
    ...(article ? { alternates: { canonical: `/blog/${article.slug}` } } : {}),
    title: t(`${key}.title`),
    description,
    openGraph: {
      ...marketingOpenGraph(await getLocale()),
      title: t(`${key}.title`),
      description,
      type: 'article',
      publishedTime: article && articlePublishedAt(article),
      images,
    },
  };
}
