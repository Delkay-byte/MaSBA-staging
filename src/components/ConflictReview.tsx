import { useState } from 'react';
import type {
  ConflictFieldRow,
  ConflictRecordReview,
  ConflictReview,
} from '../offline/conflictReview';
import { formatDateTime } from '../lib/format';

interface ConflictReviewProps {
  review: ConflictReview;
  /** True while a decision for this conflict is being applied. */
  busy: boolean;
  onKeepLocal: (review: ConflictReview) => void;
  onUseCloud: (review: ConflictReview) => void;
  onReload: (operationId: string) => void;
}

function VersionValue({
  label,
  value,
  changed,
}: {
  label: string;
  value?: string;
  changed?: boolean;
}) {
  return (
    <div className="conflict-version">
      <span className="conflict-version-label">
        {label}
        {changed ? <strong className="conflict-changed-tag">Changed</strong> : null}
      </span>
      <span className="conflict-version-value">{value ?? 'Not available'}</span>
    </div>
  );
}

function FieldCard({ field, showBase }: { field: ConflictFieldRow; showBase: boolean }) {
  return (
    <div className="conflict-field">
      <strong className="small">{field.label}</strong>
      <div className="conflict-field-values">
        {showBase ? <VersionValue label="Original value" value={field.base} /> : null}
        <VersionValue
          label="This device"
          value={field.local}
          changed={field.localChangedFromBase}
        />
        <VersionValue label="Cloud" value={field.cloud} changed={field.cloudChangedFromBase} />
      </div>
      {field.differs ? <span className="conflict-differs">Versions differ</span> : null}
    </div>
  );
}

function RecordCard({
  record,
  showBase,
  cloudLoaded,
}: {
  record: ConflictRecordReview;
  showBase: boolean;
  cloudLoaded: boolean;
}) {
  const changedFields = record.fields.filter((field) => field.differs);
  const sameFields = record.fields.filter((field) => !field.differs);
  return (
    <section className="conflict-record" aria-label={`${record.typeLabel}: ${record.title}`}>
      <div className="conflict-record-head">
        <strong>
          {record.typeLabel}: {record.title}
        </strong>
        <span className="conflict-record-action">
          {record.action === 'create'
            ? 'Added on this device'
            : record.action === 'delete'
              ? 'Deleted on this device'
              : 'Changed on this device'}
        </span>
      </div>
      {record.context.length ? (
        <p className="small muted conflict-context">{record.context.join(' · ')}</p>
      ) : null}
      {!record.localExists ? (
        <p className="small">This record is not present in the copy on this device.</p>
      ) : null}
      {cloudLoaded && !record.cloudExists ? (
        <p className="small">This record is not present in the cloud copy checked just now.</p>
      ) : null}
      <div className="conflict-fields">
        {changedFields.map((field) => (
          <FieldCard field={field} key={field.key} showBase={showBase} />
        ))}
      </div>
      {sameFields.length ? (
        <details className="conflict-same">
          <summary>Show unchanged fields ({sameFields.length})</summary>
          <div className="conflict-fields">
            {sameFields.map((field) => (
              <FieldCard field={field} key={field.key} showBase={showBase} />
            ))}
          </div>
        </details>
      ) : null}
      <details className="conflict-diagnostics">
        <summary>Technical details</summary>
        <dl className="small">
          <dt>Record ID</dt>
          <dd>{record.entityId}</dd>
          {record.localUpdatedAt ? (
            <>
              <dt>This device last changed</dt>
              <dd>{formatDateTime(record.localUpdatedAt)}</dd>
            </>
          ) : null}
          {record.cloudUpdatedAt ? (
            <>
              <dt>Cloud last changed</dt>
              <dd>{formatDateTime(record.cloudUpdatedAt)}</dd>
            </>
          ) : null}
        </dl>
      </details>
    </section>
  );
}

type Choice = 'keep-local' | 'use-server';

