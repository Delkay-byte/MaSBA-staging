import { useEffect, useRef } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Save, X } from 'lucide-react';
import type { AssessmentScheme, Learner, Subject, Workspace } from '../domain/types';
import { formatNumber } from '../lib/format';
import { provisionalSubjectTotal } from '../domain/studentEntry';

export interface EntryComponent {
  id: string;
  name: string;
  kind: 'ca' | 'exam';
  max: number;
  order: number;
}

export interface StudentEntryModalProps {
  learner: Learner;
  index: number;
  total: number;
  className: string;
  subject: Subject;
  scheme: AssessmentScheme;
  components: EntryComponent[];
  workspace: Workspace;
  draftValues: Record<string, string | undefined>;
  errors: Record<string, string | undefined>;
  storedValues: Record<string, number | null>;
  canEdit: boolean;
  lockedReason: string | null;
  busy: boolean;
  dirtyCount: number;
  cloudStatus: string;
  onDraftChange: (componentId: string, value: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onSaveAndClose: () => void;
  onSaveAndNext: () => void;
  onSaveAll: () => void;
  onClose: () => void;
}

/**
 * Dedicated student-by-student entry dialog. Closing it (button, Escape or
 * backdrop) never discards drafts: every keystroke is already saved on this
 * device and can be resumed later.
 */
export function StudentEntryModal({
  learner,
  index,
  total,
  className,
  subject,
  scheme,
  components,
  workspace,
  draftValues,
  errors,
  storedValues,
  canEdit,
  lockedReason,
  busy,
  dirtyCount,
  cloudStatus,
  onDraftChange,
  onPrevious,
  onNext,
  onSaveAndClose,
  onSaveAndNext,
  onSaveAll,
  onClose,
}: StudentEntryModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstInputRef.current?.focus();
  }, [learner.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !sheetRef.current) return;
      const focusable = sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const totalValue = provisionalSubjectTotal(workspace, subject, scheme, learner.id, draftValues);
  const editable = canEdit && !lockedReason;

  return (
    <div
      className="student-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="student-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-entry-title"
        ref={sheetRef}
        data-testid="student-entry-modal"
      >
        <div className="student-sheet-head">
          <div>
            <p className="small muted" style={{ margin: 0 }}>
              {className} · {subject.name}
            </p>
            <h2 id="student-entry-title" className="student-sheet-title">
              {learner.fullName}
            </h2>
            <p className="small" data-testid="student-position" style={{ margin: 0 }}>
              Student {index + 1} of {total}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close student entry"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <div className="student-sheet-status small">
          <span className="badge" data-testid="student-save-state">
            {dirtyCount > 0
              ? `${dirtyCount} change(s) saved on this device`
              : 'No unsaved changes on this device'}
          </span>
          <span className="muted">{cloudStatus}</span>
        </div>
        {lockedReason ? (
          <div className="student-lock" role="status">
            <AlertTriangle size={15} /> {lockedReason} Marks are locked until results are reopened.
          </div>
        ) : null}
        {!canEdit && !lockedReason ? (
          <div className="student-lock" role="status">
            <AlertTriangle size={15} /> You do not have permission to change marks for this subject.
          </div>
        ) : null}
        <div className="student-sheet-body">
          {components.map((component, componentIndex) => {
            const value = draftValues[component.id] ?? '';
            const error = errors[component.id];
            const stored = storedValues[component.id];
            const inputId = `mark-${learner.id}-${component.id}`;
            return (
              <div className="student-field" key={component.id}>
                <label htmlFor={inputId} className="student-field-label">
                  <span>{component.name}</span>
                  <span className="muted">out of {component.max}</span>
                </label>
                <input
                  id={inputId}
                  ref={componentIndex === 0 ? firstInputRef : undefined}
                  className={`input student-input ${error ? 'invalid' : ''}`}
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="next"
                  aria-invalid={error ? 'true' : undefined}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                  placeholder="Blank = not entered"
                  value={value}
                  disabled={!editable || busy}
                  onChange={(event) => onDraftChange(component.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      if (componentIndex < components.length - 1) {
                        const next = document.getElementById(
                          `mark-${learner.id}-${components[componentIndex + 1]!.id}`,
                        ) as HTMLInputElement | null;
                        next?.focus();
                        next?.select();
                      }
                    }
                  }}
                />
                {error ? (
                  <p className="error-text small" id={`${inputId}-error`} role="alert">
                    {error}
                  </p>
                ) : null}
                <p className="hint">
                  Saved mark:{' '}
                  {stored === null || stored === undefined
                    ? 'blank (not zero)'
                    : formatNumber(stored)}
                </p>
              </div>
            );
          })}
          <div className="student-total" data-testid="student-total">
            <span>Student total</span>
            <strong>{totalValue === null ? 'Incomplete' : formatNumber(totalValue)}</strong>
          </div>
        </div>
        <div className="student-sheet-foot">
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={onPrevious}
              disabled={index <= 0}
              aria-label="Previous Student"
            >
              <ChevronLeft size={15} /> Previous Student
            </button>
            <button
              type="button"
              className="btn"
              onClick={onNext}
              disabled={index >= total - 1}
              aria-label="Next Student"
            >
              Next Student <ChevronRight size={15} />
            </button>
          </div>
          <div className="row">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn" onClick={onSaveAll} disabled={busy || !editable}>
              <Save size={15} /> Save All
            </button>
            <button
              type="button"
              className="btn"
              onClick={onSaveAndNext}
              disabled={busy || !editable || index >= total - 1}
            >
              Save and Next
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onSaveAndClose}
              disabled={busy || !editable}
            >
              Save and Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
