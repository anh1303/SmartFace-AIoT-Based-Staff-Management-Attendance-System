import { useSearchParams } from 'react-router-dom';

export function useUrlFilters() {
  const [params, setParams] = useSearchParams();
  function update(changes: Record<string, string | null>, replace = true) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      Object.entries(changes).forEach(([key, value]) => {
        if (value !== null) next.set(key, value);
        else next.delete(key);
      });
      return next;
    }, { replace, preventScrollReset: true });
  }
  return { params, update };
}

export function parseDateFilter(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}
