/**
 * Batimentos em volta do alerta (slides 5 e 6): de 7 min antes da queda até agora.
 * Geometria medida nas telas: escala vertical fixa de 50 a 130 bpm ocupando toda a altura,
 * faixa normal da pessoa, marcador laranja da queda em toda a altura, último valor com rótulo.
 * O desenho acompanha a largura do card (ResizeObserver); na largura dos slides coincide.
 * Em alerta longo ou antigo, o gráfico termina 10 min depois da última leitura e as marcas do
 * tempo passam a horas ou dias, sem rótulos encavalados.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { formatDayMonth, formatTime, zonedParts } from '@elderwatch/shared';
import { dayTicks, hourTicks } from '../person/chartTicks';
import { markerLabelSides } from '../person/TimeSeriesChart';
import { cx } from '../../lib/cx';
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
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Sem leitura nova, o gráfico termina este tempo depois da última, em vez de esticar até agora. */
const QUIET_TAIL = 10 * MIN;
/** Distância mínima entre as marcas do tempo, como nos gráficos da pessoa. */
const MIN_TICK_SPACING = 52;
/** Passos das marcas do tempo: em minutos (o de 2 conta do início, como nos slides), horas e dias. */
const MINUTE_STEPS = [2, 5, 10, 30];
const HOUR_STEPS = [1, 2, 3, 6, 12];
const LONGEST_DAY_STEP = 30;
const DAY_STEPS = [1, 2, 7, 14, LONGEST_DAY_STEP];

/** Largura aproximada de um rótulo (Inter, ~0,56 em por caractere), para evitar sobreposição. */
const approxWidth = (text: string, fontSize: number) => text.length * fontSize * 0.56;

/** Trecho ocupado por um rótulo: de `left` a `right`, com a linha de base em `y`. */
interface LabelSpan {
  left: number;
  right: number;
  y: number;
}

interface PlacedLabel {
  x: number;
  anchor: 'start' | 'end';
  span: LabelSpan;
}

/** Dois rótulos na mesma altura que se tocam (com 6 px de folga). */
const collide = (a: LabelSpan, b: LabelSpan) => Math.abs(a.y - b.y) < 14 && a.left < b.right + 6 && b.left < a.right + 6;

/** Rótulo do marcador: à esquerda termina 10 px antes da linha; à direita começa 10 px depois. */
function markerText(side: 'left' | 'right', mx: number, y: number, width: number): PlacedLabel {
  if (side === 'left') return { x: mx - 10, anchor: 'end', span: { left: mx - 10 - width, right: mx, y } };
  return { x: mx + 10, anchor: 'start', span: { left: mx, right: mx + 10 + width, y } };
}

/**
 * Janela do gráfico: de 7 min antes do gatilho até agora (ou o encerramento). Se a pulseira parou
 * de medir, termina 10 min depois da última leitura, para a curva não virar um risco no canto.
 */
export function chartWindow(triggeredAt: number, now: number, lastReadingAt: number | null): [number, number] {
  const start = Math.floor((triggeredAt - 7 * MIN) / MIN) * MIN;
  const quietEnd = Math.max(triggeredAt, lastReadingAt ?? triggeredAt) + QUIET_TAIL;
  return [start, Math.max(Math.min(now, quietEnd), start + MIN)];
}

export interface TimeAxis {
  ticks: number[];
  format: (t: number) => string;
}

/**
 * Marcas do eixo do tempo: até 7, sem encostar umas nas outras. A cada 2 min a partir do início
 * (como nos slides) quando cabem; senão a cada 5, 10 ou 30 min, horas ou dias, alinhadas ao
 * relógio local. Nas marcas de hora, a meia-noite mostra a data ("24/11").
 */
