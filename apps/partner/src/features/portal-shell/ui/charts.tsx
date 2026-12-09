/**
 * Charts as inline SVG (no chart dependency). Each has a text alternative: the SVG is aria-hidden and
 * a visually hidden table carries the same numbers for screen readers. Labels arrive pre-formatted.
 */
export function BarChart({
  data,
  caption,
  valueHeader,
  labelHeader,
  highlightLast = true,
  height = 180,
}: {
  data: { label: string; value: number; display: string }[];
  caption: string;
  valueHeader: string;
  labelHeader: string;
  highlightLast?: boolean;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const top = niceMax(max);
  const W = 100 / Math.max(1, data.length);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(top * f));
  return (
    <figure className="m-0">
      <div className="flex gap-2">
        <div
          aria-hidden="true"
          className="flex flex-col-reverse justify-between pb-6 text-right text-[11px] text-body tabular-nums"
          style={{ height }}
        >
          {ticks.map((tick) => (
            <span key={tick}>{compact(tick)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }}>
          <svg
            aria-hidden="true"
            viewBox={`0 0 100 ${height - 24}`}
            preserveAspectRatio="none"
            className="absolute inset-x-0 top-0 w-full"
            style={{ height: height - 24 }}
          >
            {ticks.map((tick) => {
              const y = (height - 24) * (1 - tick / top);
              return (
                <line
                  key={tick}
                  x1="0"
                  x2="100"
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="0.6"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {data.map((d, i) => {
              const h = ((height - 24) * d.value) / top;
              const last = highlightLast && i === data.length - 1;
              return (
                <rect
                  key={d.label}
                  x={i * W + W * 0.18}
                  width={W * 0.64}
                  y={height - 24 - h}
                  height={h}
                  rx="1.2"
                  fill={last ? "#155dfc" : "#bfd3fe"}
                />
              );
            })}
          </svg>
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 flex h-6 items-end">
            {data.map((d, i) => (
              <span
                key={d.label}
                className={`flex-1 truncate text-center text-[11px] ${highlightLast && i === data.length - 1 ? "font-bold text-deep-blue" : "text-body"}`}
              >
                {d.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{labelHeader}</th>
            <th scope="col">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>{d.display}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`)
    .join(" ");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      className="h-8 w-full"
    >
      <polyline
        points={points}
        fill="none"
        stroke="#155dfc"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function niceMax(n: number): number {
  const pow = 10 ** Math.floor(Math.log10(n));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const s of steps) if (s * pow >= n) return s * pow;
  return 10 * pow;
}

function compact(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : String(n);
}
