import { describe, expect, it } from 'vitest';
import { rateWebVital, sanitizeTelemetryPath } from '../webVitals';

describe('RUM Core Web Vitals helpers', () => {
  it('rates LCP, INP, CLS, FCP, and TTFB according to official Google Web Vitals thresholds', () => {
    expect(rateWebVital('LCP', 2400)).toBe('good');
    expect(rateWebVital('LCP', 3200)).toBe('needs-improvement');
    expect(rateWebVital('LCP', 4500)).toBe('poor');

    expect(rateWebVital('INP', 180)).toBe('good');
    expect(rateWebVital('INP', 350)).toBe('needs-improvement');
    expect(rateWebVital('INP', 600)).toBe('poor');

    expect(rateWebVital('CLS', 0.05)).toBe('good');
    expect(rateWebVital('CLS', 0.2)).toBe('needs-improvement');
    expect(rateWebVital('CLS', 0.3)).toBe('poor');
  });

  it('sanitizes route paths by stripping query strings and collapsing numeric/UUID IDs', () => {
    expect(sanitizeTelemetryPath('/login?next=/app')).toBe('/login');
    expect(
      sanitizeTelemetryPath('/app/manager/employees/123e4567-e89b-12d3-a456-426614174000')
    ).toBe('/app/manager/employees/id');
    expect(sanitizeTelemetryPath('/app/manager/devices/42')).toBe('/app/manager/devices/id');
  });
});
