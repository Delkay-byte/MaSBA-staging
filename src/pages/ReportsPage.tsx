import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CloudDownload,
  FileCheck2,
  FileDown,
  Printer,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field, Modal } from '../components/ui';
import { ReportSheet } from '../components/ReportSheet';
import { useActiveContext } from '../app/selectors';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useClassAccess } from '../app/access';
import { reportCapabilities } from '../domain/reportAccess';
import { createReportGateway } from '../cloud/reportGateway';
import {
  buildReportSheet,
  canIssueReport,
  emptyManualFields,
  isOwopSubject,
  type ReportManualFields,
  type ReportSheetData,
} from '../domain/reportSheet';
import {
  activeSignature,
  addIssuedReport,
  addSignature,
  getMeta,
  getReportFields,
  listIssuedReports,
  listReportFieldOperations,
  listSignatures,
  mergeSignatures,
  reportFieldKey,
  saveReportFields,
  setMeta,
  type IssuedReportRecord,
  type ReportSyncState,
  type SignatureRecord,
} from '../offline/reportDb';
import {
  drainReportOutbox,
  queueReportFieldChange,
  retryReportFieldOperations,
  subscribeReportOutbox,
} from '../offline/reportOutbox';
import { generateReportPdf, sha256Hex } from '../reports/pdf';
import { restoreIssuedReportsFromCloud, verifyArtifactBytes } from '../reports/issuedRecovery';
import { nowIso } from '../domain/ids';

const FIELD_LABELS: [keyof ReportManualFields, string][] = [
  ['attendance', 'ATTENDANCE'],
  ['outOf', 'OUT OF'],
  ['attitudeConduct', 'ATTITUDE/CONDUCT'],
  ['interest', 'INTEREST'],
  ['classTeacherRemarks', "CLASS TEACHER'S REMARKS"],
  ['promotedTo', 'PROMOTED TO'],
];

const SYNC_LABELS: Record<ReportSyncState, string> = {
  local: 'On this device only',
  waiting: 'Waiting to sync',
  syncing: 'Syncing…',
  synced: 'Synced to school records',
  rejected: 'Needs attention — not saved to school records',
  'permission-required': 'Permission required — not saved to school records',
};

