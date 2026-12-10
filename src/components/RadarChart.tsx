import React from 'react';
import { getSubScoreLabels, type NoodleCategory, type SubScores } from '../types/noodle';

interface RadarChartProps {
  category: NoodleCategory;
  scores: SubScores;
}

export const RadarChart: React.FC<RadarChartProps> = ({ category, scores }) => {
  const labels = getSubScoreLabels(category);
  const cx = 130;
  const cy = 96;
  const maxR = 62;

  const axes = [
    { key: 'noodle', label: labels.noodle, value: scores.noodle, dx: 0, dy: -1, textAnchor: 'middle' as const, lx: cx, ly: cy - maxR - 14 },
    { key: 'soupOrSauce', label: labels.soupOrSauce, value: scores.soupOrSauce, dx: 1, dy: 0, textAnchor: 'start' as const, lx: cx + maxR + 10, ly: cy + 4 },
    { key: 'toppings', label: labels.toppings, value: scores.toppings, dx: 0, dy: 1, textAnchor: 'middle' as const, lx: cx, ly: cy + maxR + 20 },
    { key: 'vibe', label: labels.vibe, value: scores.vibe, dx: -1, dy: 0, textAnchor: 'end' as const, lx: cx - maxR - 10, ly: cy + 4 },
  ];

  const ringPoints = (level: number) => {
    const r = (maxR * level) / 5;
    return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
  };

  const dataCoords = axes.map((a) => {
    const r = (maxR * Math.max(0.4, Math.min(5, a.value))) / 5;
    return { x: cx + a.dx * r, y: cy + a.dy * r };
  });
  const dataPolygon = dataCoords.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 260 194" className="w-full max-w-[268px]" role="img" aria-label="四维风味评分图">
        {/* Background rings */}
        {[1, 2, 3, 4, 5].map((lv) => (
          <polygon
            key={lv}
            points={ringPoints(lv)}
            fill={lv === 5 ? '#FAF6F0' : 'none'}
            stroke="#DFD2C0"
            strokeWidth={lv === 5 ? 1.2 : 0.9}
            strokeDasharray={lv === 5 ? undefined : '3 3'}
          />
        ))}
        {/* Cross axes */}
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#EAE0D2" strokeWidth="1" />
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#EAE0D2" strokeWidth="1" />

        {/* Data polygon */}
        <polygon
          points={dataPolygon}
          fill="rgba(228, 125, 85, 0.22)"
          stroke="#E47D55"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* Vertex dots */}
        {dataCoords.map((pt, idx) => (
          <circle
            key={axes[idx].key}
            cx={pt.x}
            cy={pt.y}
            r="3.8"
            fill="#FFFDF9"
            stroke="#E47D55"
            strokeWidth="2.2"
          />
        ))}

        {/* Labels with score */}
        {axes.map((a) => (
          <text
            key={a.key}
            x={a.lx}
            y={a.ly}
            textAnchor={a.textAnchor}
            fill="#6B5B53"
            fontSize="11"
            fontWeight="600"
          >
            {a.label} <tspan fill="#E47D55">{a.value}</tspan>
          </text>
        ))}
      </svg>
    </div>
  );
};
