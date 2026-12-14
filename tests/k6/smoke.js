import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * Gentle static smoke test. No authentication and no writes.
 *
 *   k6 run tests/k6/smoke.js -e BASE_URL=http://localhost:4173
 */
export const options = {
  vus: Number(__ENV.VUS || 1),
  duration: __ENV.DURATION || '5s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE = __ENV.BASE_URL || 'http://localhost:4173';

export default function () {
  const response = http.get(`${BASE}/`);
  check(response, {
    'frontend responds 200': (result) => result.status === 200,
    'HTML shell returned': (result) => String(result.headers['Content-Type']).includes('text/html'),
  });
  sleep(1);
}
