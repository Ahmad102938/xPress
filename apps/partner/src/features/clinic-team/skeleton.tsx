/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §8), the UI-R1 skeleton: the profile's loading skeleton in the same layout as the
 * page (title, status strip, 7/5 form and preview, registered details), so nothing moves when the data arrives.
 */
export function ClinicProfileSkeleton() {
  const bar = "animate-pulse rounded-lg bg-line motion-reduce:animate-none";
  return (
    <div aria-busy="true" className="grid gap-3.5 md:gap-6">
      <div className="grid gap-2">
        <div className={`${bar} h-8 w-48`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      <div className="panel grid grid-cols-1 gap-3.5 bg-panel p-4 sm:grid-cols-2 md:gap-5 md:p-5 xl:grid-cols-4 xl:p-6">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="grid gap-2">
            <div className={`${bar} h-4 w-24`} />
            <div className={`${bar} h-12`} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3.5 md:gap-6 lg:grid-cols-12">
        <div className={`panel bg-panel p-4 md:p-5 lg:col-span-7 xl:p-6`}>
          <div className={`${bar} h-6 w-40`} />
          <div className={`${bar} mt-4 h-32 md:mt-6`} />
          <div className={`${bar} mt-3.5 h-11 md:mt-5`} />
        </div>
        <div className={`panel bg-panel p-4 md:p-5 lg:col-span-5 xl:p-6`}>
          <div className={`${bar} h-6 w-48`} />
          <div className={`${bar} mt-4 h-48 md:mt-6`} />
        </div>
      </div>
      <div className="panel grid gap-3 bg-panel p-4 md:p-5 xl:p-6">
        <div className={`${bar} h-6 w-36`} />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${bar} h-11`} />
        ))}
      </div>
    </div>
  );
}
