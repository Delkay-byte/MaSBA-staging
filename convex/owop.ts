import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { isBasicOneToNine, isOwopSubjectName } from './lib/owop';
import { writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';

/**
 * Idempotent, auditable OWOP consistency migration.
 *
 * Dry run is the default unless `dryRun: false` is passed explicitly. It only
 * changes `includeInOverall` for current Basic 1-9 OWOP offerings. Marks,
 * results, historical reports and other subjects are never deleted or
 * rewritten. Running it again reports zero changes.
 */
export const normalizeBasicOwop = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const classes = await ctx.db.query('classes').collect();
    const applicableOfferings: {
      classId: string;
      className: string;
      level: string;
      subjectId: string;
      subjectName: string;
      includeInOverall: boolean;
      marksPreserved: number;
    }[] = [];
    const changes: {
      classId: string;
      className: string;
      level: string;
      subjectId: string;
      subjectName: string;
      from: boolean;
      to: boolean;
    }[] = [];
    let examinedSubjects = 0;
    for (const cls of classes) {
      if (!isBasicOneToNine(cls.level)) continue;
      const subjects = await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .collect();
      examinedSubjects += subjects.length;
      for (const subject of subjects) {
        if (!isOwopSubjectName(subject.name)) continue;
        const marks = await ctx.db
          .query('marks')
          .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
          .collect();
        applicableOfferings.push({
          classId: cls._id,
          className: cls.name,
          level: cls.level,
          subjectId: subject._id,
          subjectName: subject.name,
          includeInOverall: subject.includeInOverall,
          marksPreserved: marks.length,
        });
        if (!subject.includeInOverall) continue;
        changes.push({
          classId: cls._id,
          className: cls.name,
          level: cls.level,
          subjectId: subject._id,
          subjectName: subject.name,
          from: subject.includeInOverall,
          to: false,
        });
        if (!dryRun) {
          const at = nowIso();
          await ctx.db.patch(subject._id, {
            includeInOverall: false,
            updatedAt: at,
            revision: subject.revision + 1,
          });
          const owner = await ctx.db.get(cls.ownerUserId);
          if (owner) {
            await writeAudit(ctx, {
              classId: cls._id,
              actorUserId: cls.ownerUserId,
              action: 'owop.migration.includeInOverall',
              entityType: 'subject',
              entityId: subject._id,
              summary: `Set ${subject.name} to not count towards overall results for ${cls.name} (${cls.level}). Existing marks and reports are preserved.`,
              changedFields: ['includeInOverall'],
              detailsJson: JSON.stringify({ from: true, to: false }),
              operationId: `owop-migration:${subject._id}`,
            });
          }
        }
      }
    }
    return {
      dryRun,
      examinedClasses: classes.length,
      examinedSubjects,
      applicableOfferings,
      changes,
      applied: dryRun ? 0 : changes.length,
    };
  },
});
