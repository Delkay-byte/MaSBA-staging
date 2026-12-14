export function nowIso(): string {
  return new Date().toISOString();
}

export function newOpaqueId(prefix: string): string {
  const random =
    globalThis.crypto && 'randomUUID' in globalThis.crypto
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const DEFAULT_ASSESSMENT_COMPONENTS = [
  { name: 'Test 1', kind: 'ca' as const, max: 20, order: 1 },
  { name: 'Group Work', kind: 'ca' as const, max: 10, order: 2 },
  { name: 'Test 2', kind: 'ca' as const, max: 10, order: 3 },
  { name: 'Project Work', kind: 'ca' as const, max: 10, order: 4 },
  { name: 'Terminal Exam', kind: 'exam' as const, max: 100, order: 5 },
];

export const DEFAULT_EXAM_SCALE_MAX = 50;
