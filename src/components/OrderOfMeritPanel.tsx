import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, FileCheck2, Printer, RefreshCw } from 'lucide-react';
import { Badge, Card, CardHead, EmptyState, Field, Modal } from '../components/ui';
import { OrderOfMeritSheet } from '../components/OrderOfMeritSheet';
import { useActiveContext } from '../app/selectors';
import { useClassAccess } from '../app/access';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import {
  createOrderOfMeritGateway,
  type CloudOrderOfMeritIssue,
} from '../cloud/orderOfMeritGateway';
import { createSchoolGateway, type SchoolIdentity } from '../cloud/schoolGateway';
import {
  buildOrderOfMerit,
  isValidIssueDate,
  orderOfMeritDateLabel,
  orderOfMeritResultSignature,
  todayLocalIsoDate,
  type OrderOfMeritDocument,
} from '../domain/orderOfMerit';
import {
  addIssuedOrderOfMerit,
  listIssuedOrderOfMerit,
  type IssuedOrderOfMeritRecord,
} from '../offline/reportDb';
import { nowIso } from '../domain/ids';
import { recordOrderOfMeritIssue, updateSettings } from '../data/actions';
import { generateOrderOfMeritPdfBytes, openPdfBytes } from '../lib/issuedPdf';

function checksum(text: string): Promise<string> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then((digest) =>
    Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join(''),
  );
}

function cloudToLocal(row: CloudOrderOfMeritIssue): IssuedOrderOfMeritRecord {
  return {
    issueId: row.issueId,
    previousIssueId: row.previousIssueId ?? undefined,
    version: row.version,
    classId: row.classId,
    termId: row.termId,
    issueDate: row.issueDate,
    snapshotJson: row.snapshotJson,
    checksum: row.checksum,
    templateVersion: row.templateVersion,
    resultSignature: row.resultSignature,
    issuedAt: row.issuedAt,
    issuedBy: row.issuedBy,
    reason: row.reason ?? undefined,
    pdfChecksum: row.pdfChecksum ?? undefined,
    syncState: 'synced',
  };
}

interface PreviewState {
  document: OrderOfMeritDocument;
  issued?: IssuedOrderOfMeritRecord;
}

