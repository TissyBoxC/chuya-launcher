import type { Overview } from "../types";

export function ActivityChart({ data }: { data: Overview["chart"] }) {
  const width = 720;
  const height = 220;
  const padding = { top: 20, right: 16, bottom: 34, left: 28 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const max = Math.max(4, ...data.map((item) => Math.max(item.logins, item.newUsers)));
  const step = data.length > 1 ? innerWidth / (data.length - 1) : innerWidth;

  const point = (value: number, index: number): [number, number] => [
    padding.left + step * index,
    padding.top + innerHeight - (value / max) * innerHeight
  ];

  const loginPoints = data.map((item, index) => point(item.logins, index));
  const userPoints = data.map((item, index) => point(item.newUsers, index));
  const line = (points: Array<[number, number]>): string =>
    points.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const area = `${line(loginPoints)} L ${padding.left + step * (data.length - 1)} ${
    padding.top + innerHeight
  } L ${padding.left} ${padding.top + innerHeight} Z`;

  return (
    <div className="chart-wrap">
      <div className="chart-legend">
        <span className="legend-item">
          <i className="legend-dot legend-dot--green" />
          登录次数
        </span>
        <span className="legend-item">
          <i className="legend-dot legend-dot--gold" />
          新增玩家
        </span>
      </div>
      <svg
        className="activity-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="最近七天登录与新增玩家趋势图"
      >
        <defs>
          <linearGradient id="chart-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#79e5b0" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#79e5b0" stopOpacity="0" />
          </linearGradient>
          <filter id="chart-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerHeight * ratio;
          return (
            <line
              key={ratio}
              x1={padding.left}
              x2={width - padding.right}
              y1={y}
              y2={y}
              className="chart-grid"
            />
          );
        })}
        <path d={area} fill="url(#chart-area)" />
        <path d={line(loginPoints)} className="chart-line chart-line--green" filter="url(#chart-glow)" />
        <path d={line(userPoints)} className="chart-line chart-line--gold" />
        {loginPoints.map(([x, y], index) => (
          <circle key={`login-${data[index]?.date ?? index}`} cx={x} cy={y} r="3" className="chart-dot chart-dot--green" />
        ))}
        {userPoints.map(([x, y], index) => (
          <circle key={`user-${data[index]?.date ?? index}`} cx={x} cy={y} r="2.5" className="chart-dot chart-dot--gold" />
        ))}
        {data.map((item, index) => (
          <text
            key={item.date}
            x={padding.left + step * index}
            y={height - 8}
            textAnchor="middle"
            className="chart-label"
          >
            {item.label}
          </text>
        ))}
      </svg>
    </div>
  );
}
