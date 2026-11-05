/**
 * Gráfico de linha em SVG próprio (controle total do traço para reproduzir as telas).
 * Recursos: linhas de grade com rótulos no eixo Y, faixa normal com rótulo, marcas no eixo X,
 * marcador de evento (linha laranja vertical + ponto + rótulo) e ponto final com rótulo.
 *
 * A geometria é dada em px: `plot` define a área de desenho dentro do SVG. Sem `width`, o
 * gráfico ocupa a largura do contêiner (ResizeObserver) mantendo as folgas em px — assim, na
 * largura da referência, o desenho coincide pixel a pixel.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { SeriesPoint } from '@elderwatch/shared';
import styles from './LineChart.module.css';

export interface LineChartMarker {
  /** Instante do evento (epoch ms). */
  t: number;
  label?: string;
  /** Lado do rótulo em relação à linha vertical. */
  labelSide?: 'left' | 'right';
  /** Distância do rótulo acima do ponto (px). */
  labelOffsetY?: number;
}

export interface LineChartProps {
  data: SeriesPoint[];
  /** Domínio do tempo [início, fim] (epoch ms). */
  xDomain: [number, number];
  /** Domínio dos valores [mínimo, máximo] mapeado para `plot.bottom`/`plot.top`. */
  yDomain: [number, number];
  height: number;
  width?: number;
  plot: { left: number; right: number; top: number; bottom: number };
  /** Linhas de grade horizontais (valores) com rótulo à esquerda. */
  yTicks?: number[];
  yTickFormat?: (v: number) => string;
  /** Posição X do texto dos rótulos Y (alinhado à direita nesse ponto). */
  yLabelX?: number;
  xTicks?: number[];
  xTickFormat?: (t: number) => string;
  /** Distância (px) do fim da área de desenho até a linha de base dos rótulos X. */
  xLabelBaseline?: number;
  band?: { from: number; to: number; label?: string };
  marker?: LineChartMarker;
  /** Texto ao lado do último ponto (ex.: "72 bpm"). */
  endLabel?: string;
  strokeWidth?: number;
  color?: string;
  dotRadius?: number;
  /** Mostra as linhas de grade (padrão: sim). */
  grid?: boolean;
  ariaLabel: string;
  className?: string;
  children?: ReactNode;
}

export function LineChart(props: LineChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (props.width !== undefined || !ref.current) return;
    const el = ref.current;
    const update = () => setMeasured(el.getBoundingClientRect().width);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [props.width]);

  const width = props.width ?? measured;
  return (
    <div ref={ref} className={props.className} style={{ width: props.width ?? '100%', height: props.height }}>
      {width !== null && width > 0 && <ChartSvg {...props} width={width} />}
    </div>
  );
}

function ChartSvg(p: LineChartProps & { width: number }) {
  const {
    data,
    xDomain,
    yDomain,
    width,
    height,
    plot,
    yTicks = [],
    yTickFormat = (v) => String(v),
    yLabelX,
    xTicks = [],
    xTickFormat = (t) => String(t),
    xLabelBaseline = 22,
    band,
    marker,
    endLabel,
    strokeWidth = 1.75,
    color = 'var(--ew-ink)',
    dotRadius = 2.75,
    grid = true,
  } = p;
  const x0 = plot.left;
  const x1 = width - plot.right;
  const yTop = plot.top;
  const yBottom = height - plot.bottom;
  const sx = (t: number) => x0 + ((t - xDomain[0]) / (xDomain[1] - xDomain[0] || 1)) * (x1 - x0);
  const sy = (v: number) => yBottom - ((v - yDomain[0]) / (yDomain[1] - yDomain[0] || 1)) * (yBottom - yTop);

  const inDomain = data.filter(([t]) => t >= xDomain[0] - 1 && t <= xDomain[1] + 1);
  const path = inDomain.map(([t, v], i) => `${i === 0 ? 'M' : 'L'}${sx(t).toFixed(2)} ${sy(v).toFixed(2)}`).join('');
  const last = inDomain[inDomain.length - 1];

  // valor da série no instante do marcador (interpolado)
  let markerY: number | null = null;
  if (marker) {
    const before = [...inDomain].reverse().find(([t]) => t <= marker.t);
    const after = inDomain.find(([t]) => t >= marker.t);
    if (before && after && after[0] !== before[0]) {
      const k = (marker.t - before[0]) / (after[0] - before[0]);
      markerY = sy(before[1] + (after[1] - before[1]) * k);
    } else if (before ?? after) {
      markerY = sy((before ?? after)![1]);
    }
  }
  const labelX = yLabelX ?? x0 - 12;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={p.ariaLabel}
      className={styles.svg}
    >
      {band && (
        <g>
          <rect x={x0} y={sy(band.to)} width={x1 - x0} height={sy(band.from) - sy(band.to)} fill="var(--ew-band)" />
          {band.label && (
            <text x={x0 + 11} y={sy(band.to) + 17} className={styles.bandLabel}>
              {band.label}
            </text>
          )}
        </g>
      )}
      {grid &&
        yTicks.map((v) => (
          <line key={`g${v}`} x1={x0} x2={x1} y1={sy(v)} y2={sy(v)} stroke="var(--ew-grid)" strokeWidth={1} shapeRendering="crispEdges" />
        ))}
      {yTicks.map((v) => (
        <text key={`y${v}`} x={labelX} y={sy(v) + 4.5} textAnchor="end" className={styles.axis}>
          {yTickFormat(v)}
        </text>
      ))}
      {xTicks.map((t) => (
        <text key={`x${t}`} x={sx(t)} y={yBottom + xLabelBaseline} textAnchor="middle" className={styles.axis}>
          {xTickFormat(t)}
        </text>
      ))}
      {marker && (
        <line
          x1={sx(marker.t)}
          x2={sx(marker.t)}
          y1={Math.max(0, yTop - 26)}
          y2={yBottom + 12}
          stroke="var(--ew-orange)"
          strokeWidth={1.5}
        />
      )}
      {path && <path d={path} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />}
      {marker && markerY !== null && (
        <>
          <circle cx={sx(marker.t)} cy={markerY} r={5} fill="var(--ew-orange)" stroke="#ffffff" strokeWidth={2} />
          {marker.label && (
            <text
              x={sx(marker.t) + (marker.labelSide === 'right' ? 10 : -8)}
              y={markerY - (marker.labelOffsetY ?? 14)}
              textAnchor={marker.labelSide === 'right' ? 'start' : 'end'}
              className={styles.markerLabel}
            >
              {marker.label}
            </text>
          )}
        </>
      )}
      {last && (
        <>
          <circle cx={sx(last[0])} cy={sy(last[1])} r={dotRadius + 1} fill={color} stroke="#ffffff" strokeWidth={2} />
          {endLabel && (
            <text x={sx(last[0]) + 10} y={sy(last[1]) + 5} className={styles.endLabel}>
              {endLabel}
            </text>
          )}
        </>
      )}
      {p.children}
    </svg>
  );
}