export function timeAxis(start: number, end: number, plotWidth = Number.POSITIVE_INFINITY, tz?: string): TimeAxis {
  const intervals = Math.min(6, plotWidth / MIN_TICK_SPACING);
  const fits = (step: number) => end - start <= step * intervals;
  const time = (t: number) => formatTime(t, { tz });
  const minutes = MINUTE_STEPS.find((m) => fits(m * MIN));
  if (minutes !== undefined) {
    const step = minutes * MIN;
    const ticks: number[] = [];
    for (let t = minutes === 2 ? start : Math.ceil(start / step) * step; t <= end; t += step) ticks.push(t);
    return { ticks, format: time };
  }
  const hours = HOUR_STEPS.find((h) => fits(h * HOUR));
  if (hours !== undefined) {
    const withDate = (t: number) => {
      const p = zonedParts(t, tz);
      return p.hour === 0 && p.minute === 0 ? formatDayMonth(t, tz) : time(t);
    };
    return { ticks: hourTicks(start, end, hours, 0, tz), format: withDate };
  }
  const days = DAY_STEPS.find((d) => fits(d * DAY)) ?? LONGEST_DAY_STEP;
  return { ticks: dayTicks(start, end, days, tz), format: (t) => formatDayMonth(t, tz) };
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
  const measured = readings.filter((r): r is { t: number; hr: number } => r.hr !== null);
  const [start, end] = chartWindow(triggeredAt, now, measured[measured.length - 1]?.t ?? null);
  const x0 = PLOT_LEFT;
  const x1 = width - PLOT_RIGHT;
  const sx = (t: number) => x0 + ((t - start) / (end - start)) * (x1 - NOW_PAD - x0);
  const lo = Math.min(Y_MIN, ...measured.map((r) => r.hr - 5));
  const hi = Math.max(Y_MAX, ...measured.map((r) => r.hr + 5));
  const sy = (v: number) => ((hi - v) / (hi - lo)) * height;
  const ticks = variant === 'takeover' ? [band.min, band.max] : [60, 80, 100, 120].filter((v) => v > lo && v < hi);
  const axis = timeAxis(start, end, x1 - NOW_PAD - x0, tz);

  const pts = measured.filter((r) => r.t >= start - 1 && r.t <= end + 1);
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

  // "Queda, 14:32:05" fica à esquerda do marcador, como nos slides; à direita quando ali não cabe
  // (alerta longo, marcador colado no começo); sem rótulo se nem lá couber
  const markerW = approxWidth(markerLabel, 12.75);
  const [side] = markerLabelSides([mx], [x0, x1], markerW);
  const marker = markerY !== null && side ? markerText(side, mx, markerY - 14, markerW) : null;

  // "Faixa normal" fica à esquerda; se encostar no rótulo do marcador, vai para a direita da faixa,
  // ou some se nem lá couber
  const bandY = sy(band.max) + 15.1;
  const bandW = approxWidth(band.label, 12);
  const bandSpots: PlacedLabel[] = [
    { x: x0 + 8.5, anchor: 'start', span: { left: x0 + 8.5, right: x0 + 8.5 + bandW, y: bandY } },
    { x: x1 - 8.5, anchor: 'end', span: { left: x1 - 8.5 - bandW, right: x1 - 8.5, y: bandY } },
  ];
  const bandLabel = bandSpots.find((s) => !marker || !collide(s.span, marker.span)) ?? null;

  // o último valor sai se cair em cima do rótulo do marcador (ele também está nos números acima)
  const lastSpan = last && { left: sx(last.t) + 11, right: sx(last.t) + 11 + approxWidth(`${Math.round(last.hr)} bpm`, 12.5), y: sy(last.hr) + 4.25 };
  const showLastLabel = lastSpan !== undefined && !(marker && collide(marker.span, lastSpan));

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
      {axis.ticks.map((t) => (
        <text key={`x${t}`} x={sx(t)} y={height + 20.2} textAnchor="middle" className={styles.axis}>
          {axis.format(t)}
        </text>
      ))}
      <line x1={mx} x2={mx} y1={0} y2={height} stroke="var(--ew-orange)" strokeWidth={1.5} />
      {path && <path d={path} fill="none" stroke="var(--ew-ink)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />}
      {markerY !== null && (
        <>
          <circle cx={mx} cy={markerY} r={5.5} fill="var(--ew-orange)" stroke="#ffffff" strokeWidth={2.5} />
          {marker && (
            <text x={marker.x} y={marker.span.y} textAnchor={marker.anchor} className={cx(styles.markerLabel, marker.anchor === 'start' && styles.onCurve)}>
              {markerLabel}
            </text>
          )}
        </>
      )}
      {last && (
        <>
          <circle cx={sx(last.t)} cy={sy(last.hr)} r={4} fill="var(--ew-ink)" stroke="#ffffff" strokeWidth={2} />
          {showLastLabel && (
            <text x={sx(last.t) + 11} y={sy(last.hr) + 4.25} className={styles.endLabel}>
              {Math.round(last.hr)} bpm
            </text>
          )}
        </>
      )}
    </svg>
  );
}
