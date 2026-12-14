/**
 * MaSBA gentle k6 smoke test (BloomCore Tier 1).
 *
 * Read-only GETs against the static app. It never writes or submits a form.
 * Concurrency is deliberately small: 5 VUs for 15s, p(95) < 500 ms, < 1% errors.
 *
 *   k6 run tests/load/smoke.js
 *   BASE_URL=https://<owner>.github.io/<repo>/ k6 run tests/load/smoke.js
 *
 * Not run yet: no deployed target exists.
 */
import { check, sleep } from 'k6';
import http from 'k6/http';
import { Rate } from 'k6/metrics';

export const errorRate = new Rate('errors');

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:48123').replace(/\/+$/, '');
const PATHS = (__ENV.PATHS || '/')
  .split(',')
  .map((path) => path.trim())
  .filter(Boolean);

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || '15s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    errors: ['rate<0.01'],
  },
  setupTimeout: '20s',
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

export function setup() {
  const response = http.get(BASE_URL + '/', { tags: { phase: 'setup' } });
  if (response.status !== 200) {
    throw new Error(`Host not ready: ${BASE_URL} returned ${response.status}`);
  }
}

export default function () {
  for (const path of PATHS) {
    const response = http.get(BASE_URL + path, {
      tags: { path },
      headers: { Accept: 'text/html' },
    });
    const ok = check(response, {
      'status is 200': (r) => r.status === 200,
      'body is HTML': (r) => (r.headers['Content-Type'] || '').includes('text/html'),
      'served in < 1000ms': (r) => r.timings.duration < 1000,
    });
    errorRate.add(!ok);
    sleep(Math.random() * 1 + 0.5);
  }
}
