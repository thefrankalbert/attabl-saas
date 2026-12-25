import type { Metadata, ResolvingMetadata } from 'next';
import { BlogArticle } from '@/components/marketing/blog/BlogArticle';
import { articleMetadata } from '../article-metadata';

export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return articleMetadata('pos', parent);
}

export default function ArticlePosPage() {
  return <BlogArticle articleKey="pos" />;
}
