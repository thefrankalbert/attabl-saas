import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function TablesLoading() {
  return (
    <div className="flex h-full flex-col gap-4 lg:flex-row">
      <Card className="w-full shrink-0 lg:w-72">
        <CardContent className="space-y-2 pt-6">
          <Skeleton className="h-5 w-24" />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
      <Card className="min-w-0 flex-1">
        <CardContent className="space-y-2 pt-6">
          <Skeleton className="h-5 w-40" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
