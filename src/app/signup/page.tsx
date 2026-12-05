import { AuthForm } from '@/components/auth/AuthForm';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthFormSkeleton } from '@/components/auth/AuthFormSkeleton';
import { ClearInviteIntent } from '@/components/auth/ClearInviteIntent';
import { Suspense } from 'react';

export default function SignupPage() {
  return (
    <AuthShell scene="signup">
      <ClearInviteIntent />
      <Suspense fallback={<AuthFormSkeleton />}>
        <AuthForm mode="signup" />
      </Suspense>
    </AuthShell>
  );
}
