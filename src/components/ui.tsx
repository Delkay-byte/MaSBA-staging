import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

const modalStack: string[] = [];

export function Card({
  children,
  className = '',
  flat = false,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  flat?: boolean;
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <section className={`card ${flat ? 'flat' : ''} ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function CardHead({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="card-head">
      <div>
        <h2 className="card-title">{title}</h2>
        {subtitle ? <p className="card-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

export function Badge({
  children,
  tone = 'default',
  ...rest
}: {
  children: ReactNode;
  tone?: 'default' | 'blue' | 'success' | 'warning' | 'danger';
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <span className={`badge ${tone === 'default' ? '' : `badge-${tone}`}`} {...rest}>
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  const generatedId = useId();
  const controlId = htmlFor ?? generatedId;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, {
        id: (children as ReactElement<{ id?: string }>).props.id ?? controlId,
      })
    : children;
  return (
    <div className="field">
      <label className="label" htmlFor={controlId}>
        {label}
      </label>
      {control}
      {error ? (
        <span className="error-text">{error}</span>
      ) : hint ? (
        <span className="hint">{hint}</span>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <div className="empty-title">{title}</div>
      {description ? <p className="empty-sub">{description}</p> : null}
      {action}
    </div>
  );
}

export function Skeleton({ className = '', lines = 1 }: { className?: string; lines?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className={`skeleton skeleton-line ${className}`} />
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Callers pass inline callbacks. Keeping the latest one in a ref stops the
  // focus effect from re-running on every keystroke, which used to steal focus
  // from the field being typed in.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    modalStack.push(titleId);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStack[modalStack.length - 1] === titleId) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    // Prefer the first field in the dialog body over the header close button.
    const focusable =
      dialogRef.current?.querySelector<HTMLElement>(
        '.modal-body input:not([disabled]):not([type="hidden"]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled]), .modal-body button:not([disabled]), .modal-foot button, .modal-body [href], .modal-body [tabindex]:not([tabindex="-1"])',
      ) ??
      dialogRef.current?.querySelector<HTMLElement>(
        'button, [href], [tabindex]:not([tabindex="-1"])',
      );
    focusable?.focus();
    return () => {
      const index = modalStack.lastIndexOf(titleId);
      if (index !== -1) modalStack.splice(index, 1);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, titleId]);

  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-head">
          <div>
            <h2 className="modal-title" id={titleId}>
              {title}
            </h2>
            {description ? <p className="card-sub">{description}</p> : null}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close dialog" type="button">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const toastIcon = {
  info: <Info size={16} />,
  success: <CheckCircle2 size={16} />,
  warning: <AlertTriangle size={16} />,
  error: <XCircle size={16} />,
};

export function ToastStack({
  items,
  onDismiss,
}: {
  items: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.tone}`}>
          {toastIcon[item.tone]}
          <span style={{ flex: 1 }}>{item.message}</span>
          <button
            className="icon-btn"
            style={{ width: 22, height: 22, border: 0 }}
            onClick={() => onDismiss(item.id)}
            aria-label="Dismiss notification"
            type="button"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <div
      className="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-label={label ?? 'Completion'}
    >
      <span style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}
