/**
 * "O que aconteceu até agora" (slide 5): eixo proporcional ao tempo, da queda até o próximo
 * aviso automático (ou agora). Janela de cancelamento hachurada, trecho percorrido em escuro,
 * traço de "Agora" e o próximo aviso em círculo tracejado.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatTime, type AlertDetail } from '@elderwatch/shared';
import { horizontalEntries, windowLabel, type AlertTextContext } from './alertText';
import { layoutTimeline, layoutTopLabels, timeToX } from './timelineLayout';
import styles from './HorizontalTimeline.module.css';

/** Distância (px) entre as bordas do conteúdo do card e o primeiro/último ponto. */
const INSET = 75;
const LABEL_WIDTH = 130;
const COMPACT_WIDTH = 64;
/** Altura do bloco (entre o cabeçalho do card e o preenchimento inferior). */
const LINE_Y = 60;
const R = 9.5;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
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
  return [ref, width] as const;
}

export function HorizontalTimeline({ alert, ctx }: { alert: AlertDetail; ctx: AlertTextContext }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const entries = useMemo(() => horizontalEntries(alert, ctx), [alert, ctx]);
  const start = Date.parse(alert.triggeredAt);
  const end = Math.max(ctx.now, ...entries.map((e) => e.at));
  const left = INSET;
  const right = Math.max(left + 1, width - INSET);
  const opts = {
    start,
    end,
    left,
    right,
    boundLeft: 0,
    boundRight: width,
    labelWidth: LABEL_WIDTH,
    compactWidth: COMPACT_WIDTH,
    gap: 10,
  };
  const placed = width > 0 ? layoutTimeline(entries.map(({ id, at, priority }) => ({ id, at, priority })), opts) : [];
  const xOf = (t: number) => timeToX(t, opts);
  const sentX = alert.sentAt ? xOf(Date.parse(alert.sentAt)) : null;
  const nowX = Math.min(right, xOf(ctx.now));
  const fallX = xOf(start);
  const future = entries.filter((e) => e.dot === 'dashed');
  const lastX = Math.max(nowX, ...future.map((e) => xOf(e.at)));
  const winLabel = windowLabel(alert);
  // larguras aproximadas dos rótulos de cima (13,5 px): só para evitar colisão entre eles
  const { nowLabelX } = layoutTopLabels(fallX, winLabel.length * 6.6, nowX, 101, width);
  const nowText = `Agora, ${formatTime(ctx.now, { tz: ctx.tz, seconds: true })}`;
  const showWindow = sentX !== null && sentX - fallX > 2;
  const stripeId = `ew-hatch-${alert.id}`;

  return (
    <div ref={ref} className={styles.block}>
      {width > 0 && (
        <>
          {showWindow && (
            <p className={styles.windowLabel} style={{ left: fallX + 0.5 }}>
              {winLabel}
            </p>
          )}
          <p className={styles.nowLabel} style={{ left: nowLabelX }}>
            {nowText}
          </p>
          <svg className={styles.svg} width={width} height={40} viewBox={`0 ${LINE_Y - 20} ${width} 40`} aria-hidden="true">
            <defs>
              <pattern id={stripeId} patternUnits="userSpaceOnUse" width={12.5} height={12.5} patternTransform={`translate(${fallX + 2.5} 0) rotate(45)`}>
                <rect width={12.5} height={12.5} fill="#fcefe8" />
                <rect width={1.8} height={12.5} fill="#f8d9c9" />
              </pattern>
            </defs>
            {/* trecho futuro (até o próximo aviso) */}
            {lastX > nowX + 1 && <line x1={nowX} x2={lastX} y1={LINE_Y} y2={LINE_Y} stroke="var(--ew-border)" strokeWidth={3} />}
            {/* trecho percorrido */}
            {sentX !== null && nowX > sentX && <line x1={sentX} x2={nowX} y1={LINE_Y} y2={LINE_Y} stroke="var(--ew-text)" strokeWidth={3} />}
            {/* janela de cancelamento */}
            {showWindow && (
              <rect
                x={fallX}
                y={LINE_Y - 10.75}
                width={sentX! - fallX}
                height={21.5}
                rx={10.75}
                fill={`url(#${stripeId})`}
                stroke="#f2b89c"
                strokeWidth={1.5}
              />
            )}
            {/* traço de agora */}
            <line x1={nowX - 0.25} x2={nowX - 0.25} y1={LINE_Y - 15} y2={LINE_Y + 14} stroke="var(--ew-text)" strokeWidth={2} strokeLinecap="round" />
            {/* pontos */}
            {placed.map((p) => {
              const e = entries.find((x) => x.id === p.id)!;
              if (e.dot === 'orange') {
                return <circle key={p.id} cx={p.x} cy={LINE_Y} r={R + 1.5} fill="var(--ew-orange)" stroke="#ffffff" strokeWidth={3} />;
              }
              if (e.dot === 'dashed') {
                return (
                  <circle
                    key={p.id}
                    cx={p.x}
                    cy={LINE_Y}
                    r={8.25}
                    fill="#ffffff"
                    stroke="var(--ew-text-3)"
                    strokeWidth={3}
                    strokeDasharray="6.05 2.59"
                    transform={`rotate(-93 ${p.x} ${LINE_Y})`}
                  />
                );
              }
              return <circle key={p.id} cx={p.x} cy={LINE_Y} r={R} fill="var(--ew-text)" />;
            })}
          </svg>
          {placed.map((p) => {
            const e = entries.find((x) => x.id === p.id)!;
            const w = p.compact ? COMPACT_WIDTH : LABEL_WIDTH;
            return (
              <div key={p.id} className={styles.event} style={{ left: p.labelX - w / 2, width: w }}>
                <p className={styles.time}>{formatTime(e.at, { tz: ctx.tz, seconds: true })}</p>
                {!p.compact && <p className={styles.desc}>{e.title}</p>}
              </div>
            );
          })}
          <ol className="sr-only">
            {entries.map((e) => (
              <li key={e.id}>
                {formatTime(e.at, { tz: ctx.tz, seconds: true })}: {e.title}
                {e.dot === 'dashed' ? ' (agendado)' : ''}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
