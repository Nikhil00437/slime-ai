import React, { useEffect, useRef, useState } from 'react';
import { TimeSeriesPoint } from '../../lib/analyticsStore';

// Colors for visualizer graphs
export const GRAPH_COLORS = [
  '#10b981', // Emerald
  '#06b6d4', // Cyan
  '#8b5cf6', // Purple
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#3b82f6', // Blue
  '#6366f1', // Indigo
];

// ============================================================================
// 1. 120FPS Smooth Line Chart Component
// ============================================================================
interface SmoothLineChartProps {
  data: TimeSeriesPoint[];
  metricKey: 'tokens' | 'cost' | 'requests' | 'toolCalls';
  height?: number;
  color?: string;
  gradientId?: string;
}

export const SmoothLineChart: React.FC<SmoothLineChartProps> = ({
  data,
  metricKey,
  height = 220,
  color = '#10b981',
  gradientId = 'line-chart-gradient',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredPoint, setHoveredPoint] = useState<{ point: TimeSeriesPoint; x: number; y: number } | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-48 text-dark-500 text-sm">
        No time-series data available
      </div>
    );
  }

  const values = data.map((d) => d[metricKey]);
  const maxValue = Math.max(...values, 1);
  const width = 600; // SVGs viewbox width

  const points = data.map((d, index) => {
    const x = (index / Math.max(data.length - 1, 1)) * width;
    const y = height - (d[metricKey] / maxValue) * (height - 40) - 20;
    return { x, y, dataPoint: d };
  });

  // Calculate smooth cubic Bezier path
  const createSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length < 2) return '';
    let path = `M ${pts[0].x},${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i === 0 ? i : i - 1];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      path += ` C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2.x},${p2.y}`;
    }
    return path;
  };

  const pathD = createSmoothPath(points);
  const areaD = `${pathD} L ${points[points.length - 1].x},${height} L ${points[0].x},${height} Z`;

  return (
    <div ref={containerRef} className="relative w-full overflow-hidden rounded-xl">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible transition-all duration-300"
        style={{ willChange: 'transform' }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Grid Lines */}
        {[0.25, 0.5, 0.75].map((ratio, i) => (
          <line
            key={i}
            x1="0"
            y1={height * ratio}
            x2={width}
            y2={height * ratio}
            stroke="#334155"
            strokeDasharray="4 4"
            strokeOpacity="0.3"
          />
        ))}

        {/* Area Gradient */}
        <path d={areaD} fill={`url(#${gradientId})`} />

        {/* Smooth Spline Path */}
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="transition-all duration-300"
        />

        {/* Data Points & Mouse Interactions */}
        {points.map((pt, idx) => (
          <g key={idx} className="group cursor-pointer">
            <circle
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill="#0f172a"
              stroke={color}
              strokeWidth="2.5"
              className="transition-transform duration-200 group-hover:scale-150"
              onMouseEnter={() => setHoveredPoint({ point: pt.dataPoint, x: pt.x, y: pt.y })}
              onMouseLeave={() => setHoveredPoint(null)}
            />
          </g>
        ))}
      </svg>

      {/* Hover Crosshair & Tooltip */}
      {hoveredPoint && (
        <div
          className="absolute z-20 pointer-events-none transform -translate-x-1/2 -translate-y-full mb-2 bg-dark-900/90 backdrop-blur-md border border-dark-700 px-3 py-1.5 rounded-lg shadow-xl text-xs text-white"
          style={{
            left: `${(hoveredPoint.x / width) * 100}%`,
            top: `${(hoveredPoint.y / height) * 100}%`,
          }}
        >
          <div className="font-semibold text-dark-300">{hoveredPoint.point.label}</div>
          <div className="text-emerald-400 font-bold">
            {metricKey === 'cost'
              ? `$${hoveredPoint.point.cost.toFixed(4)}`
              : metricKey === 'tokens'
              ? `${hoveredPoint.point.tokens.toLocaleString()} tokens`
              : `${hoveredPoint.point[metricKey]} ${metricKey}`}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. 120FPS Token Velocity Radial Gauge
// ============================================================================
interface VelocityGaugeProps {
  value: number; // e.g. Tokens/sec or Throughput
  maxValue?: number;
  label?: string;
  unit?: string;
}

export const VelocityGauge: React.FC<VelocityGaugeProps> = ({
  value,
  maxValue = 100,
  label = 'Speed / Throughput',
  unit = 'tok/s',
}) => {
  const [animatedValue, setAnimatedValue] = useState(0);
  const requestRef = useRef<number | null>(null);

  useEffect(() => {
    let start: number | null = null;
    const initialVal = animatedValue;
    const targetVal = Math.min(value, maxValue);
    const duration = 600; // ms

    const animate = (timestamp: number) => {
      if (!start) start = timestamp;
      const progress = Math.min((timestamp - start) / duration, 1);
      // Easing: easeOutExpo
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setAnimatedValue(initialVal + (targetVal - initialVal) * eased);

      if (progress < 1) {
        requestRef.current = requestAnimationFrame(animate);
      }
    };

    requestRef.current = requestAnimationFrame(animate);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [value, maxValue]);

  const percentage = Math.min(100, Math.max(0, (animatedValue / maxValue) * 100));
  const strokeDashoffset = 251.2 - (251.2 * percentage) / 100;

  return (
    <div className="flex flex-col items-center justify-center p-4 bg-dark-800/50 backdrop-blur-md border border-dark-700/60 rounded-2xl relative overflow-hidden">
      <div className="relative w-36 h-36 flex items-center justify-center">
        <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="transparent"
            stroke="#1e293b"
            strokeWidth="8"
          />
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="transparent"
            stroke="url(#gauge-gradient)"
            strokeWidth="8"
            strokeDasharray="251.2"
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            style={{ willChange: 'stroke-dashoffset', transition: 'stroke-dashoffset 16ms linear' }}
          />
          <defs>
            <linearGradient id="gauge-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="50%" stopColor="#06b6d4" />
              <stop offset="100%" stopColor="#8b5cf6" />
            </linearGradient>
          </defs>
        </svg>
        <div className="absolute flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-black text-white tracking-tight">
            {animatedValue.toFixed(1)}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
            {unit}
          </span>
        </div>
      </div>
      <div className="mt-2 text-xs font-medium text-dark-300 text-center">{label}</div>
    </div>
  );
};

// ============================================================================
// 3. Interactive SVG Donut Breakdown Chart
// ============================================================================
interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

interface DonutBreakdownProps {
  slices: DonutSlice[];
  centerLabel?: string;
  centerValue?: string;
}

export const DonutBreakdown: React.FC<DonutBreakdownProps> = ({
  slices,
  centerLabel = 'Total',
  centerValue,
}) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  // Filter out 0 value slices
  const validSlices = slices.filter((s) => s.value > 0);
  const total = validSlices.reduce((acc, s) => acc + s.value, 0);

  if (total === 0 || validSlices.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-dark-400 text-sm">
        <div className="w-12 h-12 rounded-full bg-dark-800 flex items-center justify-center mb-2 text-dark-500">
          📊
        </div>
        No token distribution data available
      </div>
    );
  }

  let accumulatedAngle = 0;

  const slicePaths = validSlices.map((slice, index) => {
    const percentage = slice.value / total;
    const angle = percentage * 360;
    const startAngle = accumulatedAngle;
    const endAngle = accumulatedAngle + angle;
    accumulatedAngle += angle;

    // Handle 100% single slice edge case
    if (percentage >= 0.9999) {
      return {
        ...slice,
        pathD: `M 50 10 A 40 40 0 1 1 49.99 10 Z`,
        percentage: 100,
        index,
      };
    }

    const x1 = 50 + 40 * Math.cos((Math.PI * (startAngle - 90)) / 180);
    const y1 = 50 + 40 * Math.sin((Math.PI * (startAngle - 90)) / 180);
    const x2 = 50 + 40 * Math.cos((Math.PI * (endAngle - 90)) / 180);
    const y2 = 50 + 40 * Math.sin((Math.PI * (endAngle - 90)) / 180);

    const largeArcFlag = angle > 180 ? 1 : 0;
    const pathD = `M 50 50 L ${x1} ${y1} A 40 40 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;

    return {
      ...slice,
      pathD,
      percentage: Math.round(percentage * 100),
      index,
    };
  });

  return (
    <div className="flex flex-col md:flex-row items-center md:items-start justify-around gap-8 p-4">
      {/* SVG Donut Ring */}
      <div className="relative w-48 h-48 shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-xl overflow-visible">
          {slicePaths.map((slice) => (
            <path
              key={slice.index}
              d={slice.pathD}
              fill={slice.color}
              className={`transition-all duration-300 cursor-pointer origin-center ${
                activeIndex === slice.index ? 'scale-105 opacity-100 filter drop-shadow-md' : 'opacity-85 hover:opacity-100'
              }`}
              onMouseEnter={() => setActiveIndex(slice.index)}
              onMouseLeave={() => setActiveIndex(null)}
            />
          ))}
          {/* Donut Inner Hole */}
          <circle cx="50" cy="50" r="26" fill="#0f172a" />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-2">
          <span className="text-[11px] font-semibold text-dark-400 truncate max-w-[100px]">
            {activeIndex !== null ? validSlices[activeIndex]?.label : centerLabel}
          </span>
          <span className="text-sm font-black text-white">
            {activeIndex !== null
              ? `${Math.round((validSlices[activeIndex].value / total) * 100)}%`
              : centerValue || total.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Compact Bounded Legend List */}
      <div className="flex flex-col gap-1.5 w-full max-w-sm max-h-56 overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-dark-700">
        {validSlices.map((slice, idx) => {
          const pct = Math.round((slice.value / total) * 100);
          return (
            <div
              key={idx}
              className={`flex items-center justify-between text-xs px-3 py-2 rounded-xl transition-all cursor-pointer border ${
                activeIndex === idx
                  ? 'bg-dark-700/90 text-white border-emerald-500/40 shadow-sm'
                  : 'bg-dark-900/40 hover:bg-dark-800 text-dark-300 border-dark-800'
              }`}
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              title={`${slice.label}: ${slice.value.toLocaleString()} tokens (${pct}%)`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
                <span className="font-medium truncate text-white/90">{slice.label}</span>
              </div>
              <div className="flex items-center gap-2 ml-3 shrink-0">
                <span className="font-mono text-dark-400 text-[11px]">
                  {slice.value >= 1000 ? `${(slice.value / 1000).toFixed(1)}k` : slice.value}
                </span>
                <span className="font-bold text-emerald-400 min-w-[32px] text-right">
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
