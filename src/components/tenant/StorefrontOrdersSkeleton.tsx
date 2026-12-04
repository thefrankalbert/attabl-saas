/**
 * Light-theme skeleton for the customer order pages (list, detail, confirmation):
 * a header then a few order cards. Route loading fallback, in place of a spinner.
 */
export function StorefrontOrdersSkeleton() {
  return (
    <div className="flex h-full flex-col bg-white animate-pulse" aria-busy="true">
      <div className="flex items-center gap-3 px-4 py-4">
        <div className="h-9 w-9 rounded-full bg-gray-200" />
        <div className="h-5 w-32 rounded bg-gray-200" />
      </div>
      <div className="flex-1 space-y-3 px-4 pt-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-gray-100 p-4">
            <div className="flex items-center justify-between">
              <div className="h-4 w-24 rounded bg-gray-200" />
              <div className="h-6 w-20 rounded-full bg-gray-200" />
            </div>
            <div className="h-3 w-2/3 rounded bg-gray-100" />
            <div className="h-3 w-1/3 rounded bg-gray-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
