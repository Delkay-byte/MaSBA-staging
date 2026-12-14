export interface ChartDatum {
  label: string;
  value: number;
  tone?: 'primary' | 'muted';
}

const defaultFormat = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

export function BarChart({
  data,
  max,
  format = defaultFormat,
  emptyLabel = 'No data yet.',
}: {
  data: ChartDatum[];
  max?: number;
  format?: (value: number) => string;
  emptyLabel?: string;
}) {
  if (data.length === 0) return <p className="muted small">{emptyLabel}</p>;
  const ceiling = max ?? Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="hbar-chart" role="list" aria-label="Bar chart">
      {data.map((item) => (
        <div className="hbar-row" role="listitem" key={item.label}>
          <span className="hbar-label" title={item.label}>
            {item.label}
          </span>
          <span className="hbar-track">
            <span
              className={`hbar-fill ${item.tone === 'muted' ? 'muted' : ''}`}
              style={{ width: `${Math.max(0, Math.min(100, (item.value / ceiling) * 100))}%` }}
            />
          </span>
          <span className="hbar-value">{format(item.value)}</span>
        </div>
      ))}
    </div>
  );
}

export function DistributionChart({
  data,
  height = 150,
  format = defaultFormat,
}: {
  data: ChartDatum[];
  height?: number;
  format?: (value: number) => string;
}) {
  const width = 520;
  const padding = { top: 12, right: 8, bottom: 26, left: 8 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const max = Math.max(...data.map((d) => d.value), 1);
  const slot = innerWidth / Math.max(data.length, 1);
  const barWidth = Math.min(52, slot * 0.62);
  return (
    <svg
      className="chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Score distribution"
      preserveAspectRatio="xMidYMid meet"
    >
      <title>Score distribution</title>
      {[0.25, 0.5, 0.75, 1].map((fraction) => (
        <line
          key={fraction}
          className="grid-line"
          x1={padding.left}
          x2={width - padding.right}
          y1={padding.top + innerHeight * (1 - fraction)}
          y2={padding.top + innerHeight * (1 - fraction)}
        />
      ))}
      {data.map((item, index) => {
        const barHeight = (item.value / max) * innerHeight;
        const x = padding.left + index * slot + (slot - barWidth) / 2;
        const y = padding.top + innerHeight - barHeight;
        return (
          <g key={item.label}>
            <rect
              className="bar"
              x={x}
              y={y}
              width={barWidth}
              height={Math.max(barHeight, item.value > 0 ? 2 : 0)}
              rx={4}
            >
              <title>{`${item.label}: ${format(item.value)}`}</title>
            </rect>
            <text x={x + barWidth / 2} y={height - 9} textAnchor="middle">
              {item.label}
            </text>
            {item.value > 0 ? (
              <text x={x + barWidth / 2} y={y - 4} textAnchor="middle">
                {format(item.value)}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export function Donut({
  value,
  total,
  label,
  size = 116,
}: {
  value: number;
  total: number;
  label: string;
  size?: number;
}) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="donut" role="img" aria-label={`${label}: ${Math.round(ratio * 100)} percent`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(183,193,204,.14)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#315BCE"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#eef2f7"
          fontSize="20"
          fontWeight="700"
        >
          {Math.round(ratio * 100)}%
        </text>
      </svg>
      <span className="donut-label">{label}</span>
    </div>
  );
}
