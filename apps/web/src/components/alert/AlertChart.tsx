/**
 * Batimentos em volta do alerta (slides 5 e 6): de 7 min antes da queda até agora.
 * Geometria medida nas telas: escala vertical fixa de 50 a 130 bpm ocupando toda a altura,
 * faixa normal da pessoa, marcador laranja da queda em toda a altura, último valor com rótulo.
 * O desenho acompanha a largura do card (ResizeObserver); na largura dos slides coincide.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { formatTime } from '@elderwatch/shared';
import styles from './AlertChart.module.css';

export interface AlertChartProps {
  readings: Array<{ t: number; hr: number | null }>;
  triggeredAt: number;
  now: number;
  /** `takeover` = 84 px (grade 60/100); `detail` = 110 px (grade a cada 20). */
  variant: 'takeover' | 'detail';
  band: { min: number; max: number; label: string };
  markerLabel: string;
  tz?: string;
}

const PLOT_LEFT = 37.5;
const PLOT_RIGHT = 70.5;
/** O instante "agora" fica um pouco antes do fim da área (respiro para o último ponto). */
const NOW_PAD = 3.75;
const Y_MIN = 50;
const Y_MAX = 130;
const MIN = 60_000;

/** Largura aproximada de um rótulo (Inter, ~0,56 em por caractere), para evitar sobreposição. */
const approxWidth = (text: string, fontSize: number) => text.length * fontSize * 0.56;

/**
 * Marcas do eixo do tempo: a cada 2 min a partir do início (como nos slides) quando cabem; em
 * janelas longas (alerta aberto há muito tempo ou encerrado), passos de 5, 10, 30 ou 60 min
 * alinhados ao relógio.
 */
export function timeTicks(start: number, end: number): number[] {
  const span = (end - start) / MIN;
  const step = span <= 12 ? 2 : span <= 30 ? 5 : span <= 60 ? 10 : span <= 180 ? 30 : 60;
  const first = step === 2 ? start : Math.ceil(start / (step * MIN)) * step * MIN;
  const ticks: number[] = [];
  for (let t = first; t <= end; t += step * MIN) ticks.push(t);
  return ticks;
}

export function AlertChart(props: AlertChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.getBoundingClientRect().width);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const height = props.variant === 'takeover' ? 84 : 110;
  return (
    <div ref={ref} className={`${styles.chart} ${props.variant === 'detail' ? styles.detail : ''}`} style={{ height }}>
      {width > 0 && <ChartSvg {...props} width={width} height={height} />}
    </div>
  );
}

function ChartSvg({ readings, triggeredAt, now, variant, band, markerLabel, tz, width, height }: AlertChartProps & { width: number; height: number }) {
  const start = Math.floor((triggeredAt - 7 * MIN) / MIN) * MIN;
  const end = Math.max(now, start + MIN);
  const x0 = PLOT_LEFT;
  const x1 = width - PLOT_RIGHT;
  const sx = (t: number) => x0 + ((t - start) / (end - start)) * (x1 - NOW_PAD - x0);
  const lo = Math.min(Y_MIN, ...readings.filter((r) => r.hr !== null).map((r) => r.hr! - 5));
  const hi = Math.max(Y_MAX, ...readings.filter((r) => r.hr !== null).map((r) => r.hr! + 5));
  const sy = (v: number) => ((hi - v) / (hi - lo)) * height;
  const ticks = variant === 'takeover' ? [band.min, band.max] : [60, 80, 100, 120].filter((v) => v > lo && v < hi);
  const xTicks = timeTicks(start, end);

  const pts = readings.filter((r): r is { t: number; hr: number } => r.hr !== null && r.t >= start - 1 && r.t <= end + 1);
  const path = pts.map((r, i) => `${i ? 'L' : 'M'}${sx(r.t).toFixed(2)} ${sy(r.hr).toFixed(2)}`).join('');
  const last = pts[pts.length - 1];

  // valor da curva no instante do gatilho (para o ponto laranja)
  let markerY: number | null = null;
  const before = [...pts].reverse().find((r) => r.t <= triggeredAt);
  const after = pts.find((r) => r.t >= triggeredAt);
  if (before && after && after.t !== before.t) {
    markerY = sy(before.hr + ((after.hr - before.hr) * (triggeredAt - before.t)) / (after.t - before.t));
  } else if (before ?? after) {
    markerY = sy((before ?? after)!.hr);
  }
  const mx = sx(triggeredAt);

  // "Faixa normal" fica à esquerda; se o rótulo do marcador (à esquerda dele) encostar, vai para a
  // direita da faixa — ou some, se nem lá couber.
  const bandY = sy(band.max) + 15.1;
  const bandW = approxWidth(band.label, 12);
  const markerLeft = mx - 10 - approxWidth(markerLabel, 12.75);
  const sameRow = markerY !== null && Math.abs(markerY - 14 - bandY) < 14;
  let bandLabel: { x: number; anchor: 'start' | 'end' } | null = { x: x0 + 8.5, anchor: 'start' };
  if (sameRow && markerLeft < x0 + 8.5 + bandW + 6) {
    bandLabel = x1 - 8.5 - bandW > mx + 6 ? { x: x1 - 8.5, anchor: 'end' } : null;
  }

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={styles.svg} role="img" aria-label={`Batimentos desde ${formatTime(start, { tz })}${last ? `; agora ${Math.round(last.hr)} bpm` : ''}`}>
      <rect x={x0} y={sy(band.max)} width={x1 - x0} height={sy(band.min) - sy(band.max)} fill="var(--ew-band)" />
      {ticks.map((v) => (
        <line key={`g${v}`} x1={x0} x2={x1} y1={sy(v)} y2={sy(v)} stroke="var(--ew-grid)" strokeWidth={1} />
      ))}
      {bandLabel && (
        <text x={bandLabel.x} y={bandY} textAnchor={bandLabel.anchor} className={styles.bandLabel}>
          {band.label}
        </text>
      )}
      {ticks.map((v) => (
        <text key={`y${v}`} x={x0 - 7.6} y={sy(v) + 4.25} textAnchor="end" className={styles.axis}>
          {v}
        </text>
      ))}
      {xTicks.map((t) => (
        <text key={`x${t}`} x={sx(t)} y={height + 20.2} textAnchor="middle" className={styles.axis}>
          {formatTime(t, { tz })}
        </text>
      ))}
      <line x1={mx} x2={mx} y1={0} y2={height} stroke="var(--ew-orange)" strokeWidth={1.5} />
      {path && <path d={path} fill="none" stroke="var(--ew-ink)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />}
      {markerY !== null && (
        <>
          <circle cx={mx} cy={markerY} r={5.5} fill="var(--ew-orange)" stroke="#ffffff" strokeWidth={2.5} />
          <text x={mx - 10} y={markerY - 14} textAnchor="end" className={styles.markerLabel}>
            {markerLabel}
          </text>
        </>
      )}
      {last && (
        <>
          <circle cx={sx(last.t)} cy={sy(last.hr)} r={4} fill="var(--ew-ink)" stroke="#ffffff" strokeWidth={2} />
          <text x={sx(last.t) + 11} y={sy(last.hr) + 4.25} className={styles.endLabel}>
            {Math.round(last.hr)} bpm
          </text>
        </>
      )}
    </svg>
  );
}
