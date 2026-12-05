import { notFound } from 'next/navigation';
import { DashboardPreview } from './preview-client';

/**
 * DEV-ONLY design canvas for the restaurant dashboard redesign (Barly layout,
 * real shadcn/ui components, mock data). Returns 404 in production. Lives
 * outside /sites so the auth guard does not redirect it.
 */
// Rendered per request so the CSP nonce reaches the inline scripts.
export const dynamic = 'force-dynamic';

export default function DashboardPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <DashboardPreview />;
}