export function ConflictReviewCard({
  review,
  busy,
  onKeepLocal,
  onUseCloud,
  onReload,
}: ConflictReviewProps) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const recordCount = review.records.length;
  const cloudRevision = review.serverSnapshotRevision ?? review.conflictServerRevision;

  return (
    <div className="card flat conflict-review" data-testid="conflict-review">
      <strong className="small">
        {recordCount === 1
          ? `${review.records[0].typeLabel} needs your decision`
          : `${recordCount} records need your decision`}
      </strong>
      <p className="small">{review.explanation}</p>
      <div className="conflict-meta small muted">
        <span>This device started from cloud revision {review.baseRevision ?? 'not recorded'}</span>
        <span>Cloud revision when checked: {cloudRevision}</span>
        {!review.baseAvailable ? <span>Original value: not stored</span> : null}
        {!review.hasCloudVersion ? <span>Cloud copy: could not be loaded yet</span> : null}
      </div>

      {review.records.length === 0 ? (
        <p className="small">
          The details of this local change could not be read from this device. Your local copy is
          preserved. Download a Recovery Export before deciding, or ask for help.
        </p>
      ) : (
        review.records.map((record) => (
          <RecordCard
            record={record}
            showBase={review.baseAvailable}
            cloudLoaded={review.hasCloudVersion}
            key={`${record.entityType}:${record.entityId}`}
          />
        ))
      )}

      {!review.hasCloudVersion ? (
        <p className="small conflict-cloud-warning" role="alert">
          {review.cloudUnavailableReason === 'auth-required'
            ? 'You are not signed in, so the current cloud copy has not been checked. Sign in with Google in Cloud Sync above, then choose “Check again”. Neither copy can be chosen until the cloud version is loaded.'
            : 'The cloud copy could not be loaded, so it has not been checked. Choose “Check again” when the connection is back. Neither copy can be chosen until the cloud version is loaded.'}
        </p>
      ) : null}
      <div className="row" role="group" aria-label="Choose which copy to keep">
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || review.records.length === 0 || !review.hasCloudVersion}
          aria-pressed={choice === 'keep-local'}
          onClick={() => setChoice('keep-local')}
        >
          Keep my copy
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || review.records.length === 0 || !review.hasCloudVersion}
          aria-pressed={choice === 'use-server'}
          onClick={() => setChoice('use-server')}
        >
          Use cloud copy
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy}
          onClick={() => {
            setChoice(null);
            onReload(review.operationId);
          }}
        >
          Check again
        </button>
      </div>

      {choice ? (
        <div className="conflict-confirm" role="group" aria-label="Confirm your choice">
          {choice === 'keep-local' ? (
            <p className="small">
              <strong>Keep my copy:</strong> the values shown under “This device” for the record(s)
              above will be sent to the cloud, replacing the cloud values for those fields only.
              Other learners, subjects, marks and pending changes are not changed. This conflict
              stays listed until the cloud confirms the upload.
            </p>
          ) : (
            <p className="small">
              <strong>Use cloud copy:</strong> the values shown under “Cloud” for the record(s)
              above will replace this device’s values for those fields only. Your previous local
              values stay in the conflict history and Recovery Export. Other records and pending
              changes are not changed.
            </p>
          )}
          {review.records.some((record) => record.entityType === 'finalization') ? (
            <p className="small">
              <strong>Finalization effect:</strong>{' '}
              {choice === 'keep-local'
                ? 'keeping this copy finalizes the subject on the cloud. A finalized subject cannot accept mark changes until an authorized teacher reopens it.'
                : 'using the cloud copy replaces this device’s finalization with the cloud finalization state for this subject. If the cloud shows the subject finalized, marks stay locked; if it does not, this device’s finalization is discarded for this record.'}
            </p>
          ) : null}
          <div className="row">
            <button
              className="btn btn-primary btn-sm"
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => (choice === 'keep-local' ? onKeepLocal(review) : onUseCloud(review))}
            >
              {busy
                ? 'Applying…'
                : choice === 'keep-local'
                  ? 'Confirm: keep my copy'
                  : 'Confirm: use cloud copy'}
            </button>
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => setChoice(null)}
            >
              Go back
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