function base64ToBlobUrl(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

export function ReportsPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const auth = useGoogleAuthStatus();
  const gateway = useMemo(() => createReportGateway(), []);
  const cls = context.cls;
  const term = context.term;
  const [learnerId, setLearnerId] = useState<string | null>(null);
  const [fields, setFields] = useState<ReportManualFields>(emptyManualFields());
  const [syncState, setSyncState] = useState<ReportSyncState>('local');
  const [syncDetail, setSyncDetail] = useState<string>('');
  const [fieldsLoaded, setFieldsLoaded] = useState(false);
  const [nextTermBegins, setNextTermBegins] = useState('');
  const [signatures, setSignatures] = useState<SignatureRecord[]>([]);
  const [activeSig, setActiveSig] = useState<SignatureRecord | null>(null);
  const [issued, setIssued] = useState<IssuedReportRecord[]>([]);
  const [preview, setPreview] = useState<ReportSheetData | null>(null);
  const [issuedPreview, setIssuedPreview] = useState<IssuedReportRecord | null>(null);
  const [issuedPdfUrl, setIssuedPdfUrl] = useState<string | null>(null);
  const [issueTarget, setIssueTarget] = useState<{
    learnerId: string;
    previous?: IssuedReportRecord;
  } | null>(null);
  const [reissueReason, setReissueReason] = useState('');
  const [replacing, setReplacing] = useState<File | null>(null);
  const [signatureReason, setSignatureReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const drainTimer = useRef<number | null>(null);

  const selectedLearnerId = learnerId ?? context.learners[0]?.id ?? null;
  const capabilities = reportCapabilities(access);
  const canManage = Boolean(cls && capabilities.canManage);
  const isViewer = Boolean(access.shared && access.role === 'viewer');

  const refreshSignatures = useCallback(async () => {
    if (!cls) return;
    setSignatures(await listSignatures(cls.id));
    setActiveSig(await activeSignature(cls.id));
  }, [cls]);

  const refreshIssued = useCallback(async () => {
    if (!cls) return;
    setIssued(await listIssuedReports(cls.id));
  }, [cls]);

  const hydrateFromCloud = useCallback(
    async (showToast: boolean) => {
      if (!cls || !term || !gateway.configured) return;
      if (auth !== 'signed-in') {
        if (showToast) toast('Sign in with Google to restore school records.', 'warning');
        return;
      }
      setRestoring(true);
      try {
        const cloudFields = await gateway.listReportFields({ classId: cls.id, termId: term.id });
        for (const row of cloudFields) {
          if (!row.learnerId || !row.fields) continue;
          const operations = await listReportFieldOperations({
            classId: cls.id,
            termId: term.id,
            learnerId: row.learnerId,
          });
          if (operations.some((operation) => operation.status !== 'synced')) continue;
          const key = reportFieldKey(cls.id, term.id, row.learnerId);
          const local = await getReportFields(key);
          if (local && local.updatedAt >= (row.updatedAt ?? '')) continue;
          await saveReportFields({
            key,
            classId: cls.id,
            termId: term.id,
            learnerId: row.learnerId,
            fields: row.fields,
            updatedAt: row.updatedAt ?? nowIso(),
            syncState: 'synced',
            lastSyncedAt: row.updatedAt,
          });
        }
        const cloudSignatures = await gateway.listHeadSignatures(cls.id);
        await mergeSignatures(
          cloudSignatures.map((row) => ({
            versionId: `sig:${cls.id}:v${row.version}`,
            classId: cls.id,
            version: row.version,
            dataUrl: row.dataUrl,
            width: row.width,
            height: row.height,
            sizeBytes: row.sizeBytes,
            uploader: row.uploader ?? 'School record',
            uploadedAt: row.uploadedAt,
            active: row.active,
            reason: row.reason,
          })),
        );
        const summary = await restoreIssuedReportsFromCloud(gateway, {
          classId: cls.id,
          termId: term.id,
        });
        await refreshSignatures();
        await refreshIssued();
        if (showToast) {
          toast(
            `School records restored: ${summary.cloudRows} issued report(s), ${summary.restored} restored or completed.`,
            'success',
          );
        }
      } catch (error) {
        if (showToast) {
          toast(
            error instanceof Error ? error.message : 'Could not restore records from the cloud.',
            'error',
          );
        }
      } finally {
        setRestoring(false);
      }
    },
    [cls, term, gateway, auth, refreshSignatures, refreshIssued, toast],
  );

  useEffect(() => {
    void refreshSignatures();
    void refreshIssued();
  }, [refreshSignatures, refreshIssued]);

  useEffect(() => {
    if (auth === 'signed-in') void hydrateFromCloud(false);
  }, [auth, hydrateFromCloud]);

  useEffect(() => {
    if (!cls || !term) return;
    void getMeta(`nextTerm::${cls.id}::${term.id}`).then((value) => setNextTermBegins(value ?? ''));
  }, [cls, term]);

  const refreshLearnerState = useCallback(
    async (targetLearnerId: string): Promise<void> => {
      if (!cls || !term) return;
      const key = reportFieldKey(cls.id, term.id, targetLearnerId);
      const row = await getReportFields(key);
      const operations = await listReportFieldOperations({
        classId: cls.id,
        termId: term.id,
        learnerId: targetLearnerId,
      });
      const latest = [...operations].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      let state: ReportSyncState = row?.syncState ?? 'local';
      if (latest) {
        if (latest.status === 'synced') state = 'synced';
        else if (latest.status === 'rejected') state = 'rejected';
        else if (latest.status === 'permission-required') state = 'permission-required';
        else if (latest.status === 'syncing') state = 'syncing';
        else state = 'waiting';
      }
      setSyncState(state);
      setSyncDetail(latest?.lastError ?? '');
    },
    [cls, term],
  );

  useEffect(() => {
    if (!cls || !term || !selectedLearnerId) return;
    let active = true;
    setFieldsLoaded(false);
    void getReportFields(reportFieldKey(cls.id, term.id, selectedLearnerId)).then(async (row) => {
      if (!active) return;
      setFields(row?.fields ?? emptyManualFields());
      await refreshLearnerState(selectedLearnerId);
      if (active) setFieldsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [cls, term, selectedLearnerId, refreshLearnerState]);

  useEffect(() => {
    const unsubscribe = subscribeReportOutbox(() => {
      if (selectedLearnerId) void refreshLearnerState(selectedLearnerId);
    });
    return unsubscribe;
  }, [selectedLearnerId, refreshLearnerState]);

  useEffect(
    () => () => {
      if (drainTimer.current) window.clearTimeout(drainTimer.current);
    },
    [],
  );

  const data = useMemo(() => {
    if (!cls || !selectedLearnerId) return null;
    return buildReportSheet(workspace, cls.id, selectedLearnerId, {
      manual: fields,
      nextTermBegins,
      signature: activeSig?.dataUrl ?? null,
      signatureVersion: activeSig ? String(activeSig.version) : null,
    });
  }, [workspace, cls, selectedLearnerId, fields, nextTermBegins, activeSig]);

  const scheduleDrain = useCallback(() => {
    if (!gateway.configured) return;
    if (drainTimer.current) window.clearTimeout(drainTimer.current);
    drainTimer.current = window.setTimeout(() => {
      void drainReportOutbox().catch(() => undefined);
    }, 600);
  }, [gateway]);

  const updateField = (key: keyof ReportManualFields, value: string) => {
    if (!canManage) return;
    const next = { ...fields, [key]: value };
    setFields(next);
    setSyncState('waiting');
    setSyncDetail('');
    const targetLearnerId = selectedLearnerId;
    const targetClassId = cls?.id;
    const targetTermId = term?.id;
    if (!targetClassId || !targetTermId || !targetLearnerId) return;
    // Persist EVERY raw change locally before any cloud call can start.
    saveChain.current = saveChain.current
      .then(async () => {
        await queueReportFieldChange({
          classId: targetClassId,
          termId: targetTermId,
          learnerId: targetLearnerId,
          fields: next,
          changedFields: [key],
        });
        await refreshLearnerState(targetLearnerId);
        scheduleDrain();
      })
      .catch((error) => {
        toast(error instanceof Error ? error.message : 'Could not save on this device.', 'error');
      });
  };

  const persistNextTerm = (value: string) => {
    if (!canManage) return;
    setNextTermBegins(value);
    if (cls && term) void setMeta(`nextTerm::${cls.id}::${term.id}`, value);
  };

  const issue = async (target: { learnerId: string; previous?: IssuedReportRecord }) => {
    if (!cls || !term || !canManage) return;
    const key = reportFieldKey(cls.id, term.id, target.learnerId);
    const stored = await getReportFields(key);
    let manual: ReportManualFields;
    if (stored) manual = stored.fields;
    else if (target.learnerId === selectedLearnerId) manual = fields;
    else if (target.previous)
      manual = (JSON.parse(target.previous.snapshotJson) as ReportSheetData).manual;
    else manual = emptyManualFields();
    const sheet = buildReportSheet(workspace, cls.id, target.learnerId, {
      manual,
      nextTermBegins,
      signature: activeSig?.dataUrl ?? null,
      signatureVersion: activeSig ? String(activeSig.version) : null,
    });
    if (!sheet) return;
    const check = canIssueReport(sheet);
    if (!check.ok) {
      toast(check.reason ?? 'This report cannot be issued.', 'warning');
      return;
    }
    if (target.previous && !reissueReason.trim()) {
      toast('Give a reason for the reissue.', 'warning');
      return;
    }
    if (gateway.configured && auth !== 'signed-in') {
      toast('Connect and sign in to issue an official report into school records.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const issuedAt = nowIso();
      const snapshotJson = JSON.stringify({
        ...sheet,
        issuedAt,
        issuedBy: workspace.settings.teacherName,
        previousReportId: target.previous?.reportId ?? null,
        reason: target.previous ? reissueReason.trim() : null,
      });
      const digest = await sha256Hex(snapshotJson);
      const pdf = await generateReportPdf(sheet);
      const siblings = issued.filter(
        (row) => row.learnerId === target.learnerId && row.termId === term.id,
      );
      const localId = `report_${crypto.randomUUID()}`;
      const record: IssuedReportRecord = {
        reportId: localId,
        previousReportId: target.previous?.reportId,
        version: siblings.reduce((max, row) => Math.max(max, row.version), 0) + 1,
        classId: cls.id,
        termId: term.id,
        learnerId: target.learnerId,
        snapshotJson,
        checksum: digest,
        templateVersion: sheet.templateVersion,
        badgeVersion: sheet.badgeVersion,
        signatureVersion: sheet.signatureVersion ?? 'none',
        issuedAt,
        issuedBy: workspace.settings.teacherName,
        reason: target.previous ? reissueReason.trim() : undefined,
        pdfBase64: pdf.base64,
        pdfChecksum: pdf.checksum,
        hasPdf: true,
      };
      let localOnly = false;
      if (gateway.configured) {
        const server = await gateway.issue({
          classId: cls.id,
          termId: term.id,
          learnerId: target.learnerId,
          snapshotJson,
          templateVersion: sheet.templateVersion,
          badgeVersion: sheet.badgeVersion,
          signatureVersion: sheet.signatureVersion ?? 'none',
          previousReportId: target.previous?.reportId,
          reason: target.previous ? reissueReason.trim() : undefined,
          pdfBase64: pdf.base64,
          pdfChecksum: pdf.checksum,
          operationId: `reportissue:${localId}`,
        });
        record.reportId = server.reportId;
        record.version = server.version;
        record.checksum = server.checksum;
        record.issuedAt = server.issuedAt;
        record.hasPdf = server.hasPdf !== false;
      } else {
        localOnly = true;
      }
      await addIssuedReport(record);
      await refreshIssued();
      setIssueTarget(null);
      setReissueReason('');
      toast(
        localOnly
          ? `Report version ${record.version} issued on this device only. Cloud records are not configured.`
          : `Report version ${record.version} issued and stored in the school records with its PDF.`,
        localOnly ? 'warning' : 'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Issue failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadSignature = async () => {
    if (!cls || !replacing || !canManage) return;
    const reason = signatureReason.trim();
    if (activeSig && !reason) {
      toast('Give a reason for replacing the Head Teacher signature.', 'warning');
      return;
    }
    if (replacing.size > 512 * 1024) {
      toast('Signature must be 512 KB or less.', 'error');
      return;
    }
    const bytes = new Uint8Array(await replacing.arrayBuffer());
    const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 8 || pngMagic.some((value, index) => bytes[index] !== value)) {
      toast('Signature must be a real PNG image.', 'error');
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read the signature file.'));
      reader.readAsDataURL(replacing);
    });
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('The file is not a readable PNG.'));
      element.src = dataUrl;
    });
    if (
      image.naturalWidth < 80 ||
      image.naturalHeight < 30 ||
      image.naturalWidth > 4096 ||
      image.naturalHeight > 4096
    ) {
      toast('Signature dimensions are outside the printable range.', 'error');
      return;
    }
    if (gateway.configured && auth !== 'signed-in') {
      toast('Connect and sign in to manage the official school signature.', 'warning');
      return;
    }
    setBusy(true);
    try {
      let version = signatures.reduce((max, row) => Math.max(max, row.version), 0) + 1;
      let uploadedAt = nowIso();
      if (gateway.configured) {
        const server = await gateway.uploadSignature({
          classId: cls.id,
          dataUrl,
          width: image.naturalWidth,
          height: image.naturalHeight,
          fileName: replacing.name,
          reason: activeSig ? reason : undefined,
        });
        version = server.version;
        uploadedAt = server.uploadedAt;
      }
      const record: SignatureRecord = {
        versionId: `sig:${cls.id}:v${version}`,
        classId: cls.id,
        version,
        dataUrl,
        width: image.naturalWidth,
        height: image.naturalHeight,
        sizeBytes: replacing.size,
        uploader: workspace.settings.teacherName,
        uploadedAt,
        active: true,
        reason: activeSig ? reason : undefined,
      };
      await addSignature(record);
      await refreshSignatures();
      setReplacing(null);
      setSignatureReason('');
      toast(`Signature version ${version} is active.`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Signature upload failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const bulkIssue = async () => {
    if (!cls || !term || !canManage) return;
    if (gateway.configured && auth !== 'signed-in') {
      toast('Connect and sign in to issue official reports into school records.', 'warning');
      return;
    }
    setBusy(true);
    let issuedCount = 0;
    let blocked = 0;
    let alreadyIssued = 0;
    let cloudFailed = 0;
    try {
      for (const learner of context.learners) {
        const existing = issued.filter(
          (row) => row.learnerId === learner.id && row.termId === term.id,
        );
        if (existing.length > 0) {
          alreadyIssued += 1;
          continue;
        }
        const stored = await getReportFields(reportFieldKey(cls.id, term.id, learner.id));
        const sheet = buildReportSheet(workspace, cls.id, learner.id, {
          manual: stored?.fields ?? emptyManualFields(),
          nextTermBegins,
          signature: activeSig?.dataUrl ?? null,
          signatureVersion: activeSig ? String(activeSig.version) : null,
        });
        if (!sheet || !canIssueReport(sheet).ok) {
          blocked += 1;
          continue;
        }
        const issuedAt = nowIso();
        const snapshotJson = JSON.stringify({
          ...sheet,
          issuedAt,
          issuedBy: workspace.settings.teacherName,
          previousReportId: null,
          reason: null,
        });
        const localId = `report_${crypto.randomUUID()}`;
        const digest = await sha256Hex(snapshotJson);
        const pdf = await generateReportPdf(sheet);
        const record: IssuedReportRecord = {
          reportId: localId,
          version: 1,
          classId: cls.id,
          termId: term.id,
          learnerId: learner.id,
          snapshotJson,
          checksum: digest,
          templateVersion: sheet.templateVersion,
          badgeVersion: sheet.badgeVersion,
          signatureVersion: sheet.signatureVersion ?? 'none',
          issuedAt,
          issuedBy: workspace.settings.teacherName,
          pdfBase64: pdf.base64,
          pdfChecksum: pdf.checksum,
          hasPdf: true,
        };
        if (gateway.configured) {
          try {
            const server = await gateway.issue({
              classId: cls.id,
              termId: term.id,
              learnerId: learner.id,
              snapshotJson,
              templateVersion: sheet.templateVersion,
              badgeVersion: sheet.badgeVersion,
              signatureVersion: sheet.signatureVersion ?? 'none',
              pdfBase64: pdf.base64,
              pdfChecksum: pdf.checksum,
              operationId: `reportissue:${localId}`,
            });
            record.reportId = server.reportId;
            record.version = server.version;
            record.checksum = server.checksum;
            record.issuedAt = server.issuedAt;
            record.hasPdf = server.hasPdf !== false;
          } catch {
            cloudFailed += 1;
            continue;
          }
        }
        await addIssuedReport(record);
        issuedCount += 1;
      }
      await refreshIssued();
      toast(
        `Issued ${issuedCount} report(s). ${blocked} incomplete, ${alreadyIssued} already issued, ${cloudFailed} refused by the school records.`,
        blocked || cloudFailed ? 'warning' : 'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Bulk issue failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openIssuedPdf = (row: IssuedReportRecord) => {
    if (!row.pdfBase64) {
      toast('No PDF is stored for this issued report.', 'warning');
      return;
    }
    if (row.pdfChecksum && row.pdfBase64) {
      void (async () => {
        try {
          const bytes = Uint8Array.from(atob(row.pdfBase64!), (char) => char.charCodeAt(0));
          await verifyArtifactBytes(bytes, row.pdfChecksum!);
        } catch (error) {
          toast(error instanceof Error ? error.message : 'The stored PDF is damaged.', 'error');
          return;
        }
        const url = base64ToBlobUrl(row.pdfBase64!);
        setIssuedPdfUrl((previous) => {
          if (previous) URL.revokeObjectURL(previous);
          return url;
        });
        setIssuedPreview(row);
      })();
    }
  };

  const closeIssuedPreview = () => {
    if (issuedPdfUrl) URL.revokeObjectURL(issuedPdfUrl);
    setIssuedPdfUrl(null);
    setIssuedPreview(null);
  };

  const printIssuedPdf = () => {
    const frame = document.getElementById('issued-pdf-frame') as HTMLIFrameElement | null;
    if (frame?.contentWindow) {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }
  };

  const restoreNow = async () => {
    await hydrateFromCloud(true);
  };

  const retrySync = async () => {
    if (!cls || !term || !selectedLearnerId) return;
    const operations = await listReportFieldOperations({
      classId: cls.id,
      termId: term.id,
      learnerId: selectedLearnerId,
    });
    const stuck = operations.filter(
      (operation) => operation.status === 'rejected' || operation.status === 'permission-required',
    );
    if (stuck.length)
      await retryReportFieldOperations(stuck.map((operation) => operation.operationId));
    else await drainReportOutbox();
    await refreshLearnerState(selectedLearnerId);
  };

  const updateClassSetting = (patch: { level?: string; owopEnabled?: boolean }) => {
    if (!cls || !canManage) return;
    store.update((current) => ({
      ...current,
      classes: current.classes.map((entry) =>
        entry.id === cls.id ? { ...entry, ...patch } : entry,
      ),
    }));
  };

  if (!cls || !term) {
    return (
      <>
        <PageHeader title="Official reports" subtitle="A4 report sheets for the active class." />
        <EmptyState
          title="No class selected"
          description="Create a class and a term before preparing reports."
        />
      </>
    );
  }

  const owopSubject = context.allSubjects.find(isOwopSubject);
  const levelLower = cls.level.toLowerCase();
  const nurseryOrKg = levelLower.includes('nursery') || levelLower.includes('kg');
  const selectedIssued = selectedLearnerId
    ? issued.filter((row) => row.learnerId === selectedLearnerId && row.termId === term.id)
    : [];
  const latestIssued = selectedIssued[selectedIssued.length - 1] ?? null;
  const readiness = data ? canIssueReport(data) : { ok: false };
  const reportStage = latestIssued
    ? `Officially Issued · v${latestIssued.version}`
    : readiness.ok
      ? 'Ready to Issue'
      : 'Draft Preview';

  return (
    <>
      <PageHeader
        title="Official reports"
        subtitle={`${cls.name} · ${cls.level} · A4 portrait official report sheet`}
        actions={
          <>
            <Badge tone={activeSig ? 'success' : 'warning'}>
              {activeSig ? `Signature v${activeSig.version}` : 'No signature'}
            </Badge>
            <button className="btn" type="button" onClick={() => setPreview(data)} disabled={!data}>
              <Printer size={15} /> Draft preview
            </button>
            {canManage ? (
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => void bulkIssue()}
                disabled={busy}
              >
                <FileCheck2 size={15} /> Issue whole class
              </button>
            ) : null}
          </>
        }
      />

      {!canManage ? (
        <div className="sync-banner warning" role="status">
          {isViewer
            ? 'Read-only access. Reports can be viewed, not edited or issued.'
            : 'Subject Teacher view. Reports can be viewed and printed, but not completed, issued or signed.'}
        </div>
      ) : null}

      {gateway.configured ? (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void restoreNow()}
            disabled={restoring}
          >
            <CloudDownload size={14} />{' '}
            {restoring ? 'Restoring…' : 'Restore issued reports from school records'}
          </button>
        </div>
      ) : (
        <div className="sync-banner warning" role="status">
          Cloud records are not configured in this local build. Official cloud issue and
          cross-device recovery need Convex configuration.
        </div>
      )}

      <div className="stack">
        <Card>
          <CardHead
            title="Class report context"
            subtitle="Term and academic year come from the class. Never choose them separately."
          />
          <div className="report-field-grid">
            <Field label="Class-level heading">
              <input
                className="input"
                value={cls.level}
                disabled={!canManage}
                onChange={(event) =>
                  updateClassSetting({ level: event.target.value.toUpperCase() })
                }
              />
            </Field>
            <Field label="Next term begins">
              <input
                className="input"
                value={nextTermBegins}
                disabled={!canManage}
                onChange={(event) => persistNextTerm(event.target.value)}
                placeholder="Enter the date supplied by the school"
              />
            </Field>
            <Field label="Number on roll">
              <input className="input" value={context.learners.length} readOnly />
            </Field>
            {nurseryOrKg && owopSubject ? (
              <Field label="Include OWOP (Nursery / KG only)">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={cls.owopEnabled === true}
                    disabled={!canManage}
                    onChange={(event) => updateClassSetting({ owopEnabled: event.target.checked })}
                  />{' '}
                  Assess OWOP this term
                </label>
              </Field>
            ) : null}
          </div>
          {nurseryOrKg ? null : (
            <p className="hint mt-2">
              OWOP is not assessed in Basic 1-9. Existing historical marks remain stored.
            </p>
          )}
        </Card>

        <Card>
          <CardHead
            title="Learner report"
            subtitle="Completion fields save on this device as you type and sync through the durable outbox."
          />
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <Badge tone={latestIssued ? 'success' : readiness.ok ? 'blue' : 'warning'}>
              {reportStage}
            </Badge>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {context.learners.map((learner) => (
              <button
                type="button"
                key={learner.id}
                className={`btn btn-sm ${learner.id === selectedLearnerId ? 'btn-primary' : ''}`}
                onClick={() => setLearnerId(learner.id)}
              >
                {learner.fullName}
              </button>
            ))}
          </div>
          {!fieldsLoaded ? <p className="hint">Loading saved report fields…</p> : null}
          <div className="report-field-grid mt-2">
            {FIELD_LABELS.map(([key, label]) => (
              <Field label={label} key={key}>
                <textarea
                  className="input"
                  rows={key === 'classTeacherRemarks' ? 3 : 2}
                  value={fields[key]}
                  disabled={!canManage}
                  onChange={(event) => updateField(key, event.target.value)}
                />
              </Field>
            ))}
          </div>
          <p className="hint mt-2">
            Save state: <strong>{SYNC_LABELS[syncState]}</strong>
            {syncState === 'permission-required' || syncState === 'rejected' ? (
              <>
                {' '}
                <button className="btn btn-sm" type="button" onClick={() => void retrySync()}>
                  Retry
                </button>
              </>
            ) : null}
            {syncDetail ? <span> · {syncDetail}</span> : null}
          </p>
          <div className="report-sheet-actions">
            <button className="btn" type="button" onClick={() => setPreview(data)} disabled={!data}>
              Preview A4 report
            </button>
            {canManage ? (
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => setIssueTarget({ learnerId: selectedLearnerId! })}
                disabled={!data || !canIssueReport(data).ok || busy}
              >
                Issue Report
              </button>
            ) : null}
          </div>
          {data?.issues.length ? (
            <div className="sync-banner warning" role="alert">
              {data.issues.map((issueText) => (
                <div key={issueText}>{issueText}</div>
              ))}
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHead
            title="Head Teacher signature"
            subtitle="Uploaded once. The active version is used on new reports."
            actions={
              canManage ? (
                <label className="btn btn-sm">
                  <Upload size={14} /> {activeSig ? 'Replace signature' : 'Upload signature'}
                  <input
                    type="file"
                    accept="image/png"
                    hidden
                    onChange={(event) => setReplacing(event.target.files?.[0] ?? null)}
                  />
                </label>
              ) : null
            }
          />
          {activeSig ? (
            <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
              <img
                src={activeSig.dataUrl}
                alt="Active Head Teacher signature"
                style={{ maxWidth: 240, maxHeight: 80 }}
              />
              <div>
                <p>
                  <strong>Active version {activeSig.version}</strong>
                </p>
                <p>
                  Uploaded {activeSig.uploadedAt} by {activeSig.uploader}
                </p>
                <p>
                  {activeSig.width} × {activeSig.height} px · {activeSig.sizeBytes} bytes
                </p>
              </div>
            </div>
          ) : (
            <div className="sync-banner warning" role="status">
              <AlertTriangle size={16} /> No Head Teacher signature is configured. Official reports
              cannot be issued.
            </div>
          )}
          {signatures.length > 1 ? (
            <p className="hint mt-2">
              Signature versions:{' '}
              {signatures
                .map((row) => `v${row.version}${row.active ? ' (active)' : ''}`)
                .join(', ')}
            </p>
          ) : null}
        </Card>

        <Card>
          <CardHead
            title="Issued reports"
            subtitle="Frozen snapshots and PDFs. Corrections create a new version."
          />
          {issued.length === 0 ? (
            <EmptyState
              title="No reports issued"
              description="Issue a draft after completing its fields and signature."
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Version</th>
                  <th>Issued</th>
                  <th>Signature</th>
                  <th>PDF</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {issued.map((row) => (
                  <tr key={row.reportId}>
                    <td>
                      {context.learners.find((learner) => learner.id === row.learnerId)?.fullName ??
                        row.learnerId}
                    </td>
                    <td>
                      v{row.version}
                      {row.previousReportId ? ' (reissue)' : ''}
                    </td>
                    <td>{row.issuedAt}</td>
                    <td>{row.signatureVersion}</td>
                    <td>{row.pdfBase64 ? 'Exact PDF stored' : 'Metadata only'}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => openIssuedPdf(row)}
                          disabled={!row.pdfBase64}
                        >
                          <FileDown size={14} /> Preview / print PDF
                        </button>
                        {canManage ? (
                          <button
                            className="btn btn-sm"
                            type="button"
                            onClick={() =>
                              setIssueTarget({ learnerId: row.learnerId, previous: row })
                            }
                          >
                            Reissue
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Modal
        open={Boolean(preview)}
        title="Draft preview — A4 portrait"
        description="Print or save as PDF without application chrome."
        onClose={() => setPreview(null)}
        wide
        footer={
          <button className="btn btn-primary" type="button" onClick={() => window.print()}>
            <Printer size={15} /> Print / Save PDF
          </button>
        }
      >
        {preview ? (
          <div
            className="report-preview-scroll"
            role="region"
            aria-label="Report sheet preview"
            tabIndex={0}
          >
            <ReportSheet data={preview} />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(issuedPreview)}
        title="Issued report PDF — exact stored copy"
        description="This is the immutable PDF created at issue time."
        onClose={closeIssuedPreview}
        wide
        footer={
          <>
            <a
              className="btn"
              href={issuedPdfUrl ?? '#'}
              download={`official-report-${issuedPreview?.reportId ?? 'report'}.pdf`}
            >
              Download exact PDF
            </a>
            <button className="btn btn-primary" type="button" onClick={printIssuedPdf}>
              <Printer size={15} /> Print PDF
            </button>
          </>
        }
      >
        {issuedPdfUrl ? (
          <iframe
            id="issued-pdf-frame"
            title="Issued official report PDF"
            src={issuedPdfUrl}
            style={{ width: '100%', height: '70vh', border: 0 }}
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(issueTarget)}
        title={issueTarget?.previous ? 'Reissue official report' : 'Issue official report'}
        description="The report is frozen at issue time. Previous versions stay unchanged."
        onClose={() => setIssueTarget(null)}
        footer={
          <>
            <button className="btn" type="button" onClick={() => setIssueTarget(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || (Boolean(issueTarget?.previous) && !reissueReason.trim())}
              onClick={() => issueTarget && void issue(issueTarget)}
            >
              <Check size={15} /> {busy ? 'Issuing…' : 'Confirm issue'}
            </button>
          </>
        }
      >
        {issueTarget?.previous ? (
          <Field label="Reason for reissue">
            <textarea
              className="input"
              rows={3}
              value={reissueReason}
              onChange={(event) => setReissueReason(event.target.value)}
            />
          </Field>
        ) : (
          <p>This will create the first officially issued version of this report.</p>
        )}
      </Modal>

      <Modal
        open={Boolean(replacing)}
        title="Replace Head Teacher signature?"
        description="The new PNG becomes active for new reports. Previously issued reports keep their own version."
        onClose={() => setReplacing(null)}
        footer={
          <>
            <button className="btn" type="button" onClick={() => setReplacing(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void uploadSignature()}
            >
              Confirm replacement
            </button>
          </>
        }
      >
        {replacing ? (
          <div className="stack-sm">
            <p>
              {replacing.name} · {replacing.size} bytes · PNG only
            </p>
            {activeSig ? (
              <Field label="Reason for replacement" hint="Stored with the signature audit record.">
                <input
                  className="input"
                  value={signatureReason}
                  onChange={(event) => setSignatureReason(event.target.value)}
                  placeholder="For example: new Head Teacher appointed"
                />
              </Field>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
