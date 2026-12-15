export function LogoMark({ size = 38, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="MaSBA monogram"
      className={className}
    >
      <rect width="64" height="64" rx="15" fill="#17264F" />
      <path d="M14 47V19l9-1 9 12 9-12 9 1v28h-8V33l-10 13-10-13v14z" fill="#315BCE" />
      <path d="M14 47V19l9-1 9 12v17h-8V33l-10 14z" fill="#B7C1CC" opacity=".9" />
    </svg>
  );
}

export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <span className="brand">
      <LogoMark size={44} className="brand-mark" />
      <span className="brand-text">
        <span className="brand-name">MaSBA</span>
        {subtitle ? <span className="brand-sub">{subtitle}</span> : null}
      </span>
    </span>
  );
}
