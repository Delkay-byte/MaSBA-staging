import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Upload,
  Users,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Field } from '../components/ui';
import {
  commitImport,
  correctParsedMarkText,
  parseWorkbook,
  previewSheetImport,
  type ImportAnalysis,
  type ParsedSheet,
  type SheetImportPreview,
  type SheetResolution,
} from '../import/excelImport';
import {
  useSharedClasses,
  useSync,
  useToast,
  useWorkspaceState,
  useWorkspaceStore,
} from '../app/hooks';
import { useClassAccess } from '../app/access';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';

interface SheetUiState {
  subjectName: string;
  rowAssignments: Record<number, string>;
}

export function ImportPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const { engine, state: syncState } = useSync();
  const toast = useToast();
  const navigate = useNavigate();
  const sharedClasses = useSharedClasses();
  const googleAuthStatus = useGoogleAuthStatus();
  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [excludedSheets, setExcludedSheets] = useState<Set<string>>(new Set());
  const [sheetUi, setSheetUi] = useState<Record<string, SheetUiState>>({});
  const [duplicateDecisions, setDuplicateDecisions] = useState<Record<string, 'skip' | 'include'>>(
    {},
  );
  const [targetClassId, setTargetClassId] = useState<string>('');
  const [onBehalfOf, setOnBehalfOf] = useState('');

  const selectedClassId =
    targetClassId || workspace.settings.activeClassId || workspace.classes[0]?.id || '';
  const access = useClassAccess(selectedClassId || null);
  const targetSharedClass =
    sharedClasses.classes.find((row) => row.clientId === selectedClassId) ?? null;
  const targetProgress = targetSharedClass
    ? (sharedClasses.progressByClassId[targetSharedClass.classId] ?? null)
    : null;
  const assignableTeachers = [
    ...new Map(
      (targetProgress?.subjects ?? [])
        .flatMap((row) => row.teachers)
        .map((teacher) => [teacher.userId, teacher.name] as const),
    ).entries(),
  ].map(([userId, name]) => ({ userId, name }));
  const canUploadOnBehalf = access.role === 'class_teacher' && Boolean(targetSharedClass);

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast('That workbook is larger than 20 MB. Reduce it before importing.', 'error');
      return;
    }
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const result = parseWorkbook(buffer, file.name);
      setAnalysis(result);
      setFileName(file.name);
      setExcludedSheets(
        new Set(result.sheets.filter((sheet) => sheet.duplicateOf).map((sheet) => sheet.sheetName)),
      );
      setSheetUi(
        Object.fromEntries(
          result.sheets.map((sheet) => [
            sheet.sheetName,
            { subjectName: sheet.subjectName, rowAssignments: {} },
          ]),
        ),
      );
      setDuplicateDecisions({});
      setTargetClassId(workspace.settings.activeClassId ?? workspace.classes[0]?.id ?? '');
      setOnBehalfOf('');
      toast(
        `${result.sheets.length} worksheet(s) read. Review the summary before importing.`,
        result.errors.length ? 'warning' : 'success',
      );
    } catch {
      toast('Could not read that workbook. Use a valid .xlsx or .xls file.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const includedSheets = useMemo(
    () => (analysis?.sheets ?? []).filter((sheet) => !excludedSheets.has(sheet.sheetName)),
    [analysis, excludedSheets],
  );
  const duplicateSheets = (analysis?.sheets ?? []).filter((sheet) => sheet.duplicateOf);
  const unresolvedDuplicates = duplicateSheets.filter(
    (sheet) => !duplicateDecisions[sheet.sheetName],
  ).length;

  const previews = useMemo(() => {
    const map = new Map<string, SheetImportPreview>();
    if (!analysis || !selectedClassId) return map;
    for (const sheet of includedSheets) {
      const ui = sheetUi[sheet.sheetName];
      map.set(
        sheet.sheetName,
        previewSheetImport(
          workspace,
          selectedClassId,
          sheet,
          ui?.subjectName?.trim() || sheet.subjectName,
          ui?.rowAssignments ?? {},
        ),
      );
    }
    return map;
  }, [analysis, includedSheets, selectedClassId, sheetUi, workspace]);

  const invalidMarks = includedSheets.flatMap((sheet) =>
    sheet.learners.flatMap((learner) =>
      Object.values(learner.marks)
        .filter((mark) => mark.issue)
        .map((mark) => ({ sheet, learner, mark })),
    ),
  );
  const unresolvedRows = includedSheets.flatMap((sheet) => {
    const preview = previews.get(sheet.sheetName);
    return (preview?.matches ?? [])
      .filter((match) => match.status !== 'matched')
      .map((match) => ({ sheet, match }));
  });
  const duplicateRows = includedSheets.flatMap((sheet) => {
    const preview = previews.get(sheet.sheetName);
    return (preview?.duplicateRows ?? []).map((row) => ({ sheet, row }));
  });
  const excludedRows = includedSheets.flatMap((sheet) =>
    sheet.excludedRows.map((row) => ({ sheet, row })),
  );
  const missingSubjectName = includedSheets.some((sheet) => {
    const name = sheetUi[sheet.sheetName]?.subjectName ?? sheet.subjectName;
    return !name.trim();
  });
  const totalLearnerRows = includedSheets.reduce((sum, sheet) => sum + sheet.learners.length, 0);
  const totalMarksReady = [...previews.values()].reduce((sum, p) => sum + p.marksReady, 0);
  const totalMarksInvalid = [...previews.values()].reduce((sum, p) => sum + p.marksInvalid, 0);
  const totalNewMarks = [...previews.values()].reduce((sum, p) => sum + p.newMarks, 0);
  const totalUpdatedMarks = [...previews.values()].reduce(
    (sum, p) => sum + p.existingMarksUpdated,
    0,
  );
  const totalDuplicates = duplicateRows.length;
  const canCommit =
    analysis !== null &&
    analysis.errors.length === 0 &&
    includedSheets.length > 0 &&
    resolvedClassExists(workspace.classes, selectedClassId) &&
    unresolvedDuplicates === 0 &&
    invalidMarks.length === 0 &&
    unresolvedRows.length === 0 &&
    totalDuplicates === 0 &&
    !missingSubjectName;

  const updateSheetUi = (sheetName: string, patch: Partial<SheetUiState>) => {
    setSheetUi((current) => ({
      ...current,
      [sheetName]: {
        subjectName: current[sheetName]?.subjectName ?? '',
        rowAssignments: current[sheetName]?.rowAssignments ?? {},
        ...patch,
      },
    }));
  };

  const commit = async () => {
    if (!analysis || !canCommit || committing) return;
    setCommitting(true);
    try {
      const resolutions: SheetResolution[] = includedSheets.map((sheet) => ({
        sheetName: sheet.sheetName,
        include: true,
        subjectName: (sheetUi[sheet.sheetName]?.subjectName ?? sheet.subjectName).trim(),
        nameAssignments: {},
        rowAssignments: sheetUi[sheet.sheetName]?.rowAssignments ?? {},
      }));
      const uploaderName =
        googleAuthStatus === 'signed-in' && sharedClasses.me?.email
          ? sharedClasses.me.email
          : workspace.settings.teacherName || 'teacher';
      const onBehalfName = onBehalfOf
        ? (assignableTeachers.find((teacher) => teacher.userId === onBehalfOf)?.name ?? onBehalfOf)
        : undefined;
      const result = commitImport(workspace, analysis, resolutions, {
        classId: selectedClassId,
        teacherName: analysis.sheets[0]?.teacherName,
        schoolName: analysis.sheets[0]?.className
          ? workspace.settings.schoolName
          : workspace.settings.schoolName,
        requireExistingRoster: true,
        reuseExistingSubjects: true,
        uploadedByName: uploaderName,
        onBehalfOf: canUploadOnBehalf ? onBehalfName : undefined,
      });
      store.update(() => result.workspace);
      await store.flush();
      // Local commit is confirmed only when the store reports a saved state.
      let localSaved = false;
      try {
        localSaved = store.getState().status === 'saved';
      } catch {
        localSaved = false;
      }
      if (!localSaved) {
        toast(
          'The import could not be confirmed as saved on this device. Check storage, then review the Marks page before continuing.',
          'error',
        );
        setCommitting(false);
        return;
      }
      let cloudNote = '';
      let cloudTone: 'success' | 'warning' = 'warning';
      if (syncState.status === 'local-only') {
        cloudNote = 'Cloud sync is not connected; the import is saved on this device only.';
      } else if (syncState.status === 'offline') {
        cloudNote = 'You are offline; the import is saved locally and queued for cloud sync.';
      } else {
        try {
          await engine.syncNow();
          const after = engine.getState();
          if (after.status === 'synced' || after.status === 'idle') {
            cloudNote = 'Cloud status: synced.';
            cloudTone = 'success';
          } else {
            cloudNote = `Cloud status: ${after.status}. The import is saved locally and will sync.`;
          }
        } catch {
          cloudNote = 'Cloud sync is pending; the import is saved locally and queued.';
        }
      }
      toast(
        `Imported ${result.summary.learners} learner(s), ${result.summary.subjects} subject(s) and ${result.summary.marks} mark(s). ${cloudNote}`,
        cloudTone,
      );
      navigate('/marks');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import failed.', 'error');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Import marks workbook"
        subtitle="Read a Subject Teacher marks workbook in this browser. The original file is never modified."
        actions={
          analysis ? (
            <button
              className="btn btn-primary"
              disabled={!canCommit || committing}
              onClick={() => void commit()}
              type="button"
              title={canCommit ? 'Import the reviewed marks' : 'Resolve the items below first'}
            >
              <CheckCircle2 size={15} /> {committing ? 'Importing…' : 'Import reviewed marks'}
            </button>
          ) : null
        }
      />
      <Card>
        <label
          data-tour="import-dropzone"
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void loadFile(event.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(event) => {
              void loadFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <span className="empty-icon">
            {busy ? <FileSpreadsheet size={22} /> : <Upload size={22} />}
          </span>
          <strong>{busy ? 'Reading workbook…' : 'Drop the marks workbook here'}</strong>
          <span className="small muted">
            or click to choose a file · .xlsx or .xls · students and classes are never created from
            a marks workbook
          </span>
          {fileName ? <Badge tone="blue">{fileName}</Badge> : null}
        </label>
      </Card>
      {analysis ? (
        <>
          {analysis.errors.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Problems found"
                subtitle="The workbook cannot be imported until these are fixed."
              />
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {analysis.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card className="mt-4">
            <CardHead
              title="Summary first"
              subtitle="Review these totals, then open only the details that need attention."
              actions={
                <Badge tone={canCommit ? 'success' : 'warning'}>
                  {canCommit ? 'Ready to import' : 'Resolve outstanding items'}
                </Badge>
              }
            />
            <div className="row">
              <Badge>{includedSheets.length} worksheet(s)</Badge>
              <Badge>{totalLearnerRows} learner row(s)</Badge>
              <Badge tone={totalMarksReady > 0 ? 'success' : 'default'}>
                {totalMarksReady} mark(s) ready
              </Badge>
              <Badge tone={totalMarksInvalid > 0 ? 'danger' : 'default'}>
                {totalMarksInvalid} invalid mark(s)
              </Badge>
              <Badge tone={unresolvedRows.length > 0 ? 'warning' : 'default'}>
                {unresolvedRows.length} unmatched/ambiguous row(s)
              </Badge>
              <Badge tone={totalDuplicates > 0 ? 'danger' : 'default'}>
                {totalDuplicates} duplicate row(s)
              </Badge>
              <Badge>{totalNewMarks} new mark(s)</Badge>
              <Badge>{totalUpdatedMarks} existing mark(s) to update</Badge>
              {excludedRows.length > 0 ? (
                <Badge tone="blue">{excludedRows.length} summary/note row(s) excluded</Badge>
              ) : null}
              {unresolvedDuplicates > 0 ? (
                <Badge tone="warning">{unresolvedDuplicates} duplicate sheet decision(s)</Badge>
              ) : null}
            </div>
            {!canCommit ? (
              <p className="hint mt-3">
                <AlertTriangle size={13} /> Import stays disabled until every unmatched row is
                confirmed, every duplicate is resolved and every invalid mark is corrected.
              </p>
            ) : (
              <p className="hint mt-3">
                Marks are imported exactly as reviewed with at most 2 decimal places. Nothing is
                rounded or silently changed.
              </p>
            )}
          </Card>
          <Card className="mt-4">
            <CardHead
              title="Where are these marks going?"
              subtitle="Choose an existing class. Marks workbooks never create a class or learner."
            />
            <div className="grid grid-2">
              <Field label="Existing class">
                <select
                  className="select"
                  value={selectedClassId}
                  onChange={(event) => {
                    setTargetClassId(event.target.value);
                    setSheetUi((current) =>
                      Object.fromEntries(
                        Object.entries(current).map(([name, ui]) => [
                          name,
                          { ...ui, rowAssignments: {} },
                        ]),
                      ),
                    );
                  }}
                >
                  {workspace.classes.length === 0 ? (
                    <option value="">No classes exist yet</option>
                  ) : null}
                  {workspace.classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="small muted" style={{ alignSelf: 'end' }}>
                <Users size={13} /> The class must already have its learners on the roster. Create
                the class, add learners or upload a student roster, then import marks.
              </div>
            </div>
            {canUploadOnBehalf ? (
              <div className="mt-3">
                <Field
                  label="Prepared by / upload on behalf of"
                  hint="Choose the assigned Subject Teacher when they prepared this workbook but you are uploading it for them. Audit records you as the actual uploader and them as the preparer."
                >
                  <select
                    className="select"
                    value={onBehalfOf}
                    onChange={(event) => setOnBehalfOf(event.target.value)}
                  >
                    <option value="">No — I prepared and uploaded this workbook</option>
                    {assignableTeachers.map((teacher) => (
                      <option key={teacher.userId} value={teacher.userId}>
                        {teacher.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            ) : null}
          </Card>
          {analysis.sheets.map((sheet) => (
            <SheetReview
              key={sheet.sheetName}
              sheet={sheet}
              included={!excludedSheets.has(sheet.sheetName)}
              preview={includedSheets.includes(sheet) ? previews.get(sheet.sheetName) : undefined}
              ui={
                sheetUi[sheet.sheetName] ?? {
                  subjectName: sheet.subjectName,
                  rowAssignments: {},
                }
              }
              duplicateDecision={duplicateDecisions[sheet.sheetName]}
              onToggleInclude={(include) => {
                setExcludedSheets((current) => {
                  const next = new Set(current);
                  if (include) next.delete(sheet.sheetName);
                  else next.add(sheet.sheetName);
                  return next;
                });
              }}
              onDecideDuplicate={(decision) => {
                setDuplicateDecisions((current) => ({
                  ...current,
                  [sheet.sheetName]: decision,
                }));
                setExcludedSheets((current) => {
                  const next = new Set(current);
                  if (decision === 'skip') next.add(sheet.sheetName);
                  else next.delete(sheet.sheetName);
                  return next;
                });
              }}
              onSubjectName={(value) => updateSheetUi(sheet.sheetName, { subjectName: value })}
              onAssignRow={(rowNumber, learnerId) => {
                const current = sheetUi[sheet.sheetName]?.rowAssignments ?? {};
                const next = { ...current };
                if (learnerId) next[rowNumber] = learnerId;
                else delete next[rowNumber];
                updateSheetUi(sheet.sheetName, { rowAssignments: next });
              }}
              onCorrectMark={(rowNumber, columnIndex, text) =>
                setAnalysis((current) =>
                  current
                    ? correctParsedMarkText(current, sheet.sheetName, rowNumber, columnIndex, text)
                    : current,
                )
              }
            />
          ))}
          {invalidMarks.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Marks to correct"
                subtitle="Each value below is exactly what the workbook supplied. Enter a number between 0 and the component maximum, with at most 2 decimal places."
                actions={<Badge tone="danger">{invalidMarks.length}</Badge>}
              />
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Sheet</th>
                      <th>Learner</th>
                      <th>Component</th>
                      <th>Supplied value</th>
                      <th>Allowed</th>
                      <th>Problem</th>
                      <th>Corrected value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invalidMarks.map(({ sheet, learner, mark }) => {
                      const component = sheet.components.find(
                        (c) => c.columnIndex === mark.componentColumnIndex,
                      );
                      return (
                        <tr
                          key={`${sheet.sheetName}:${learner.rowNumber}:${mark.componentColumnIndex}`}
                        >
                          <td>{sheet.sheetName}</td>
                          <td className="name">{learner.name}</td>
                          <td>{mark.componentName}</td>
                          <td className="mono small">
                            {mark.raw === null || mark.raw === undefined || mark.raw === ''
                              ? '(blank)'
                              : String(mark.raw)}
                          </td>
                          <td className="small muted">
                            0 to {component?.max ?? '?'} · up to 2 decimal places
                          </td>
                          <td className="small" style={{ color: '#ffb4b4' }}>
                            {mark.issue}
                          </td>
                          <td>
                            <input
                              className="input"
                              style={{ width: 120 }}
                              type="text"
                              inputMode="decimal"
                              value={
                                mark.raw === null || mark.raw === undefined ? '' : String(mark.raw)
                              }
                              onChange={(event) =>
                                setAnalysis((current) =>
                                  current
                                    ? correctParsedMarkText(
                                        current,
                                        sheet.sheetName,
                                        learner.rowNumber,
                                        mark.componentColumnIndex,
                                        event.target.value,
                                      )
                                    : current,
                                )
                              }
                              aria-label={`Correct ${learner.name} ${mark.componentName}`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
          {unresolvedRows.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Learners needing confirmation"
                subtitle="Rows are matched by canonical MaSBA learner ID, then admission number, then exact full name. Roster position is never used, and no learner is created from this workbook."
                actions={<Badge tone="warning">{unresolvedRows.length}</Badge>}
              />
              <div className="stack">
                {unresolvedRows.map(({ sheet, match }) => (
                  <div className="import-sheet" key={`${sheet.sheetName}:${match.rowNumber}`}>
                    <div className="small">
                      <strong>{sheet.sheetName}</strong> · row {match.rowNumber} ·{' '}
                      <strong>{match.workbookName}</strong>
                      {match.admissionNumber ? ` · admission ${match.admissionNumber}` : ''}
                      {match.learnerId ? ` · ID ${match.learnerId}` : ''}
                    </div>
                    <p className="small muted">{match.reason}</p>
                    <select
                      className="select"
                      aria-label={`Assign ${match.workbookName} on ${sheet.sheetName} row ${match.rowNumber}`}
                      value={sheetUi[sheet.sheetName]?.rowAssignments?.[match.rowNumber] ?? ''}
                      onChange={(event) =>
                        updateSheetUi(sheet.sheetName, {
                          rowAssignments: {
                            ...(sheetUi[sheet.sheetName]?.rowAssignments ?? {}),
                            ...(event.target.value
                              ? { [match.rowNumber]: event.target.value }
                              : {}),
                          },
                        })
                      }
                    >
                      <option value="">Choose the correct existing learner…</option>
                      {match.candidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.fullName}
                          {candidate.admissionNumber
                            ? ` · ${candidate.admissionNumber}`
                            : ''} · {candidate.id}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
          {totalDuplicates > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Duplicate learner rows"
                subtitle="Each learner may appear only once per subject. Remove or correct the duplicate rows in the workbook and upload again."
                actions={<Badge tone="danger">{totalDuplicates}</Badge>}
              />
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {duplicateRows.map(({ sheet, row }) => (
                  <li key={`${sheet.sheetName}:${row.rowNumber}`}>
                    {sheet.sheetName}: {row.learnerName} appears on row {row.rowNumber} and again on
                    row {row.duplicateOfRow}.
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function resolvedClassExists(classes: { id: string }[], selectedClassId: string): boolean {
  return Boolean(selectedClassId) && classes.some((cls) => cls.id === selectedClassId);
}

interface SheetReviewProps {
  sheet: ParsedSheet;
  included: boolean;
  preview?: SheetImportPreview;
  ui: SheetUiState;
  duplicateDecision?: 'skip' | 'include';
  onToggleInclude: (include: boolean) => void;
  onDecideDuplicate: (decision: 'skip' | 'include') => void;
  onSubjectName: (value: string) => void;
  onAssignRow: (rowNumber: number, learnerId: string) => void;
  onCorrectMark: (rowNumber: number, columnIndex: number, text: string) => void;
}

function SheetReview({
  sheet,
  included,
  preview,
  ui,
  duplicateDecision,
  onToggleInclude,
  onDecideDuplicate,
  onSubjectName,
  onAssignRow,
  onCorrectMark,
}: SheetReviewProps) {
  const invalid = sheet.learners.reduce(
    (sum, learner) => sum + Object.values(learner.marks).filter((mark) => mark.issue).length,
    0,
  );
  const needsAttention =
    included &&
    (invalid > 0 ||
      Boolean(preview && preview.matches.some((match) => match.status !== 'matched')) ||
      Boolean(preview && preview.duplicateRows.length > 0));
  return (
    <Card className="mt-4">
      <CardHead
        title={
          <span className="row">
            <FileSpreadsheet size={14} /> {sheet.sheetName}
          </span>
        }
        subtitle={`Header row ${sheet.headerRow} · ${sheet.learners.length} learner(s) · ${
          sheet.components.length
        } component(s) · ${sheet.excludedRows.length} summary/note row(s) excluded`}
        actions={
          <div className="row">
            {sheet.duplicateOf ? (
              <Badge tone="warning">Duplicate of {sheet.duplicateOf}</Badge>
            ) : null}
            {included ? <Badge tone="success">Included</Badge> : <Badge>Skipped</Badge>}
            <button className="btn btn-sm" onClick={() => onToggleInclude(!included)} type="button">
              {included ? 'Skip sheet' : 'Include sheet'}
            </button>
          </div>
        }
      />
      {sheet.duplicateOf && !duplicateDecision ? (
        <div className="row-between card flat" style={{ marginBottom: 12 }}>
          <span className="small">
            This sheet has the same learners and marks as {sheet.duplicateOf}. What should MaSBA do?
          </span>
          <span className="row">
            <button className="btn btn-sm" onClick={() => onDecideDuplicate('skip')} type="button">
              Merge (skip duplicate)
            </button>
            <button
              className="btn btn-sm"
              onClick={() => onDecideDuplicate('include')}
              type="button"
            >
              Keep as separate subject
            </button>
          </span>
        </div>
      ) : null}
      {included ? (
        <>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <Field
              label="Subject name"
              hint={
                preview?.existingSubjectId
                  ? 'Reuses the existing subject and assessment scheme in this class.'
                  : 'Creates a new subject in this class with its own assessment scheme.'
              }
            >
              <input
                className="input"
                value={ui.subjectName}
                onChange={(event) => onSubjectName(event.target.value)}
              />
            </Field>
            <div className="small muted" style={{ alignSelf: 'end' }}>
              {sheet.components.map((component) => (
                <div key={component.columnIndex}>
                  {component.name} · allowed 0 to {component.max} · up to 2 decimal places ·{' '}
                  {component.kind === 'exam' ? 'examination' : 'continuous assessment'}
                </div>
              ))}
            </div>
          </div>
          {preview ? (
            <div className="row mt-3">
              <Badge tone={preview.marksInvalid ? 'danger' : 'success'}>
                {preview.marksReady} mark(s) ready
              </Badge>
              {preview.marksInvalid ? (
                <Badge tone="danger">{preview.marksInvalid} invalid mark(s)</Badge>
              ) : null}
              <Badge>
                {preview.newMarks} new · {preview.existingMarksUpdated} updated
              </Badge>
              {preview.matches.some((match) => match.status !== 'matched') ? (
                <Badge tone="warning">
                  {preview.matches.filter((match) => match.status !== 'matched').length} row(s) need
                  confirmation
                </Badge>
              ) : (
                <Badge tone="success">All rows matched</Badge>
              )}
            </div>
          ) : null}
          {needsAttention ? (
            <p className="hint mt-2">
              <AlertTriangle size={13} /> Resolve invalid marks or unmatched rows before importing.
            </p>
          ) : null}
          {sheet.excludedRows.length > 0 ? (
            <div className="attention-callout mt-3" role="note">
              <div>
                <strong>
                  {sheet.excludedRows.length} summary or note row(s) were detected and excluded from
                  learner matching.
                </strong>
                <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {sheet.excludedRows.map((row) => (
                    <li key={row.rowNumber}>
                      Row {row.rowNumber}: “{row.label}” —{' '}
                      {row.reason === 'summary' ? 'summary row' : 'note/footer row'}, not a learner.
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          <details className="mt-3">
            <summary className="row" style={{ cursor: 'pointer' }}>
              <ChevronDown size={14} /> Show workbook rows and supplied values (
              {sheet.learners.length} row(s))
            </summary>
            <div className="table-wrap mt-2" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Name in workbook</th>
                    <th>Admission no.</th>
                    <th>Matched learner</th>
                    {sheet.components.map((component) => (
                      <th key={component.columnIndex} className="num">
                        {component.name} (/ {component.max})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheet.learners.map((learner) => {
                    const match = preview?.matches.find(
                      (item) => item.rowNumber === learner.rowNumber,
                    );
                    return (
                      <tr key={learner.rowNumber}>
                        <td>{learner.rowNumber}</td>
                        <td className="name">{learner.name}</td>
                        <td className="mono small">{learner.admissionNumber ?? '—'}</td>
                        <td className="small">
                          {match?.status === 'matched' ? (
                            <>
                              {match.matchedName} <Badge tone="default">{match.method}</Badge>
                            </>
                          ) : (
                            <Badge tone="warning">{match?.status ?? 'unmatched'}</Badge>
                          )}
                          {match?.status !== 'matched' ? (
                            <select
                              className="select mt-2"
                              aria-label={`Assign ${learner.name} row ${learner.rowNumber}`}
                              value={ui.rowAssignments[learner.rowNumber] ?? ''}
                              onChange={(event) =>
                                onAssignRow(learner.rowNumber, event.target.value)
                              }
                            >
                              <option value="">Choose existing learner…</option>
                              {(match?.candidates ?? []).map((candidate) => (
                                <option key={candidate.id} value={candidate.id}>
                                  {candidate.fullName}
                                  {candidate.admissionNumber
                                    ? ` · ${candidate.admissionNumber}`
                                    : ''}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </td>
                        {sheet.components.map((component) => {
                          const mark = learner.marks[component.columnIndex];
                          if (!mark) {
                            return (
                              <td key={component.columnIndex} className="num muted">
                                —
                              </td>
                            );
                          }
                          if (mark.issue) {
                            return (
                              <td key={component.columnIndex} className="num">
                                <span className="mono" style={{ color: '#ffb4b4' }}>
                                  {mark.raw === null || mark.raw === undefined
                                    ? '(blank)'
                                    : String(mark.raw)}
                                </span>
                                <div>
                                  <input
                                    className="input"
                                    style={{ width: 92 }}
                                    type="text"
                                    inputMode="decimal"
                                    value={
                                      mark.raw === null || mark.raw === undefined
                                        ? ''
                                        : String(mark.raw)
                                    }
                                    onChange={(event) =>
                                      onCorrectMark(
                                        learner.rowNumber,
                                        component.columnIndex,
                                        event.target.value,
                                      )
                                    }
                                    aria-label={`Correct ${learner.name} ${component.name}`}
                                  />
                                </div>
                              </td>
                            );
                          }
                          return (
                            <td key={component.columnIndex} className="num mono">
                              {mark.value === null ? '(blank)' : mark.value}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p className="small muted">This worksheet will not be imported.</p>
      )}
    </Card>
  );
}
