import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Merge, Upload, Users } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Field } from '../components/ui';
import {
  commitImport,
  correctParsedMark,
  parseWorkbook,
  type ImportAnalysis,
  type SheetResolution,
} from '../import/excelImport';
import { formatNumber } from '../lib/format';
import { normalizeName } from '../domain/ids';
import { useSharedClasses, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
import { useClassAccess } from '../app/access';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
export function ImportPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const navigate = useNavigate();
  const sharedClasses = useSharedClasses();
  const googleAuthStatus = useGoogleAuthStatus();
  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [excludedSheets, setExcludedSheets] = useState<Set<string>>(new Set());
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [assignments, setAssignments] = useState<Record<string, Record<string, string>>>({});
  const [spellingDecisions, setSpellingDecisions] = useState<Record<string, 'separate' | 'merge'>>(
    {},
  );
  const [duplicateDecisions, setDuplicateDecisions] = useState<Record<string, 'skip' | 'include'>>(
    {},
  );
  const [targetClassId, setTargetClassId] = useState<string>('new');
  const [className, setClassName] = useState('');
  const [termName, setTermName] = useState('');
  const [onBehalfOf, setOnBehalfOf] = useState('');
  const access = useClassAccess(targetClassId === 'new' ? null : targetClassId);
  const targetSharedClass =
    sharedClasses.classes.find((row) => row.clientId === targetClassId) ?? null;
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
        new Set(result.sheets.filter((s) => s.duplicateOf).map((s) => s.sheetName)),
      );
      setSubjectNames(
        Object.fromEntries(result.sheets.map((sheet) => [sheet.sheetName, sheet.subjectName])),
      );
      setAssignments(
        Object.fromEntries(
          result.sheets.map((sheet) => [
            sheet.sheetName,
            Object.fromEntries(
              sheet.learners.map((learner) => {
                const exact = result.masterNames.find(
                  (name) => name.trim().toUpperCase() === learner.name.trim().toUpperCase(),
                );
                return [learner.name, exact ?? learner.name];
              }),
            ),
          ]),
        ),
      );
      setSpellingDecisions({});
      setDuplicateDecisions({});
      setTargetClassId(workspace.settings.activeClassId ?? 'new');
      setClassName(result.sheets[0]?.className || 'Imported class');
      setTermName(result.sheets[0]?.termName || 'First Term');
      toast(
        `${result.sheets.length} worksheet(s) read. Review before importing.`,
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
  const spellingIssues = useMemo(
    () =>
      (analysis?.rosterIssues ?? [])
        .filter((issue) => issue.kind === 'possible-spelling')
        .map((issue) => ({
          ...issue,
          key: `${issue.sheets[0]}::${issue.names[0]}`,
        })),
    [analysis],
  );
  const unresolvedSpelling = spellingIssues.filter((issue) => !spellingDecisions[issue.key]).length;
  const duplicateSheets = (analysis?.sheets ?? []).filter((sheet) => sheet.duplicateOf);
  const unresolvedDuplicates = duplicateSheets.filter(
    (sheet) => !duplicateDecisions[sheet.sheetName],
  ).length;
  const invalidMarks = includedSheets.flatMap((sheet) =>
    sheet.learners.flatMap((learner) =>
      Object.values(learner.marks)
        .filter((mark) => mark.issue)
        .map((mark) => ({ sheet, learner, mark })),
    ),
  );
  const requireExistingRoster = targetClassId !== 'new';
  const rosterNames = new Set(
    workspace.learners
      .filter((learner) => learner.classId === targetClassId && learner.status === 'active')
      .map((learner) => normalizeName(learner.fullName)),
  );
  const unmatchedRoster = requireExistingRoster
    ? includedSheets.flatMap((sheet) =>
        sheet.learners
          .map((learner) => ({
            sheetName: sheet.sheetName,
            learner,
            assigned: assignments[sheet.sheetName]?.[learner.name] ?? learner.name,
          }))
          .filter((item) => !rosterNames.has(normalizeName(item.assigned))),
      )
    : [];
  const canCommit =
    analysis !== null &&
    analysis.errors.length === 0 &&
    includedSheets.length > 0 &&
    unresolvedSpelling === 0 &&
    unresolvedDuplicates === 0 &&
    invalidMarks.length === 0 &&
    unmatchedRoster.length === 0;
  const decideSpelling = (
    key: string,
    sheetName: string,
    variant: string,
    master: string,
    decision: 'separate' | 'merge',
  ) => {
    setSpellingDecisions((current) => ({ ...current, [key]: decision }));
    setAssignments((current) => ({
      ...current,
      [sheetName]: {
        ...current[sheetName],
        [variant]: decision === 'merge' ? master : variant,
      },
    }));
  };
  const commit = () => {
    if (!analysis) return;
    try {
      const resolutions: SheetResolution[] = includedSheets.map((sheet) => ({
        sheetName: sheet.sheetName,
        include: true,
        subjectName: subjectNames[sheet.sheetName] ?? sheet.subjectName,
        nameAssignments: assignments[sheet.sheetName] ?? {},
      }));
      const uploaderName =
        googleAuthStatus === 'signed-in' && sharedClasses.me?.email
          ? sharedClasses.me.email
          : workspace.settings.teacherName || 'teacher';
      const onBehalfName = onBehalfOf
        ? (assignableTeachers.find((teacher) => teacher.userId === onBehalfOf)?.name ?? onBehalfOf)
        : undefined;
      const result = commitImport(workspace, analysis, resolutions, {
        classId: targetClassId === 'new' ? undefined : targetClassId,
        className,
        termName,
        teacherName: analysis.sheets[0]?.teacherName,
        requireExistingRoster,
        reuseExistingSubjects: true,
        uploadedByName: uploaderName,
        onBehalfOf: canUploadOnBehalf ? onBehalfName : undefined,
      });
      store.update(() => result.workspace);
      toast(
        `Imported ${result.summary.learners} learner(s), ${result.summary.subjects} subject(s) and ${result.summary.marks} mark(s).`,
        'success',
      );
      navigate('/marks');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import failed.', 'error');
    }
  };
  return (
    <>
      <PageHeader
        title="Import workbook"
        subtitle="Read an Excel workbook in this browser. The original file is never modified."
        actions={
          analysis ? (
            <button
              className="btn btn-primary"
              disabled={!canCommit}
              onClick={commit}
              type="button"
              title={canCommit ? 'Import the reviewed data' : 'Resolve the items below first'}
            >
              <CheckCircle2 size={15} /> Import reviewed data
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
          <strong>{busy ? 'Reading workbook…' : 'Drop the Excel workbook here'}</strong>
          <span className="small muted">or click to choose a file · .xlsx or .xls</span>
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
              title="Worksheets"
              subtitle="Choose which sheets to import. Duplicate sheets are never discarded without a decision."
              actions={<Badge>{includedSheets.length} included</Badge>}
            />
            <div className="stack">
              {analysis.sheets.map((sheet) => {
                const included = !excludedSheets.has(sheet.sheetName);
                const invalid = sheet.learners.reduce(
                  (sum, learner) =>
                    sum + Object.values(learner.marks).filter((mark) => mark.issue).length,
                  0,
                );
                return (
                  <div className="import-sheet" key={sheet.sheetName}>
                    <div className="import-sheet-head">
                      <div>
                        <div className="import-sheet-title row">
                          <FileSpreadsheet size={14} /> {sheet.sheetName}
                          {sheet.duplicateOf ? (
                            <Badge tone="warning">Duplicate of {sheet.duplicateOf}</Badge>
                          ) : null}
                          {included ? (
                            <Badge tone="success">Included</Badge>
                          ) : (
                            <Badge>Skipped</Badge>
                          )}
                        </div>
                        <div className="import-sheet-meta">
                          Header row {sheet.headerRow} · {sheet.learners.length} learners ·{' '}
                          {sheet.components.length} components ·{' '}
                          {invalid > 0 ? `${invalid} invalid mark(s)` : 'marks valid'}
                        </div>
                      </div>
                      <div className="row">
                        <button
                          className={`btn btn-sm ${included ? '' : 'btn-primary'}`}
                          onClick={() => {
                            setExcludedSheets((current) => {
                              const next = new Set(current);
                              if (included) next.add(sheet.sheetName);
                              else next.delete(sheet.sheetName);
                              return next;
                            });
                          }}
                          type="button"
                        >
                          {included ? 'Skip sheet' : 'Include sheet'}
                        </button>
                      </div>
                    </div>
                    {included ? (
                      <div className="row" style={{ gap: 12 }}>
                        <Field label="Subject name">
                          <input
                            className="input"
                            value={subjectNames[sheet.sheetName] ?? ''}
                            onChange={(event) =>
                              setSubjectNames((current) => ({
                                ...current,
                                [sheet.sheetName]: event.target.value,
                              }))
                            }
                          />
                        </Field>
                        <div className="small muted">
                          {sheet.components.map((component) => (
                            <div key={component.columnIndex}>
                              {component.name} · max {component.max} ·{' '}
                              {component.kind === 'exam' ? 'examination' : 'continuous assessment'}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {sheet.duplicateOf && !duplicateDecisions[sheet.sheetName] ? (
                      <div className="row-between card flat">
                        <span className="small">
                          This sheet has the same learners and marks as {sheet.duplicateOf}. What
                          should MaSBA do?
                        </span>
                        <span className="row">
                          <button
                            className="btn btn-sm"
                            onClick={() => {
                              setDuplicateDecisions((current) => ({
                                ...current,
                                [sheet.sheetName]: 'skip',
                              }));
                              setExcludedSheets((current) => new Set(current).add(sheet.sheetName));
                            }}
                            type="button"
                          >
                            Merge (skip duplicate)
                          </button>
                          <button
                            className="btn btn-sm"
                            onClick={() => {
                              setDuplicateDecisions((current) => ({
                                ...current,
                                [sheet.sheetName]: 'include',
                              }));
                              setExcludedSheets((current) => {
                                const next = new Set(current);
                                next.delete(sheet.sheetName);
                                return next;
                              });
                            }}
                            type="button"
                          >
                            Keep as separate subject
                          </button>
                        </span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Card>
          {spellingIssues.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Name discrepancies"
                subtitle="Similar names are never merged automatically. Decide each one."
                actions={
                  unresolvedSpelling ? (
                    <Badge tone="warning">{unresolvedSpelling} undecided</Badge>
                  ) : (
                    <Badge tone="success">All decided</Badge>
                  )
                }
              />
              <div className="stack">
                {spellingIssues.map((issue) => {
                  const decision = spellingDecisions[issue.key];
                  return (
                    <div className="import-sheet" key={issue.key}>
                      <div className="small">
                        <strong>{issue.names[0]}</strong> on {issue.sheets[0]} might be the same
                        learner as <strong>{issue.names[1]}</strong>.
                      </div>
                      <div className="row">
                        <button
                          className={`btn btn-sm ${decision === 'separate' ? 'btn-primary' : ''}`}
                          onClick={() =>
                            decideSpelling(
                              issue.key,
                              issue.sheets[0],
                              issue.names[0],
                              issue.names[1],
                              'separate',
                            )
                          }
                          type="button"
                        >
                          Keep separate
                        </button>
                        <button
                          className={`btn btn-sm ${decision === 'merge' ? 'btn-primary' : ''}`}
                          onClick={() =>
                            decideSpelling(
                              issue.key,
                              issue.sheets[0],
                              issue.names[0],
                              issue.names[1],
                              'merge',
                            )
                          }
                          type="button"
                        >
                          <Merge size={13} /> Same learner: use {issue.names[1]}
                        </button>
                        {decision ? (
                          <Badge tone="success">Decided: {decision}</Badge>
                        ) : (
                          <Badge tone="warning">Undecided</Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}
          {invalidMarks.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Marks to correct"
                subtitle="These values are outside the allowed range or are not numbers. Fix them before importing."
                actions={<Badge tone="danger">{invalidMarks.length}</Badge>}
              />
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Sheet</th>
                      <th>Learner</th>
                      <th>Component</th>
                      <th>Problem</th>
                      <th>Corrected value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invalidMarks.map(({ sheet, learner, mark }) => (
                      <tr
                        key={`${sheet.sheetName}:${learner.rowNumber}:${mark.componentColumnIndex}`}
                      >
                        <td>{sheet.sheetName}</td>
                        <td className="name">{learner.name}</td>
                        <td>{mark.componentName}</td>
                        <td className="small" style={{ color: '#ffb4b4' }}>
                          {mark.issue}
                        </td>
                        <td>
                          <input
                            className="input"
                            style={{ width: 110 }}
                            type="number"
                            step="0.1"
                            value={mark.value ?? ''}
                            onChange={(event) => {
                              const value =
                                event.target.value === '' ? null : Number(event.target.value);
                              setAnalysis((current) =>
                                current
                                  ? correctParsedMark(
                                      current,
                                      sheet.sheetName,
                                      learner.rowNumber,
                                      mark.componentColumnIndex,
                                      value,
                                    )
                                  : current,
                              );
                            }}
                            aria-label={`Correct ${learner.name} ${mark.componentName}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
          {unmatchedRoster.length > 0 ? (
            <Card className="mt-4">
              <CardHead
                title="Learners must already be on the class roster"
                subtitle="Marks workbooks never create learners automatically."
              />
              <div className="attention-callout" role="status">
                <div>
                  <strong>
                    <AlertTriangle size={14} /> {unmatchedRoster.length} learner row(s) do not match
                    the selected class roster.
                  </strong>
                  <p className="small">
                    {[...new Set(unmatchedRoster.map((item) => item.assigned))]
                      .slice(0, 8)
                      .join(', ')}
                    {new Set(unmatchedRoster.map((item) => item.assigned)).size > 8 ? '…' : ''}
                  </p>
                  <p className="small">
                    Create or open the class, add these learners on the Learners page using the same
                    names, then import this workbook again.
                  </p>
                </div>
              </div>
            </Card>
          ) : null}
          <Card className="mt-4">
            <CardHead
              title="Where should this go?"
              subtitle="Import into the active class or create a new one."
            />
            <div className="grid grid-3">
              <Field label="Target">
                <select
                  className="select"
                  value={targetClassId}
                  onChange={(event) => setTargetClassId(event.target.value)}
                >
                  {workspace.classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} (existing)
                    </option>
                  ))}
                  <option value="new">Create a new class</option>
                </select>
              </Field>
              {targetClassId === 'new' ? (
                <>
                  <Field label="Class name">
                    <input
                      className="input"
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                    />
                  </Field>
                  <Field label="Term name">
                    <input
                      className="input"
                      value={termName}
                      onChange={(e) => setTermName(e.target.value)}
                    />
                  </Field>
                </>
              ) : (
                <div className="span-2 small muted" style={{ alignSelf: 'end' }}>
                  <Users size={13} /> Marks go into the existing subjects in the selected class.
                  Learners must already be on the class roster. Creating a new class from a workbook
                  adds the learners from that workbook.
                </div>
              )}
            </div>
            {canUploadOnBehalf ? (
              <div className="mt-3">
                <Field
                  label="Prepared by / upload on behalf of"
                  hint="Choose the assigned Subject Teacher when they prepared this workbook but you are uploading it for them. Audit records you as the actual uploader."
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
          <Card className="mt-4">
            <CardHead
              title="Ready to import"
              subtitle="A summary of exactly what will be written."
            />
            <div className="row">
              <Badge tone={canCommit ? 'success' : 'warning'}>
                {canCommit ? 'All checks resolved' : 'Resolve outstanding items'}
              </Badge>
              <Badge>{includedSheets.length} worksheet(s)</Badge>
              <Badge>
                {includedSheets.reduce((sum, sheet) => sum + sheet.learners.length, 0)} learner
                row(s)
              </Badge>
              <Badge>
                {includedSheets.reduce(
                  (sum, sheet) =>
                    sum +
                    sheet.learners.reduce(
                      (markSum, learner) =>
                        markSum +
                        Object.values(learner.marks).filter((mark) => mark.value !== null).length,
                      0,
                    ),
                  0,
                )}{' '}
                mark(s)
              </Badge>
              {unresolvedSpelling ? (
                <Badge tone="warning">{unresolvedSpelling} name decision(s)</Badge>
              ) : null}
              {unresolvedDuplicates ? (
                <Badge tone="warning">{unresolvedDuplicates} duplicate decision(s)</Badge>
              ) : null}
              {invalidMarks.length ? (
                <Badge tone="danger">{invalidMarks.length} invalid mark(s)</Badge>
              ) : null}
            </div>
            {!canCommit ? (
              <p className="hint mt-3">
                <AlertTriangle size={13} /> The import button stays disabled until every duplicate
                and name discrepancy is decided and every invalid mark is corrected.
                {analysis.errors.length
                  ? ` ${analysis.errors.length} workbook error(s) remain.`
                  : ''}
              </p>
            ) : (
              <p className="hint mt-3">
                Marks are imported exactly as reviewed. Nothing is rounded or silently changed.
                {formatNumber(includedSheets.length) ? '' : ''}
              </p>
            )}
          </Card>
        </>
      ) : null}
    </>
  );
}
