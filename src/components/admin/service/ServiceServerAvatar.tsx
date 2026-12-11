import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { formatInitials } from './service-status';

export function ServiceServerAvatar({
  name,
  className,
}: {
  name: string | null | undefined;
  className?: string;
}) {
  return (
    <Avatar className={cn('size-7', className)}>
      <AvatarFallback className="bg-app-elevated text-xs text-app-text-secondary">
        {formatInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
