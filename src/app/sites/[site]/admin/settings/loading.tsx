import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function SettingsLoading() {
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex shrink-0 gap-2 border-b border-app-border pb-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-20 sm:w-28" />
        ))}
      </div>
      {Array.from({ length: 2 }).map((_, group) => (
        <Card key={group}>
          <CardContent className="space-y-4 pt-6">
            <Skeleton className="h-5 w-40" />
            {Array.from({ length: 3 }).map((_, row) => (
              <div key={row} className="flex items-center justify-between gap-6">
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-52" />
                </div>
                <Skeleton className="h-9 w-40" />
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
