// Loading placeholder for the Service dashboard, same layout as the loaded page:
// four indicator cards, the toolbar, a grid of table cards and the side panel.
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function ServiceManagerSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-1">
              <Skeleton className="h-4 w-24 bg-app-elevated" />
            </CardHeader>
            <CardContent className="space-y-2">
              <Skeleton className="h-7 w-16 bg-app-elevated" />
              <Skeleton className="h-3 w-28 bg-app-elevated" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 w-64 max-w-full bg-app-elevated" />
            <Skeleton className="ml-auto h-8 w-32 bg-app-elevated" />
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-xl bg-app-elevated" />
            ))}
          </div>
        </div>
        <Skeleton className="hidden h-80 rounded-xl bg-app-elevated lg:block" />
      </div>
    </div>
  );
}
