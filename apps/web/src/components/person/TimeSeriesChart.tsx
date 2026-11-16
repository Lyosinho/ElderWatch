/**
 * Gráfico de tempo das páginas da pessoa (batimentos e oxigenação). Usa o `LineChart` da
 * fundação para grade, rótulos dos eixos, linha e ponto final, e desenha por cima — com a mesma
 * escala — o rótulo da faixa normal, os marcadores de queda e o rótulo do último valor, nas
 * posições medidas no slide 7. A largura vem do contêiner (ResizeObserver).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { SeriesPoint } from '@elderwatch/shared';
import { LineChart } from '../LineChart/LineChart';
import styles from './TimeSeriesChart.module.css';

export interface ChartMarker {
  t: number;
  label: string;
  /** Destino ao clicar no marcador (ex.: detalhe do alerta). */
  href?: string;
}

export interface TimeSeriesChartProps {
  data: SeriesPoint[];
  xDomain: [number, number];
  yDomain: [number, number];
  yTicks: number[];
  yTickFormat?: (v: number) => string;
  xTicks: number[];
  xTickFormat: (t: number) => string;
  height: number;
  /** Folgas da área de desenho dentro do SVG (px). */
  plot: { left: number; right: number; top: number; bottom: number };
  /** X do fim dos rótulos do eixo Y (alinhados à direita). */
  yLabelX: number;
  /** Distância do fim da área de desenho até a linha de base dos rótulos X. */
  xLabelBaseline: number;
  band?: { from: number; to: number; label?: string };
  markers?: ChartMarker[];
  endLabel?: string;
  ariaLabel: string;
  className?: string;
}

/** Geometria medida no slide 7 (px CSS). */
const BAND_LABEL_DX = 8.25; // da borda esquerda da área de desenho ao início do texto
const BAND_LABEL_DY = 15.4; // do topo da faixa à linha de base do texto
const MARKER_EXTEND = 26; // a linha laranja passa 26 px além da grade, em cima e embaixo
const MARKER_LABEL_DX = 10.25; // do marcador ao fim do rótulo "Queda, 14:32"
const MARKER_LABEL_DY = 11.9; // do centro do ponto à linha de base do rótulo
const END_LABEL_DX = 10.5; // do ponto final ao início de "72 bpm"
const END_LABEL_DY = 5.2; // do centro do ponto final à linha de base
const DOT_RADIUS = 3.1; // raio escuro do ponto final (o anel branco tem 2 px)
const MIN_TICK_SPACING = 52; // em telas estreitas, marcas alternadas para os rótulos não se tocarem
const MIN_PLOT_FOR_MARKER_LABEL = 480; // abaixo disso o marcador mostra só a linha e o ponto
const MARKER_LABEL_W = 84; // largura de "Queda, 14:32" a 12,5 px, com folga
const MARKER_LABEL_GAP = 6; // espaço mínimo entre o rótulo e outra linha ou rótulo

export type MarkerLabelSide = 'left' | 'right' | null;

/**
 * Lado do rótulo de cada marcador (`xs` em ordem crescente). O do slide 7 fica à esquerda; se ali o
 * texto bateria noutro marcador ou no rótulo dele, vai para a direita; se nem lá couber, o marcador
 * fica só com a linha e o ponto. `bounds` limita os rótulos (a área de desenho até o último ponto).
 */
export function markerLabelSides(xs: number[], bounds: [number, number], labelWidth = MARKER_LABEL_W): MarkerLabelSide[] {
  const placed: [number, number][] = [];
  const fits = ([a, b]: [number, number], own: number) =>
    a >= bounds[0] &&
    b <= bounds[1] &&
    xs.every((x) => x === own || x < a - MARKER_LABEL_GAP || x > b + MARKER_LABEL_GAP) &&
    placed.every(([pa, pb]) => b + MARKER_LABEL_GAP < pa || a > pb + MARKER_LABEL_GAP);
  return xs.map((x) => {
    const spans: [MarkerLabelSide, [number, number]][] = [
      ['left', [x - MARKER_LABEL_DX - labelWidth, x - MARKER_LABEL_DX]],
      ['right', [x + MARKER_LABEL_DX, x + MARKER_LABEL_DX + labelWidth]],
    ];
    const choice = spans.find(([, span]) => fits(span, x));
    if (!choice) return null;
    placed.push(choice[1]);
    return choice[0];
  });
}

/** Mantém uma marca a cada 2, 3… até o espaçamento mínimo (preserva o alinhamento das horas). */
export function thinTicks(ticks: number[], plotWidth: number, minSpacing = MIN_TICK_SPACING): number[] {
  if (ticks.length < 2) return ticks;
  let step = 1;
  while (step < ticks.length && (plotWidth / ticks.length) * step < minSpacing) step++;
  return ticks.filter((_, i) => i % step === 0);
}

