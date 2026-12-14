import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * Collaboration performance and correctness probes.
 *
 * Requires an authorised deployment that exposes Convex's JSON function API
 * and a short-lived Google ID token for a synthetic test identity. Never put
 * real credentials in this file.
 *
 *   k6 run tests/k6/collab.js \
 *     -e API_URL=https://<dev-deployment>.convex.cloud \
 *     -e AUTH_TOKEN=<synthetic Google ID token> \
 *     -e CLASS_ID=<class id> \
 *     -e SUBJECT_A=<subject client id A> \
 *     -e SUBJECT_B=<subject client id B> \
 *     -e LEARNER_A=<learner client id> \
 *     -e COMPONENT_A=<component client id>
 *
 * Start with `-e VUS=1`, then 5, 10. Stop on errors above 1% or p95 above 500 ms.
 */

const API = __ENV.API_URL || '';
const TOKEN = __ENV.AUTH_TOKEN || '';
const CLASS_ID = __ENV.CLASS_ID || '';
const SUBJECT_A = __ENV.SUBJECT_A || '';
const SUBJECT_B = __ENV.SUBJECT_B || '';
const LEARNER_A = __ENV.LEARNER_A || '';
const COMPONENT_A = __ENV.COMPONENT_A || '';

const conflictRate = new Rate('collab_conflict');
const duplicateRate = new Rate('collab_duplicate');
const rejectedRate = new Rate('collab_rejected');
const writeLatency = new Trend('collab_write_latency', true);
const readLatency = new Trend('collab_read_latency', true);

export const options = {
  scenarios: {
    progress_reads: {
      executor: 'constant-vus',
      exec: 'progressReads',
      vus: Number(__ENV.VUS || 1),
      duration: __ENV.DURATION || '10s',
    },
    marks_different_learners: {
      executor: 'constant-vus',
      exec: 'marksDifferentLearners',
      vus: Number(__ENV.VUS || 1),
      duration: __ENV.DURATION || '10s',
    },
    marks_different_subjects: {
      executor: 'constant-vus',
      exec: 'marksDifferentSubjects',
      vus: Number(__ENV.VUS || 1),
      duration: __ENV.DURATION || '10s',
    },
    same_mark_conflict: {
      executor: 'constant-vus',
      exec: 'sameMarkConflict',
      vus: 1,
      duration: __ENV.DURATION || '10s',
    },
    submissions: {
      executor: 'constant-vus',
      exec: 'submissions',
      vus: 1,
      duration: __ENV.DURATION || '10s',
    },
    replay_probe: {
      executor: 'per-vu-iterations',
      exec: 'replayProbe',
      vus: 1,
      iterations: 2,
      startTime: '2s',
    },
    revoked_teacher: {
      executor: 'per-vu-iterations',
      exec: 'revokedTeacher',
      vus: 1,
      iterations: 2,
      startTime: '3s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    collab_write_latency: ['p(95)<800'],
    collab_read_latency: ['p(95)<500'],
  },
};

function headers() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${TOKEN}`,
  };
}

function query(path, args) {
  return http.post(`${API}/api/query`, JSON.stringify({ path, args, format: 'json' }), {
    headers: headers(),
  });
}

function mutation(path, args) {
  return http.post(`${API}/api/mutation`, JSON.stringify({ path, args, format: 'json' }), {
    headers: headers(),
  });
}

function unique(prefix) {
  return `${prefix}-${__VU}-${__ITER}-${Date.now()}`;
}

function markOperation(subject, value, baseValue) {
  return {
    entityType: 'mark',
    operationId: unique('k6-mark'),
    classId: CLASS_ID,
    entityId: `${subject}:${LEARNER_A}:${COMPONENT_A}`,
    action: 'upsert',
    subjectClientId: subject,
    learnerClientId: LEARNER_A,
    componentClientId: COMPONENT_A,
    value,
    baseValue,
  };
}

function markValue() {
  return Math.round(Math.random() * 19 * 100) / 100;
}

export function progressReads() {
  const started = Date.now();
  const response = query('collab:classProgress', { classId: CLASS_ID });
  readLatency.add(Date.now() - started);
  check(response, { 'progress read ok': (result) => result.status === 200 });
  sleep(0.5);
}

export function marksDifferentLearners() {
  const value = markValue();
  const started = Date.now();
  const response = mutation('collab:applyOperations', {
    operations: [markOperation(SUBJECT_A, value, null)],
  });
  writeLatency.add(Date.now() - started);
  const ok = check(response, {
    'mark write responds': (result) => result.status === 200,
    'mark write applied': (result) => {
      const body = result.json();
      return Array.isArray(body) && ['applied', 'conflict'].includes(body[0]?.status);
    },
  });
  if (!ok) rejectedRate.add(1);
  sleep(0.4);
}

export function marksDifferentSubjects() {
  const value = markValue();
  const started = Date.now();
  const response = mutation('collab:applyOperations', {
    operations: [markOperation(SUBJECT_B, value, null)],
  });
  writeLatency.add(Date.now() - started);
  check(response, { 'second subject write responds': (result) => result.status === 200 });
  sleep(0.4);
}

export function sameMarkConflict() {
  group('two writers, one base value', () => {
    const base = markValue();
    const first = mutation('collab:applyOperations', {
      operations: [markOperation(SUBJECT_A, base, null)],
    });
    const second = mutation('collab:applyOperations', {
      operations: [markOperation(SUBJECT_A, base + 1, null)],
    });
    if (first.status === 200 && second.status === 200) {
      const results = [...first.json(), ...second.json()];
      conflictRate.add(results.some((row) => row.status === 'conflict') ? 1 : 0);
    }
    check(first, { 'first writer responds': (result) => result.status === 200 });
    check(second, { 'second writer responds': (result) => result.status === 200 });
  });
  sleep(0.5);
}

export function submissions() {
  const response = mutation('collab:applyOperations', {
    operations: [
      {
        entityType: 'subjectSubmission',
        operationId: unique('k6-submit'),
        classId: CLASS_ID,
        entityId: `submission:${SUBJECT_A}`,
        action: 'review',
        subjectClientId: SUBJECT_A,
        baseState: 'draft',
        note: 'k6 synthetic review',
      },
    ],
  });
  check(response, { 'submission responds': (result) => result.status === 200 });
  sleep(1);
}

export function revokedTeacher() {
  const token = __ENV.REVOKED_TOKEN || '';
  if (!token) return;
  const response = http.post(
    `${API}/api/mutation`,
    JSON.stringify({
      path: 'collab:applyOperations',
      args: { operations: [markOperation(SUBJECT_A, 3, null)] },
      format: 'json',
    }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } },
  );
  check(response, {
    'revoked teacher is not applied': (result) => {
      if (result.status !== 200) return false;
      const body = result.json();
      return Array.isArray(body) && body[0]?.status !== 'applied';
    },
  });
  sleep(1);
}

export function replayProbe() {
  const operation = markOperation(SUBJECT_A, 5, null);
  const first = mutation('collab:applyOperations', { operations: [operation] });
  const replay = mutation('collab:applyOperations', { operations: [operation] });
  if (replay.status === 200) {
    duplicateRate.add(replay.json()[0]?.status === 'duplicate' ? 1 : 0);
  }
  check(first, { 'original accepted': (result) => result.status === 200 });
  check(replay, { 'replay accepted idempotently': (result) => result.status === 200 });
}
