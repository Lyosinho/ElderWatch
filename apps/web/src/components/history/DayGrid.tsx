/**
 * "Setembro, dia a dia" (slide 8): uma linha por pessoa e uma coluna por dia do período.
 * Bolinha cheia = o alerta chegou a alguém; anel = cancelado na própria pulseira.
 * O dia de hoje fica destacado e os dias futuros, mais claros. Cada bolinha é um botão
 * que leva à linha correspondente da tabela. Em telas estreitas (`maxDays`), mostra no máximo uma
 * semana por vez, terminando hoje, com setas para os dias anteriores e seguintes.
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DEFAULTS,
  dayKey,
  daysInPeriod,
  formatDayMonth,
  outcomeLabel,
  triggerLabel,
  type AlertSummary,
  type ElderRef,
} from '@elderwatch/shared';
import { cx } from '../../lib/cx';
import { Button } from '../Button/Button';
import { cancelledText, reachedSomeone } from './alertText';
import styles from './DayGrid.module.css';

interface DayGridProps {
  period: string;
  people: ElderRef[];
  rows: AlertSummary[];
  /** Agora (relógio do servidor), para destacar hoje e esmaecer os dias futuros. */
  now: number;
  tz?: string;
  /** Escolha de uma bolinha: id do alerta mais recente do dia. */
  onSelect?: (alertId: string) => void;
  selectedId?: string | null;
  /** No máximo esta quantidade de dias por vez (telas estreitas), com setas para navegar. */
  maxDays?: number;
}

interface Column {
  key: string; // YYYY-MM-DD
  day: number;
}

/** Colunas do período: os dias do mês ou os 7 dias que terminam hoje. */
export function periodColumns(period: string, now: number, tz: string = DEFAULTS.timezone): Column[] {
  if (period === 'last7') {
    const out: Column[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = dayKey(now - i * 86_400_000, tz);
      out.push({ key, day: Number(key.slice(8)) });
    }
    return out;
  }
  const n = daysInPeriod(period);
  return Array.from({ length: n }, (_, i) => ({ key: `${period}-${String(i + 1).padStart(2, '0')}`, day: i + 1 }));
}

function describe(a: AlertSummary, tz: string): string {
  const what = triggerLabel(a.trigger);
  const how = a.status === 'cancelled' ? cancelledText(a) : a.closed ? outcomeLabel(a.closed.outcome) : 'em aberto';
  return `${what}, ${formatDayMonth(a.triggeredAt, tz)}: ${how.charAt(0).toLowerCase()}${how.slice(1)}`;
}

/**
 * Dias visíveis (índices das colunas): no máximo `span`, terminando em `end`. Não passa de `lastIndex`
 * (hoje, no mês atual: não se navega para o futuro) e, no começo do mês, sempre mostra `span` dias.
 */
export function dayWindow(count: number, lastIndex: number, end: number, span: number) {
  const size = Math.min(span, count);
  const limit = Math.min(lastIndex, count - 1);
  const last = Math.max(size - 1, Math.min(end, limit));
  const start = last - size + 1;
  return { start, end: last, canPrev: start > 0, canNext: last < limit };
}

/** As bolinhas de um dia: cheia para os alertas que chegaram a alguém, anel para os cancelados na pulseira. */
export function cellGroups(list: AlertSummary[]): { reached: boolean; alerts: AlertSummary[] }[] {
  return [
    { reached: true, alerts: list.filter(reachedSomeone) },
    { reached: false, alerts: list.filter((a) => !reachedSomeone(a)) },
  ].filter((g) => g.alerts.length > 0);
}

