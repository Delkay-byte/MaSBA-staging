import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { Field, Modal } from './ui';
import { addLearner, updateSettings } from '../data/actions';
import { useSync, useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import {
  cleanAdmissionNumber,
  findAdmissionConflict,
  previewGeneratedAdmissionNumber,
  validateAdmissionNumberFormat,
  type AdmissionMode,
} from '../domain/admissionNumbers';
import { resolveGeneratedAdmissionNumbers } from '../cloud/admissionReservation';
import { createCollabGateway } from '../cloud/collabGateway';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import type { Learner } from '../domain/types';

export interface AddLearnerModalProps {
  open: boolean;
  classId: string | null;
  className?: string;
  onClose: () => void;
  onAdded?: (learner: Learner) => void;
}

/**
 * Manual-first learner registration. Form order is deliberately:
 * name -> gender -> admission number options -> save.
 */
export function AddLearnerModal({
  open,
  classId,
  className,
  onClose,
  onAdded,
}: AddLearnerModalProps) {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collabState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const [name, setName] = useState('');
  const [gender, setGender] = useState<'boy' | 'girl'>('boy');
  const [admissionMode, setAdmissionMode] = useState<AdmissionMode>('auto');
  const [manualAdmission, setManualAdmission] = useState('');
  const [schoolDraft, setSchoolDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setGender('boy');
    setAdmissionMode('auto');
    setManualAdmission('');
    setSchoolDraft(workspace.settings.schoolName);
    setError('');
    setBusy(false);
    // Reset only when the dialog opens; workspace changes while typing must not clear drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, classId]);

  const signedIn = googleAuthStatus === 'signed-in' && collabState.status !== 'local-only';
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const effectiveSchoolName = (schoolDraft || workspace.settings.schoolName || '').trim();
  const generatedPreview = useMemo(() => {
    if (!open || admissionMode !== 'auto') return null;
    if (!effectiveSchoolName) return null;
    return previewGeneratedAdmissionNumber(workspace, effectiveSchoolName, {
      provisional: signedIn && !online,
    });
  }, [open, admissionMode, effectiveSchoolName, workspace, signedIn, online]);

  const manualIssue = useMemo(() => {
    if (admissionMode !== 'manual') return null;
    const trimmed = manualAdmission.trim();
    if (!trimmed) return 'Enter an admission number, or choose Generate automatically.';
    const formatIssue = validateAdmissionNumberFormat(trimmed);
    if (formatIssue) return formatIssue;
    const conflict = findAdmissionConflict(workspace, trimmed, {
      classId: classId ?? undefined,
    });
    if (conflict) {
      return `Admission number ${cleanAdmissionNumber(trimmed)} is already used by ${conflict.fullName}.`;
    }
    return null;
  }, [admissionMode, manualAdmission, workspace, classId]);

  const save = async () => {
    if (!classId) {
      setError('Choose a class before adding learners.');
      return;
    }
    const fullName = name.trim().replace(/\s+/g, ' ');
    if (!fullName) {
      setError('Enter the learner name.');
      return;
    }
    setError('');
    let admissionNumber = '';
    if (admissionMode === 'manual') {
      const issue = manualIssue;
      if (issue) {
        setError(issue);
        return;
      }
      admissionNumber = cleanAdmissionNumber(manualAdmission);
    } else {
      if (!effectiveSchoolName) {
        setError(
          'Configure the school name before generating admission numbers automatically. It provides the admission-number prefix.',
        );
        return;
      }
      const gateway = signedIn && online ? createCollabGateway() : null;
      if (gateway) {
        setBusy(true);
        try {
          const resolved = await resolveGeneratedAdmissionNumbers(
            workspace,
            effectiveSchoolName,
            1,
            {
              signedIn: true,
              online: true,
              reserve: (prefix, dateKey, count) =>
                gateway.reserveAdmissionNumbers(prefix, dateKey, count),
            },
          );
          if (!resolved.ok) {
            setError(resolved.error);
            setBusy(false);
            return;
          }
          admissionNumber = resolved.admissionNumbers[0]!;
        } catch (caught) {
          setError(
            caught instanceof Error ? caught.message : 'Could not generate an admission number.',
          );
          setBusy(false);
          return;
        }
      } else {
        if (!generatedPreview?.ok) {
          setError(
            generatedPreview?.error ??
              'Could not preview a unique admission number. Check the school name and try again.',
          );
          return;
        }
        admissionNumber = generatedPreview.admissionNumber;
        if (generatedPreview.provisional) {
          toast(
            `Saved with a provisional admission number ${admissionNumber}. It stays stable after reconnect.`,
            'warning',
          );
        }
      }
    }
    try {
      let addedLearner: Learner | null = null;
      store.update((current) => {
        let next = current;
        if (
          admissionMode === 'auto' &&
          effectiveSchoolName &&
          next.settings.schoolName !== effectiveSchoolName
        ) {
          next = updateSettings(next, { schoolName: effectiveSchoolName });
        }
        const beforeIds = new Set(next.learners.map((learner) => learner.id));
        next = addLearner(next, classId, fullName, gender, { admissionNumber });
        addedLearner = next.learners.find((learner) => !beforeIds.has(learner.id)) ?? null;
        return next;
      });
      toast(`Learner added with admission number ${admissionNumber}.`, 'success');
      if (addedLearner) onAdded?.(addedLearner);
      setBusy(false);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the learner.');
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Add learner"
      description={
        className ? `Add a learner to ${className}.` : 'Add a learner to the active class.'
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={busy}
            type="button"
          >
            {busy ? 'Preparing…' : 'Add'}
          </button>
        </>
      }
    >
      <Field label="Full name">
        <input
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && admissionMode === 'manual') void save();
          }}
          autoFocus
        />
      </Field>
      <Field label="Gender" hint="Required. Used only for descriptive group analysis.">
        <div className="row" role="radiogroup" aria-label="Gender">
          <label className="row" style={{ gap: 6 }}>
            <input
              type="radio"
              name="new-learner-gender"
              checked={gender === 'boy'}
              onChange={() => setGender('boy')}
            />
            Boy
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input
              type="radio"
              name="new-learner-gender"
              checked={gender === 'girl'}
              onChange={() => setGender('girl')}
            />
            Girl
          </label>
        </div>
      </Field>

      <div
        className="card flat"
        style={{ padding: 12, marginTop: 4 }}
        data-testid="admission-number-section"
      >
        <strong className="small">Admission number</strong>
        <div
          className="stack-sm"
          role="radiogroup"
          aria-label="Admission number options"
          style={{ marginTop: 8 }}
        >
          <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <input
              type="radio"
              name="admission-mode"
              checked={admissionMode === 'auto'}
              onChange={() => setAdmissionMode('auto')}
            />
            <span>
              <strong>Generate automatically (recommended)</strong>
              <span className="hint" style={{ display: 'block' }}>
                MaSBA builds a readable school-prefixed number with the date and a unique sequence.
              </span>
            </span>
          </label>
          <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <input
              type="radio"
              name="admission-mode"
              checked={admissionMode === 'manual'}
              onChange={() => setAdmissionMode('manual')}
            />
            <span>
              <strong>Enter manually</strong>
              <span className="hint" style={{ display: 'block' }}>
                Use the school's existing admission-number format.
              </span>
            </span>
          </label>
        </div>

        {admissionMode === 'auto' ? (
          <div className="stack-sm" style={{ marginTop: 10 }}>
            {!workspace.settings.schoolName && !schoolDraft.trim() ? (
              <div className="attention-callout" role="status">
                <div>
                  <strong>School name needed for automatic numbers.</strong>
                  <p className="small">
                    Set your school name here or in Settings. MaSBA never guesses a school prefix.
                  </p>
                  <input
                    className="input mt-2"
                    placeholder="For example Kings College School"
                    aria-label="School name"
                    value={schoolDraft}
                    onChange={(event) => setSchoolDraft(event.target.value)}
                  />
                </div>
              </div>
            ) : !workspace.settings.schoolName ? (
              <p className="hint">
                School name for the prefix: <strong>{schoolDraft.trim()}</strong>. It will be saved
                with this learner.
              </p>
            ) : null}
            {generatedPreview ? (
              generatedPreview.ok ? (
                <div
                  className="attention-success"
                  role="status"
                  data-testid="generated-admission-preview"
                >
                  <CheckCircle2 size={16} />
                  <div>
                    <strong>{generatedPreview.admissionNumber}</strong>
                    <p className="small">
                      Generated before saving. This number stays the same after the learner is
                      created.
                    </p>
                  </div>
                </div>
              ) : (
                <p className="error-text" role="alert">
                  <AlertTriangle size={13} /> {generatedPreview.error}
                </p>
              )
            ) : (
              <p className="hint">
                Enter or confirm the school name above to preview the generated number.
              </p>
            )}
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <Field
              label="Admission number"
              error={manualAdmission ? (manualIssue ?? undefined) : undefined}
              hint="Trimmed automatically. Duplicate numbers are not allowed in the school."
            >
              <input
                className={`input ${manualAdmission && manualIssue ? 'invalid' : ''}`}
                value={manualAdmission}
                onChange={(event) => setManualAdmission(event.target.value)}
                aria-invalid={manualAdmission && manualIssue ? 'true' : undefined}
                autoComplete="off"
              />
            </Field>
          </div>
        )}
      </div>
      {error ? (
        <p className="error-text" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={13} /> {error}
        </p>
      ) : null}
      <p className="hint mt-2">
        <RefreshCw size={12} /> A generated admission number is reserved safely online and stays
        stable. Manual numbers are validated for format and school-wide uniqueness.
      </p>
    </Modal>
  );
}