export function TimeSeriesChart(p: TimeSeriesChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.getBoundingClientRect().width);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className={p.className} style={{ height: p.height }}>
      {width !== null && width > 0 && <ChartBody {...p} width={width} />}
    </div>
  );
}

function ChartBody(p: TimeSeriesChartProps & { width: number }) {
  const { data, xDomain, yDomain, width, height, plot } = p;
  const x0 = plot.left;
  const x1 = width - plot.right;
  const yTop = plot.top;
  const yBottom = height - plot.bottom;
  const sx = (t: number) => x0 + ((t - xDomain[0]) / (xDomain[1] - xDomain[0] || 1)) * (x1 - x0);
  const sy = (v: number) => yBottom - ((v - yDomain[0]) / (yDomain[1] - yDomain[0] || 1)) * (yBottom - yTop);
  const inDomain = data.filter(([t]) => t >= xDomain[0] - 1 && t <= xDomain[1] + 1);
  const last = inDomain[inDomain.length - 1];
  const xTicks = thinTicks(p.xTicks, x1 - x0);
  const showMarkerLabels = x1 - x0 >= MIN_PLOT_FOR_MARKER_LABEL;

  /**
   * Valor no instante do marcador: a última leitura até ele (o ponto fica na base do pico,
   * como no slide 7 — o salto dos batimentos vem depois da queda).
   */
  const valueAt = (t: number): number | null => {
    let before: SeriesPoint | undefined;
    for (const pt of inDomain) {
      if (pt[0] <= t) before = pt;
      else return (before ?? pt)[1];
    }
    return before?.[1] ?? null;
  };

  const markers = (p.markers ?? [])
    .map((m) => ({ ...m, x: sx(m.t) }))
    .filter((m) => m.x >= x0 - 0.5 && m.x <= x1 + 0.5)
    .sort((a, b) => a.x - b.x);
  // os rótulos não passam do último ponto: à direita dele fica o rótulo do valor ("72 bpm")
  const labelSides = markerLabelSides(
    markers.map((m) => m.x),
    [x0, last ? Math.min(x1, sx(last[0]) - DOT_RADIUS) : x1],
  );

  return (
    <LineChart
      data={data}
      xDomain={xDomain}
      yDomain={yDomain}
      width={width}
      height={height}
      plot={plot}
      yTicks={p.yTicks}
      yTickFormat={p.yTickFormat}
      yLabelX={p.yLabelX}
      xTicks={xTicks}
      xTickFormat={p.xTickFormat}
      xLabelBaseline={p.xLabelBaseline}
      band={p.band ? { from: p.band.from, to: p.band.to } : undefined}
      dotRadius={DOT_RADIUS}
      ariaLabel={p.ariaLabel}
    >
      {p.band?.label && (
        <text x={x0 + BAND_LABEL_DX} y={sy(p.band.to) + BAND_LABEL_DY} className={styles.bandLabel}>
          {p.band.label}
        </text>
      )}
      {markers.map((m, i) => {
        const { x } = m;
        const v = valueAt(m.t);
        const y = v === null ? null : sy(v);
        const side = labelSides[i];
        const content = (
          <g className={styles.marker}>
            <line
              x1={x}
              x2={x}
              y1={sy(yDomain[1]) - MARKER_EXTEND}
              y2={sy(yDomain[0]) + MARKER_EXTEND}
              stroke="var(--ew-orange)"
              strokeWidth={1.5}
            />
            {y !== null && (
              <>
                <circle cx={x} cy={y} r={5} fill="var(--ew-orange)" stroke="#ffffff" strokeWidth={2} />
                {showMarkerLabels && side && (
                  <text
                    x={side === 'left' ? x - MARKER_LABEL_DX : x + MARKER_LABEL_DX}
                    y={y - MARKER_LABEL_DY}
                    textAnchor={side === 'left' ? 'end' : 'start'}
                    className={styles.markerLabel}
                  >
                    {m.label}
                  </text>
                )}
              </>
            )}
          </g>
        );
        return m.href ? (
          <a key={m.t} href={m.href} aria-label={m.label}>
            {content}
          </a>
        ) : (
          <g key={m.t}>{content}</g>
        );
      })}
      {last && p.endLabel && (
        <text x={sx(last[0]) + END_LABEL_DX} y={sy(last[1]) + END_LABEL_DY} className={styles.endLabel}>
          {p.endLabel}
        </text>
      )}
    </LineChart>
  );
}
