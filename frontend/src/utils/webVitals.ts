import { resolveApiUrl } from '../api/client';

export type WebVitalName = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
export type WebVitalRating = 'good' | 'needs-improvement' | 'poor';

export interface WebVitalMetric {
  name: WebVitalName;
  value: number;
  rating: WebVitalRating;
  path: string;
  navigationType?: 'navigate' | 'reload' | 'back_forward' | 'prerender' | 'unknown';
}

const THRESHOLDS: Record<WebVitalName, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};

export function rateWebVital(name: WebVitalName, value: number): WebVitalRating {
  const [good, poor] = THRESHOLDS[name];
  if (value <= good) return 'good';
  if (value <= poor) return 'needs-improvement';
  return 'poor';
}

export function sanitizeTelemetryPath(pathname: string): string {
  const clean = pathname.split(/[?#]/)[0] || '/';
  // Collapse UUIDs and numeric IDs to preserve privacy, low cardinality, and backend path allowlist
  const normalized = clean
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/id')
    .replace(/\/\d+/g, '/id')
    .replace(/[^a-zA-Z0-9/_-]/g, '');
  return (normalized.startsWith('/') ? normalized : `/${normalized}`).slice(0, 120) || '/';
}

function sendMetric(metric: WebVitalMetric, endpoint: string): void {
  const payload = JSON.stringify(metric);
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const blob = new Blob([payload], { type: 'application/json' });
    navigator.sendBeacon(endpoint, blob);
    return;
  }
  if (typeof fetch === 'function') {
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  }
}

/**
 * Lightweight zero-dependency Core Web Vitals (LCP, INP, CLS, FCP, TTFB) RUM collector.
 * Reports metrics when VITE_RUM_ENABLED=true or VITE_RUM_ENDPOINT is set.
 */
export function initWebVitals(onMetric?: (metric: WebVitalMetric) => void): () => void {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return () => {};
  }

  const rumEnabled =
    import.meta.env.VITE_RUM_ENABLED === 'true' || Boolean(import.meta.env.VITE_RUM_ENDPOINT);
  if (!rumEnabled && !onMetric) {
    return () => {};
  }

  const endpoint = import.meta.env.VITE_RUM_ENDPOINT
    ? String(import.meta.env.VITE_RUM_ENDPOINT)
    : resolveApiUrl('/api/telemetry/web-vitals');

  const navEntry = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  const navigationType =
    (navEntry?.type as WebVitalMetric['navigationType']) || 'unknown';

  const emit = (name: WebVitalName, value: number) => {
    if (!Number.isFinite(value) || value < 0) return;
    const metric: WebVitalMetric = {
      name,
      value: Number(value.toFixed(name === 'CLS' ? 4 : 1)),
      rating: rateWebVital(name, value),
      path: sanitizeTelemetryPath(window.location.pathname),
      navigationType,
    };
    onMetric?.(metric);
    if (rumEnabled) {
      sendMetric(metric, endpoint);
    }
  };

  if (navEntry && navEntry.responseStart > 0) {
    emit('TTFB', navEntry.responseStart);
  }

  const observers: PerformanceObserver[] = [];
  let latestLcp: number | null = null;
  let clsTotal = 0;
  let maxInp = 0;
  let flushed = false;

  const observeSafe = (type: string, cb: (list: PerformanceObserverEntryList) => void) => {
    try {
      const obs = new PerformanceObserver(cb);
      obs.observe({ type, buffered: true } as PerformanceObserverInit);
      observers.push(obs);
    } catch {
      // Unsupported entry type in this browser
    }
  };

  observeSafe('paint', (list) => {
    for (const entry of list.getEntries()) {
      if (entry.name === 'first-contentful-paint') {
        emit('FCP', entry.startTime);
      }
    }
  });

  observeSafe('largest-contentful-paint', (list) => {
    const entries = list.getEntries();
    const last = entries[entries.length - 1];
    if (last) latestLcp = last.startTime;
  });

  observeSafe('layout-shift', (list) => {
    for (const entry of list.getEntries() as Array<
      PerformanceEntry & { value?: number; hadRecentInput?: boolean }
    >) {
      if (!entry.hadRecentInput && typeof entry.value === 'number') {
        clsTotal += entry.value;
      }
    }
  });

  observeSafe('event', (list) => {
    for (const entry of list.getEntries() as Array<
      PerformanceEntry & { interactionId?: number }
    >) {
      if (entry.interactionId && entry.duration > maxInp) {
        maxInp = entry.duration;
      }
    }
  });

  const flush = () => {
    if (flushed) return;
    flushed = true;
    if (latestLcp !== null) emit('LCP', latestLcp);
    emit('CLS', clsTotal);
    if (maxInp > 0) emit('INP', maxInp);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') flush();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', flush);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', flush);
    for (const obs of observers) obs.disconnect();
  };
}
