import React from "react";

export default function ScoreRing({ value = 0, size = 120, stroke = 8, label = "Match", color = "var(--ink)", track = "var(--sand)", fontSize }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
        />
      </svg>
      <div className="val">
        <div>
          <b style={{ fontSize: fontSize || size * 0.3 }}>{Math.round(pct)}</b>
          {label && <small>{label}</small>}
        </div>
      </div>
    </div>
  );
}
