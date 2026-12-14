'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface TablesVenueSelectProps {
  venues: { id: string; name: string }[];
  venueId: string;
}

/** Venue switcher of the tables page. Hidden when the tenant has a single venue. */
export function TablesVenueSelect({ venues, venueId }: TablesVenueSelectProps) {
  const t = useTranslations('tables');
  const router = useRouter();
  const pathname = usePathname();

  if (venues.length < 2) return null;

  return (
    <Select
      value={venueId}
      onValueChange={(id) => router.replace(`${pathname}?venue=${encodeURIComponent(id)}`)}
    >
      <SelectTrigger
        className="h-8 min-h-[44px] sm:min-h-0 w-56 max-w-full text-xs"
        aria-label={t('venueSelectLabel')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {venues.map((v) => (
          <SelectItem key={v.id} value={v.id}>
            {v.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