export function OrderOfMeritPanel() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const auth = useGoogleAuthStatus();
  const toast = useToast();
  const gateway = useMemo(() => createOrderOfMeritGateway(), []);
  const schoolGateway = useMemo(() => createSchoolGateway(), []);
  const cls = context.cls;
  const [issueDate, setIssueDate] = useState(todayLocalIsoDate());
  const [identity, setIdentity] = useState<SchoolIdentity | null>(null);
  const [issued, setIssued] = useState<IssuedOrderOfMeritRecord[]>([]);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [confirm, setConfirm] = useState<{ previous?: IssuedOrderOfMeritRecord } | null>(null);
  const [reissueReason, setReissueReason] = useState('');
  const [busy, setBusy] = useState(false);
  // A body-level print copy: the dialog's fixed, scrollable shell cannot paginate.
  const [printRoot, setPrintRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = window.document.createElement('div');
    root.className = 'oom-print-root';
    window.document.body.appendChild(root);
    setPrintRoot(root);
    return () => {
      root.remove();
    };
  }, []);

  const canManage = Boolean(cls && (access.role === 'class_teacher' || !access.shared));
  const signedIn = auth === 'signed-in';

  const refreshIssued = useCallback(async () => {
    if (!cls) return;
    setIssued(await listIssuedOrderOfMerit(cls.id));
  }, [cls]);

  useEffect(() => {
    void refreshIssued();
  }, [refreshIssued]);

  // The backend copy of the school identity is authoritative when available.
  useEffect(() => {
    if (!cls || !schoolGateway.configured || !signedIn) {
      setIdentity(null);
      return;
    }
    let active = true;
    schoolGateway
      .load(cls.id)
      .then((row) => {
        if (!active) return;
        setIdentity(row);
        if (row?.rankingPolicy && row.rankingPolicy !== workspace.settings.rankingPolicy) {
          store.update((current) => updateSettings(current, { rankingPolicy: row.rankingPolicy }));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cls, schoolGateway, signedIn, store, workspace.settings.rankingPolicy]);

  // Issued documents are cached locally so a reprint works offline.
  useEffect(() => {
    if (!cls || !gateway.configured || !signedIn) return;
    let active = true;
    gateway
      .list(cls.id)
      .then(async (rows) => {
        for (const row of rows) {
          await addIssuedOrderOfMerit(cloudToLocal(row));
        }
        if (active) await refreshIssued();
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cls, gateway, signedIn, refreshIssued]);

  const document = useMemo(() => {
    if (!cls) return null;
    return buildOrderOfMerit(workspace, cls.id, {
      issueDate,
      schoolName: identity?.schoolName,
      schoolSubheading: identity?.schoolSubheading,
    });
  }, [workspace, cls, issueDate, identity]);

  if (!cls || !context.term) {
    return (
      <EmptyState
        title="No class selected"
        description="Select a class before preparing the Order of Merit."
      />
    );
  }

  const official = document?.status === 'official';
  const term = context.term;
  const latest = issued[issued.length - 1];
  const currentSignature = orderOfMeritResultSignature(workspace, cls.id);
  const latestIsStale = Boolean(latest && latest.resultSignature !== currentSignature);

  const issue = async (previous?: IssuedOrderOfMeritRecord) => {
    if (!document || !cls || !term) return;
    if (!official) {
      toast('Official issue needs complete, finalized results.', 'warning');
      return;
    }
    if (!isValidIssueDate(issueDate)) {
      toast('Enter a valid issue date.', 'warning');
      return;
    }
    if (previous && !reissueReason.trim()) {
      toast('Give a reason for the reissue.', 'warning');
      return;
    }
    if (gateway.configured && !signedIn) {
      toast('Sign in to the school records before issuing an official Order of Merit.', 'error');
      return;
    }
    setBusy(true);
    try {
      const issuedAt = nowIso();
      const snapshotJson = JSON.stringify({
        ...document,
        status: 'official',
        issuedAt,
        issuedBy: workspace.settings.teacherName,
        previousIssueId: previous?.issueId ?? null,
        reason: previous ? reissueReason.trim() : null,
      });
      const digest = await checksum(snapshotJson);
      const localIssueId = `oom_${crypto.randomUUID()}`;
      const record: IssuedOrderOfMeritRecord = {
        issueId: localIssueId,
        previousIssueId: previous?.issueId,
        version: issued.reduce((max, row) => Math.max(max, row.version), 0) + 1,
        classId: cls.id,
        termId: term.id,
        issueDate,
        snapshotJson,
        checksum: digest,
        templateVersion: document.templateVersion,
        resultSignature: document.resultSignature,
        issuedAt,
        issuedBy: workspace.settings.teacherName,
        reason: previous ? reissueReason.trim() : undefined,
        syncState: gateway.configured ? 'waiting' : 'local',
      };
      if (gateway.configured) {
        const operationId = `oomissue:${cls.id}:${previous?.issueId ?? 'initial'}:${
          previous ? reissueReason.trim() : 'first'
        }`;
        const pdfBytes = await generateOrderOfMeritPdfBytes({
          ...document,
          status: 'official',
        });
        const upload = await gateway.uploadPdf({ classId: cls.id, bytes: pdfBytes });
        const server = await gateway.issue({
          classId: cls.id,
          termId: term.id,
          issueDate,
          snapshotJson,
          templateVersion: document.templateVersion,
          resultSignature: document.resultSignature,
          pdfStorageId: upload.storageId,
          pdfChecksum: upload.checksum,
          previousIssueId: previous?.issueId,
          reason: previous ? reissueReason.trim() : undefined,
          operationId,
        });
        record.issueId = server.issueId;
        record.version = server.version;
        record.checksum = server.checksum;
        record.issuedAt = server.issuedAt;
        record.pdfChecksum = server.pdfChecksum || upload.checksum;
        record.syncState = 'synced';
      }
      await addIssuedOrderOfMerit(record);
      store.update((current) =>
        recordOrderOfMeritIssue(current, {
          issueId: record.issueId,
          version: record.version,
          issueDate: record.issueDate,
          reason: record.reason,
        }),
      );
      await refreshIssued();
      setConfirm(null);
      setReissueReason('');
      toast(
        record.syncState === 'synced'
          ? `Order of Merit version ${record.version} issued with its exact PDF stored in the school records.`
          : `Order of Merit version ${record.version} saved on this device.`,
        'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Issue failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openIssuedPdf = async (record: IssuedOrderOfMeritRecord) => {
    if (!record.pdfChecksum || record.syncState !== 'synced' || !gateway.configured || !signedIn) {
      toast('An exact stored PDF is available for cloud-issued versions only.', 'warning');
      return;
    }
    try {
      const result = await gateway.fetchIssuedPdf(record.issueId);
      openPdfBytes(result.bytes);
      toast(`Exact issued PDF verified (SHA-256 ${result.checksum.slice(0, 12)}...).`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not retrieve the issued PDF.', 'error');
    }
  };

  const openIssued = async (record: IssuedOrderOfMeritRecord) => {
    try {
      const digest = await checksum(record.snapshotJson);
      if (digest !== record.checksum) {
        toast('This issued snapshot does not match its recorded checksum.', 'error');
        return;
      }
      const parsed = JSON.parse(record.snapshotJson) as OrderOfMeritDocument;
      setPreview({ document: parsed, issued: record });
    } catch {
      toast('This issued snapshot cannot be read.', 'error');
    }
  };

  return (
    <div className="stack">
      <Card>
        <CardHead
          title="Order of Merit"
          subtitle="A4 landscape class document. One row per learner, highest overall position first."
          actions={
            <>
              <Badge tone={official ? 'success' : 'warning'}>
                {official ? 'Official results' : 'Draft / provisional'}
              </Badge>
              <button
                className="btn"
                type="button"
                disabled={!document}
                onClick={() => document && setPreview({ document })}
              >
                <Printer size={15} /> Preview A4 landscape
              </button>
              {canManage ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={!official}
                  onClick={() => setConfirm({ previous: latest })}
                >
                  <FileCheck2 size={15} /> Issue Order of Merit
                </button>
              ) : null}
            </>
          }
        />
        <div className="oom-context-grid">
          <div>
            <span className="oom-context-label">Class</span>
            <strong>{cls.name}</strong>
          </div>
          <div>
            <span className="oom-context-label">Term</span>
            <strong>
              {document?.termLabel} of {document?.academicYear}
            </strong>
          </div>
          <div>
            <span className="oom-context-label">Exam no. in class</span>
            <strong>{document?.numberInClass ?? 0}</strong>
          </div>
          <div>
            <span className="oom-context-label">Subject columns</span>
            <strong>{document?.subjects.length ?? 0}</strong>
          </div>
          <div>
            <span className="oom-context-label">School</span>
            <strong>{document?.schoolName || 'Not configured'}</strong>
            <Link className="oom-context-link" to="/settings">
              Edit in Settings
            </Link>
          </div>
          <Field label="Date of issue">
            <input
              className="input"
              type="date"
              value={issueDate}
              disabled={!canManage}
              onChange={(event) => setIssueDate(event.target.value)}
              aria-label="Date of issue"
            />
          </Field>
        </div>
        {!canManage ? (
          <div className="sync-banner warning" role="status">
            You have read-only access to this class. You can preview the document, but only the
            Class Teacher can issue it.
          </div>
        ) : null}
        {document && !official ? (
          <div className="sync-banner warning" role="status">
            <div>
              <strong>Draft preview only.</strong> Official issue stays blocked until:
            </div>
            <ul className="oom-reasons">
              {document.statusReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {document?.excludedFromTotal.length ? (
          <p className="hint mt-2">
            Shown but not counted in TOTAL or position: {document.excludedFromTotal.join(', ')}.
          </p>
        ) : null}
        {document && !document.totalPositionConsistent ? (
          <div className="sync-banner warning" role="alert">
            <div>
              <strong>TOTAL and POSITION IN CLASS use different rules for this class.</strong> The
              printed TOTAL is the subject sum. The position is MaSBA&apos;s weighted overall rank.
              Official issue stays blocked until the school decides which is authoritative.
            </div>
            {document.totalPositionMismatches.slice(0, 3).map((row) => (
              <div key={row.learnerId}>
                {row.learnerName}: TOTAL {row.total} would rank {row.totalRank}, but the official
                position is {row.position}.
              </div>
            ))}
          </div>
        ) : null}
        <p className="hint mt-2">
          TOTAL is the sum of the subject totals. POSITION IN CLASS uses MaSBA&apos;s canonical
          overall ranking (weighted subject percentages), never a second ranking formula.
        </p>
      </Card>

      <Card>
        <CardHead
          title="Issued Order of Merit"
          subtitle="Frozen versions. A correction after reopening creates a new version with a reason."
          actions={
            <button className="btn btn-sm" type="button" onClick={() => void refreshIssued()}>
              <RefreshCw size={13} /> Refresh
            </button>
          }
        />
        {latestIsStale ? (
          <div className="sync-banner warning" role="status">
            <AlertTriangle size={16} /> The class results changed after version {latest?.version}{' '}
            was issued. Reprints keep showing the issued snapshot. Issue a new version to update it.
          </div>
        ) : null}
        {issued.length === 0 ? (
          <EmptyState
            title="No Order of Merit issued"
            description="Complete and finalize results first, then issue the official document."
          />
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Issued</th>
                  <th>Date</th>
                  <th>Issued by</th>
                  <th>Storage</th>
                  <th>Result set</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {[...issued].reverse().map((record) => (
                  <tr key={record.issueId}>
                    <td>{record.version}</td>
                    <td>{record.issuedAt}</td>
                    <td>{orderOfMeritDateLabel(record.issueDate)}</td>
                    <td>{record.issuedBy}</td>
                    <td>
                      <Badge tone={record.syncState === 'synced' ? 'success' : 'warning'}>
                        {record.syncState === 'synced' ? 'School records' : 'This device'}
                      </Badge>
                    </td>
                    <td>
                      {record.resultSignature === currentSignature ? (
                        <Badge tone="success">Current</Badge>
                      ) : (
                        <Badge tone="warning">Superseded</Badge>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => openIssued(record)}
                        >
                          View / reprint
                        </button>
                        {record.pdfChecksum ? (
                          <button
                            className="btn btn-sm"
                            type="button"
                            onClick={() => void openIssuedPdf(record)}
                          >
                            Open exact PDF
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={preview !== null}
        title={
          preview?.issued
            ? `Issued Order of Merit version ${preview.issued.version}`
            : 'Draft preview - A4 landscape'
        }
        description={
          preview?.issued
            ? `Issued ${preview.issued.issuedAt}. This is the frozen issued snapshot.`
            : 'Print or save as PDF without application chrome.'
        }
        onClose={() => setPreview(null)}
        wide
        footer={
          <button className="btn btn-primary" type="button" onClick={() => window.print()}>
            <Printer size={15} /> Print / Save PDF
          </button>
        }
      >
        {preview ? (
          <p className="hint oom-preview-hint">
            A4 landscape page. Scroll the preview horizontally if your screen is narrower than the
            page.
          </p>
        ) : null}
        {preview ? (
          <div className="order-of-merit-preview-scroll">
            {preview.issued && preview.issued.resultSignature !== currentSignature ? (
              <div className="sync-banner warning" role="status">
                Results changed after this issue. The preview shows the issued snapshot, not the
                current marks.
              </div>
            ) : null}
            <OrderOfMeritSheet data={preview.document} />
          </div>
        ) : null}
        {preview && printRoot
          ? createPortal(<OrderOfMeritSheet data={preview.document} />, printRoot)
          : null}
      </Modal>

      <Modal
        open={confirm !== null}
        title={confirm?.previous ? 'Reissue Order of Merit' : 'Issue Order of Merit'}
        description="The document is frozen at issue time. Earlier versions stay unchanged."
        onClose={() => setConfirm(null)}
        footer={
          <>
            <button className="btn" type="button" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || (Boolean(confirm?.previous) && !reissueReason.trim())}
              onClick={() => confirm && void issue(confirm.previous)}
            >
              <Check size={15} /> {busy ? 'Issuing...' : 'Confirm issue'}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <p>
            <strong>Class:</strong> {cls.name}
          </p>
          <p>
            <strong>Term:</strong> {document?.termLabel} of {document?.academicYear}
          </p>
          <p>
            <strong>Date:</strong> {orderOfMeritDateLabel(issueDate)}
          </p>
          <p>
            <strong>Learners:</strong> {document?.numberInClass}
          </p>
          {confirm?.previous || latest ? (
            <Field label="Reason for reissue">
              <textarea
                className="input"
                rows={3}
                value={reissueReason}
                onChange={(event) => setReissueReason(event.target.value)}
              />
            </Field>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
