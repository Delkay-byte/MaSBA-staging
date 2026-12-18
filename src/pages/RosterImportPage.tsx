import { useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Upload } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field } from '../components/ui';
import { useActiveContext } from '../app/selectors';
import { useClassAccess } from '../app/access';
import { useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { addLearner } from '../data/actions';
import {
  buildRosterImport,
  parseRosterWorkbook,
  suggestRosterMapping,
  type RosterMapping,
  type RosterSheet,
} from '../import/rosterWorkbook';

export function RosterImportPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const cls = context.cls;
  const [sheets, setSheets] = useState<RosterSheet[]>([]);
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [mapping, setMapping] = useState<RosterMapping | null>(null);
  const [busy, setBusy] = useState(false);
  const canManage = Boolean(
    cls &&
    !access.loading &&
    (access.localOnly || !access.shared || access.role === 'class_teacher'),
  );

  const sheet = sheets.find((entry) => entry.name === sheetName) ?? null;
  const preview = useMemo(() => {
    if (!cls || !sheet || !mapping) return null;
    return buildRosterImport({ workspace, classId: cls.id, sheet, mapping });
  }, [workspace, cls, sheet, mapping]);

  const load = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast('Roster workbook must be 10 MB or less.', 'error');
      return;
    }
    setBusy(true);
    try {
      const parsed = parseRosterWorkbook(await file.arrayBuffer());
      setSheets(parsed);
      const first = parsed[0] ?? null;
      setSheetName(first?.name ?? null);
      setMapping(first ? suggestRosterMapping(first) : null);
      toast(`${parsed.length} roster worksheet(s) parsed.`, 'success');
    } catch (error) {
      toast(
        error instanceof Error ? error.message : 'Could not read that roster workbook.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const selectSheet = (name: string) => {
    setSheetName(name);
    const next = sheets.find((entry) => entry.name === name);
    if (next) setMapping(suggestRosterMapping(next));
  };

  const commit = async () => {
    if (!cls || !preview || !canManage) return;
    const rows = preview.rows.flatMap((row) =>
      row.status === 'ready' && (row.gender === 'boy' || row.gender === 'girl')
        ? [{ ...row, gender: row.gender }]
        : [],
    );
    if (rows.length === 0) {
      toast('No new learners to add.', 'warning');
      return;
    }
    setBusy(true);
    try {
      let added = 0;
      store.update((current) => {
        let next = current;
        for (const row of rows) {
          try {
            next = addLearner(next, cls.id, row.fullName, row.gender, {
              admissionNumber: row.admissionNumber || undefined,
            });
            added += 1;
          } catch {
            // A duplicate from a concurrent edit is skipped, not overwritten.
          }
        }
        return next;
      });
      await store.flush();
      toast(
        `${added} learner(s) added to ${cls.name} on this device. Normal workspace sync will send them to school records.`,
        'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Roster import failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!cls) {
    return (
      <>
        <PageHeader
          title="Roster import"
          subtitle="Create canonical learners and admission numbers."
        />
        <EmptyState
          title="No class selected"
          description="Select a class before importing a roster."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Roster import"
        subtitle={`${cls.name} · Learners are created here. SBA marks import never creates learners.`}
        actions={
          <Badge tone={canManage ? 'success' : 'warning'}>
            {canManage ? 'Class Teacher' : 'Read-only'}
          </Badge>
        }
      />
      {!canManage ? (
        <div className="sync-banner warning" role="status">
          Only the Class Teacher can import or change the class roster.
        </div>
      ) : null}
      <div className="stack">
        <Card>
          <CardHead
            title="Roster workbook"
            subtitle="Title and metadata rows are skipped by finding the real header row."
          />
          <label className="btn">
            <Upload size={15} /> Choose roster workbook
            <input
              type="file"
              accept=".xlsx,.xls"
              hidden
              disabled={!canManage}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void load(file);
              }}
            />
          </label>
          {sheets.length ? (
            <div className="row mt-2" style={{ flexWrap: 'wrap' }}>
              {sheets.map((entry) => (
                <button
                  type="button"
                  key={entry.name}
                  className={`btn btn-sm ${entry.name === sheetName ? 'btn-primary' : ''}`}
                  onClick={() => selectSheet(entry.name)}
                >
                  <FileSpreadsheet size={14} /> {entry.name} ({entry.rows.length})
                </button>
              ))}
            </div>
          ) : null}
        </Card>

        {sheet && mapping ? (
          <Card>
            <CardHead
              title="Map roster columns"
              subtitle="Mapping is explicit; no roster position is used as an ID."
            />
            <div className="report-field-grid">
              <Field label="Learner name">
                <select
                  className="select"
                  value={mapping.nameColumn}
                  onChange={(event) => setMapping({ ...mapping, nameColumn: event.target.value })}
                >
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
              <Field label="Admission number">
                <select
                  className="select"
                  value={mapping.admissionColumn ?? ''}
                  onChange={(event) =>
                    setMapping({ ...mapping, admissionColumn: event.target.value || null })
                  }
                >
                  <option value="">None</option>
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
              <Field label="Gender">
                <select
                  className="select"
                  value={mapping.genderColumn ?? ''}
                  onChange={(event) =>
                    setMapping({ ...mapping, genderColumn: event.target.value || null })
                  }
                >
                  <option value="">None (unspecified)</option>
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>
        ) : null}

        {preview ? (
          <Card>
            <CardHead
              title="Roster preview"
              subtitle="Existing learners are never renamed or assigned a new admission number."
            />
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <Badge tone="success">{preview.summary.ready} new</Badge>
              <Badge tone="warning">{preview.summary.existing} existing (skipped)</Badge>
              <Badge tone="danger">{preview.summary.duplicate} duplicate</Badge>
              <Badge tone="danger">{preview.summary.invalid} invalid</Badge>
            </div>
            <div className="table-wrap mt-2" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Name</th>
                    <th>Admission number</th>
                    <th>Gender</th>
                    <th>Status</th>
                    <th>Issues</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={`${row.rowNumber}-${row.fullName}`}>
                      <td>{row.rowNumber}</td>
                      <td>{row.fullName || '—'}</td>
                      <td>{row.admissionNumber || '—'}</td>
                      <td>{row.gender}</td>
                      <td>{row.status}</td>
                      <td>{row.errors.join('; ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="btn btn-primary mt-2"
              type="button"
              disabled={busy || !canManage || preview.summary.ready === 0}
              onClick={() => void commit()}
            >
              <Check size={15} /> Add {preview.summary.ready} new learner(s)
            </button>
          </Card>
        ) : null}
      </div>
    </>
  );
}