export function DayGrid({
  period,
  people,
  rows,
  now,
  tz = DEFAULTS.timezone,
  onSelect,
  selectedId,
  maxDays,
}: DayGridProps) {
  const all = periodColumns(period, now, tz);
  const today = dayKey(now, tz);
  const todayInPeriod = all.findIndex((c) => c.key === today);
  const lastIndex = todayInPeriod >= 0 ? todayInPeriod : all.length - 1;
  const [end, setEnd] = useState(lastIndex);
  const view = dayWindow(all.length, lastIndex, end, maxDays ?? all.length);
  const columns = all.slice(view.start, view.end + 1);
  const windowed = columns.length < all.length;
  const todayIndex = columns.findIndex((c) => c.key === today);

  // pessoa → dia → alertas (do mais recente para o mais antigo, como vêm da API)
  const byCell = new Map<string, AlertSummary[]>();
  for (const a of rows) {
    const k = `${a.elder.id}|${dayKey(a.triggeredAt, tz)}`;
    const list = byCell.get(k) ?? [];
    list.push(a);
    byCell.set(k, list);
  }

  return (
    <>
      {windowed && (
        <div className={styles.weekNav}>
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronLeft size={16} strokeWidth={1.75} />}
            aria-label="Dias anteriores"
            disabled={!view.canPrev}
            onClick={() => setEnd(view.end - columns.length)}
          />
          <span className={styles.weekLabel}>
            Dias {columns[0]!.day} a {columns[columns.length - 1]!.day}
          </span>
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronRight size={16} strokeWidth={1.75} />}
            aria-label="Próximos dias"
            disabled={!view.canNext}
            onClick={() => setEnd(view.end + columns.length)}
          />
        </div>
      )}
      <div
        className={styles.grid}
        style={{ gridTemplateColumns: `var(--ew-daygrid-names) repeat(${columns.length}, minmax(0, 1fr))` }}
        role="grid"
        aria-label="Alertas por pessoa e por dia"
      >
        {todayIndex >= 0 && (
          <div
            className={styles.today}
            style={{ gridColumn: `${todayIndex + 2} / span 1`, gridRow: `1 / span ${people.length + 1}` }}
            aria-hidden="true"
          />
        )}
        <div role="row" className={styles.headRow}>
          <span role="columnheader" className={styles.corner}>
            <span className="sr-only">Pessoa</span>
          </span>
          {columns.map((c) => (
            <span
              role="columnheader"
              key={c.key}
              className={cx(
                styles.dayNum,
                c.key === today && styles.dayToday,
                c.key > today && styles.dayFuture,
                // com o mês inteiro em telas estreitas, só aparecem 1, 5, 10, 15… e hoje
                !windowed && c.day !== 1 && c.day % 5 !== 0 && styles.dayMinor,
              )}
              aria-label={c.key === today ? `${c.day}, hoje` : String(c.day)}
            >
              {c.day}
            </span>
          ))}
        </div>
        {people.map((p) => (
          <div role="row" key={p.id} className={styles.row}>
            <span role="rowheader" className={styles.name} title={p.name}>
              <span className={styles.nameFull}>{p.name}</span>
              <span className={styles.nameShort} aria-hidden="true">
                {p.shortName}
              </span>
            </span>
            {columns.map((c) => {
              const list = byCell.get(`${p.id}|${c.key}`);
              if (!list || list.length === 0)
                return <span role="gridcell" key={c.key} className={styles.cell} />;
              const groups = cellGroups(list);
              return (
                <span
                  role="gridcell"
                  key={c.key}
                  className={cx(styles.cell, groups.length > 1 && styles.cellPair)}
                >
                  {groups.map((g) => {
                    const label = `${p.name}: ${g.alerts.map((a) => describe(a, tz)).join('; ')}`;
                    return (
                      <button
                        key={g.reached ? 'reached' : 'cancelled'}
                        type="button"
                        className={cx(
                          styles.dot,
                          g.reached ? styles.dotFilled : styles.dotRing,
                          g.alerts.some((a) => a.id === selectedId) && styles.dotSelected,
                        )}
                        aria-label={label}
                        title={label}
                        onClick={() => onSelect?.(g.alerts[0]!.id)}
                      >
                        {g.alerts.length > 1 && <span className={styles.count}>{g.alerts.length}</span>}
                      </button>
                    );
                  })}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

/** Legenda do gráfico ("Chegou a alguém" / "Cancelado na pulseira"). */
export function DayGridLegend({ className }: { className?: string }) {
  return (
    <span className={cx(styles.legend, className)}>
      <span className={styles.legendItem}>
        <span className={cx(styles.legendDot, styles.dotFilled)} aria-hidden="true" />
        Chegou a alguém
      </span>
      <span className={styles.legendItem}>
        <span className={cx(styles.legendDot, styles.dotRing)} aria-hidden="true" />
        Cancelado na pulseira
      </span>
    </span>
  );
}
