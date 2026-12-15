import { internalMutation } from './_generated/server';
import { classRole } from './lib/authz';

const FULL = { view: true, enterMarks: true, edit: true, finalize: true };
const SUBJECT = { view: true, enterMarks: true, edit: false, finalize: false };
const READ_ONLY = { view: true, enterMarks: false, edit: false, finalize: false };

/**
 * Idempotent move to the Class Teacher model.
 *
 * Safe to re-run: it only writes rows that still hold legacy values, and it
 * never deletes a class, learner, mark or audit record. Ambiguous classes with
 * several legacy owners keep the earliest accepted membership as Class Teacher
 * and demote the others to Subject Teacher, reporting every case.
 */
export const toClassTeacherModel = internalMutation({
  args: {},
  handler: async (ctx) => {
    const report = {
      memberships: 0,
      invitations: 0,
      ambiguous: [] as string[],
      missing: [] as string[],
    };

    const memberships = await ctx.db.query('classMemberships').collect();
    for (const membership of memberships) {
      const mapped = classRole(membership.role);
      const permissions =
        mapped === 'class_teacher' ? FULL : mapped === 'subject_teacher' ? SUBJECT : READ_ONLY;
      const same =
        membership.role === mapped &&
        membership.permissions.view === permissions.view &&
        membership.permissions.enterMarks === permissions.enterMarks &&
        membership.permissions.edit === permissions.edit &&
        membership.permissions.finalize === permissions.finalize;
      if (same) continue;
      await ctx.db.patch(membership._id, { role: mapped, permissions });
      report.memberships += 1;
    }

    const invitations = await ctx.db.query('invitations').collect();
    for (const invitation of invitations) {
      // Legacy rows were migrated in the transitional deployment.
      const legacy = invitation.role as string;
      if (legacy !== 'subject_teacher' && legacy !== 'viewer') {
        await ctx.db.patch(invitation._id, { role: 'subject_teacher' });
        report.invitations += 1;
      }
    }

    const classes = await ctx.db.query('classes').collect();
    for (const cls of classes) {
      const rows = (
        await ctx.db
          .query('classMemberships')
          .withIndex('by_classId_userId', (q) => q.eq('classId', cls._id))
          .collect()
      ).filter((row) => row.status === 'active');
      const classTeachers = rows.filter((row) => classRole(row.role) === 'class_teacher');
      if (classTeachers.length === 0) {
        report.missing.push(cls._id);
        continue;
      }
      if (classTeachers.length > 1) {
        report.ambiguous.push(cls._id);
        const ordered = [...classTeachers].sort((a, b) =>
          (a.acceptedAt ?? a.createdAt).localeCompare(b.acceptedAt ?? b.createdAt),
        );
        for (const extra of ordered.slice(1)) {
          await ctx.db.patch(extra._id, {
            role: 'subject_teacher',
            permissions: SUBJECT,
          });
        }
      }
    }
    return report;
  },
});
