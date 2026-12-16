export function ContentSkeleton({ label = 'Đang tải nội dung…' }: { label?: string }) {
  return (
    <div role="status" className="sf-panel space-y-5 p-5">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="h-6 w-1/3 rounded bg-[var(--border-card)]" />
        {[0, 1, 2, 3, 4].map(row => (
          <div key={row} className="flex gap-4 border-t border-[var(--border-card)] pt-4">
            <div className="h-4 w-1/3 rounded bg-[var(--border-card)]" />
            <div className="h-4 w-1/4 rounded bg-[var(--border-card)]" />
            <div className="h-4 w-1/5 rounded bg-[var(--border-card)]" />
          </div>
        ))}
      </div>
    </div>
  );
}
