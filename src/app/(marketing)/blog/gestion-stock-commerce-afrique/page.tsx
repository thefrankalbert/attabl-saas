import type { Metadata, ResolvingMetadata } from 'next';
import { BlogArticle } from '@/components/marketing/blog/BlogArticle';
import { articleMetadata } from '../article-metadata';

export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return articleMetadata('stock', parent);
}

export default function ArticleStockPage() {
  return <BlogArticle articleKey="stock" />;
}
