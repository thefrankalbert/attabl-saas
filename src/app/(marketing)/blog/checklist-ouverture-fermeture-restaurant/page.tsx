import type { Metadata, ResolvingMetadata } from 'next';
import { BlogArticle } from '@/components/marketing/blog/BlogArticle';
import { articleMetadata } from '../article-metadata';

export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return articleMetadata('open', parent);
}

export default function ArticleOpenPage() {
  return <BlogArticle articleKey="open" />;
}
