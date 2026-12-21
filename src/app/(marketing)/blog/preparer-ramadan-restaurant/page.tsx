import type { Metadata } from 'next';
import { BlogArticle } from '@/components/marketing/blog/BlogArticle';
import { articleMetadata } from '../article-metadata';

export async function generateMetadata(): Promise<Metadata> {
  return articleMetadata('ramadan');
}

export default function ArticleRamadanPage() {
  return <BlogArticle articleKey="ramadan" />;
}
