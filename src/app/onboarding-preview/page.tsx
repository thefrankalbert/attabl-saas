import { notFound } from 'next/navigation';
import { OnboardingPreview } from './preview-client';

/**
 * DEV-ONLY design canvas for the onboarding redesign (same visual language as
 * /dashboard-preview, real shadcn/ui components, mock state, nothing saved).
 * Returns 404 in production.
 */
// Rendered per request so the CSP nonce reaches the inline scripts.
export const dynamic = 'force-dynamic';

export default function OnboardingPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <OnboardingPreview />;
}
