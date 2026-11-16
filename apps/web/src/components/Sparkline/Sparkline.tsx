/**
 * Minigráfico de linha (batimentos das últimas 6 horas na visão geral).
 * O primeiro e o último ponto ocupam toda a largura; o mínimo e o máximo ocupam toda a altura
 * útil. O último ponto ganha um ponto escuro com contorno branco.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { SeriesPoint } from '@elderwatch/shared';

interface SparklineProps {
  data: SeriesPoint[];
  /** Largura em px. Com `fluid`, é a largura máxima e o gráfico acompanha o contêiner. */
  width?: number;
  fluid?: boolean;
  height?: number;
  /** Folgas internas (px) para o traço e o ponto final. */
  padLeft?: number;
  padRight?: number;
  padY?: number;
  strokeWidth?: number;
  color?: string;
  dotRadius?: number;
  className?: string;
  ariaLabel?: string;
}

export function Sparkline(props: SparklineProps) {
  const { fluid, width = 145, className } = props;
  const ref = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!fluid || !ref.current) return;
    const el = ref.current;
    const update = () => setMeasured(Math.min(width, el.getBoundingClientRect().width));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fluid, width]);
  if (!fluid) return <SparklineSvg {...props} />;
  return (
    <span ref={ref} className={className} style={{ display: 'block', maxWidth: width }}>
      {measured !== null && measured > 20 && <SparklineSvg {...props} className={undefined} width={measured} />}
    </span>
  );
}

function SparklineSvg({
  data,
  width = 145,
  height = 31.5,
  padLeft = 2.7,
  padRight = 2.15,
  padY = 4.75,
  strokeWidth = 1.75,
  color = 'var(--ew-ink)',
  dotRadius = 2.5,
  className,
  ariaLabel,
}: SparklineProps) {
  if (data.length === 0) {
    return <svg width={width} height={height} className={className} aria-hidden="true" />;
  }
  const t0 = data[0]![0];
  const t1 = data[data.length - 1]![0];
  let vmin = Infinity;
  let vmax = -Infinity;
  for (const [, v] of data) {
    if (v < vmin) vmin = v;
    if (v > vmax) vmax = v;
  }
  const spanT = t1 - t0 || 1;
  const spanV = vmax - vmin || 1;
  const x = (t: number) => padLeft + ((t - t0) / spanT) * (width - padLeft - padRight);
  const y = (v: number) =>
    vmax === vmin ? height / 2 : padY + (1 - (v - vmin) / spanV) * (height - 2 * padY);
  const d = data.map(([t, v], i) => `${i === 0 ? 'M' : 'L'}${x(t).toFixed(2)} ${y(v).toFixed(2)}`).join('');
  const [lt, lv] = data[data.length - 1]!;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      // o ponto final (raio 3,5 + contorno de 2) passa da folga da direita: sem isto, saía cortado
      overflow="visible"
      className={className}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      <path d={d} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="miter" strokeMiterlimit={4} />
      <circle cx={x(lt)} cy={y(lv)} r={dotRadius + 1} fill={color} stroke="#ffffff" strokeWidth={2} />
    </svg>
  );
}
