import { cn } from '@/lib/utils';

/** Reusable browser-chrome frame (3 dots) wrapping a product screenshot. */
export function BrowserFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-trait bg-white dark:bg-nuit',
        className,
      )}
    >
      <div className="flex h-[38px] items-center gap-2 border-b border-trait bg-gris px-3.5">
        <div className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-trait" />
          <span className="h-2.5 w-2.5 rounded-full bg-trait" />
          <span className="h-2.5 w-2.5 rounded-full bg-trait" />
        </div>
      </div>
      {children}
    </div>
  );
}
