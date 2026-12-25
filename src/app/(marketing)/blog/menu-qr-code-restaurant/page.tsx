import type { Metadata, ResolvingMetadata } from 'next';
import { BlogArticle } from '@/components/marketing/blog/BlogArticle';
import { articleMetadata } from '../article-metadata';

export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return articleMetadata('qr', parent);
}

export default function ArticleMenuQrPage() {
  return <BlogArticle articleKey="qr" />;
}
