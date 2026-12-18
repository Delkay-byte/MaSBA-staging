import type { Workspace } from '../domain/types';
import {
  findAdmissionConflict,
  normalizeAdmissionNumber,
  planGeneratedAdmissionNumbers,
  schoolPrefixFromName,
  validateAdmissionNumberFormat,
} from '../domain/admissionNumbers';

export interface AdmissionReservationContext {
  signedIn: boolean;
  online: boolean;
  reserve?: (
    prefix: string,
    dateKey: string,
    count: number,
  ) => Promise<{ admissionNumbers: string[]; prefix: string; dateKey: string }>;
}

export type ResolvedAdmissionNumbers =
  { ok: true; admissionNumbers: string[]; provisional: boolean } | { ok: false; error: string };

/**
 * Online signed-in teachers use the authoritative server reservation so two
 * devices can never generate the same number. If the cloud is unavailable,
 * a signed-in teacher gets collision-resistant provisional numbers that stay
 * stable after reconnect. Local-only workspaces use readable sequential values.
 */
export async function resolveGeneratedAdmissionNumbers(
  workspace: Workspace,
  schoolName: string,
  count: number,
  ctx: AdmissionReservationContext,
  options: { date?: Date } = {},
): Promise<ResolvedAdmissionNumbers> {
  if (count <= 0) return { ok: true, admissionNumbers: [], provisional: false };
  const prefix = schoolPrefixFromName(schoolName);
  if (!prefix) {
    return {
      ok: false,
      error:
        'Configure the school name in Settings or school setup before generating admission numbers.',
    };
  }
  if (ctx.signedIn && ctx.online && ctx.reserve) {
    const date = options.date ?? new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateKey = `${year}${month}${day}`;
    try {
      const reserved = await ctx.reserve(prefix, dateKey, count);
      const numbers = reserved.admissionNumbers;
      const seen = new Set<string>();
      const valid =
        numbers.length === count &&
        numbers.every((value) => {
          if (validateAdmissionNumberFormat(value)) return false;
          const key = normalizeAdmissionNumber(value);
          if (seen.has(key)) return false;
          seen.add(key);
          return !findAdmissionConflict(workspace, value);
        });
      if (valid) return { ok: true, admissionNumbers: numbers, provisional: false };
    } catch {
      // Fall through to a collision-resistant provisional plan.
    }
    const provisional = planGeneratedAdmissionNumbers(workspace, schoolName, count, {
      date,
      provisional: true,
    });
    if (!provisional.ok) {
      return { ok: false, error: provisional.error };
    }
    return { ok: true, admissionNumbers: provisional.admissionNumbers, provisional: true };
  }
  const plan = planGeneratedAdmissionNumbers(workspace, schoolName, count, {
    date: options.date,
    provisional: ctx.signedIn,
  });
  if (!plan.ok) {
    return { ok: false, error: plan.error };
  }
  return { ok: true, admissionNumbers: plan.admissionNumbers, provisional: plan.provisional };
}
