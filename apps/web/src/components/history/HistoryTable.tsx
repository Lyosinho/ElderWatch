/**
 * Tabela do histórico (slide 8): Quando, Pessoa, O que aconteceu, Como terminou, Quem respondeu
 * e Tempo de resposta (barra linear, cheia em 2 min). Cancelados na pulseira ficam esmaecidos.
 * A linha inteira leva ao detalhe do alerta.
 */
import { Link } from 'react-router';
import { formatDayMonthTime, formatDuration, triggerLabel, type AlertSummary } from '@elderwatch/shared';
import { Avatar } from '../Avatar/Avatar';
import { Badge } from '../Badge/Badge';
import { ProgressBar } from '../ProgressBar/ProgressBar';
import { cx } from '../../lib/cx';
import { endedText, responderText, responseBarPct } from './alertText';
import styles from './HistoryTable.module.css';

interface HistoryTableProps {
  rows: AlertSummary[];
  highlightId?: string | null;
  tz?: string;
}

export function HistoryTable({ rows, highlightId, tz }: HistoryTableProps) {
  return (
    <div role="table" aria-label="Alertas do período" className={styles.table}>
      <div role="rowgroup">
        <div role="row" className={cx(styles.row, styles.head)}>
          <span role="columnheader">Quando</span>
          <span role="columnheader">Pessoa</span>
          <span role="columnheader">O que aconteceu</span>
          <span role="columnheader">Como terminou</span>
          <span role="columnheader">Quem respondeu</span>
          <span role="columnheader">Tempo de resposta</span>
        </div>
      </div>
      <div role="rowgroup">
        {rows.map((a) => (
          <HistoryRow key={a.id} alert={a} highlighted={a.id === highlightId} tz={tz} />
        ))}
      </div>
    </div>
  );
}

function HistoryRow({ alert: a, highlighted, tz }: { alert: AlertSummary; highlighted: boolean; tz?: string }) {
  const muted = a.status === 'cancelled';
  return (
    <div
      role="row"
      id={`alerta-${a.id}`}
      className={cx(styles.row, styles.body, muted && styles.muted, highlighted && styles.highlighted)}
    >
      <span role="cell" className={styles.when}>
        <Link to={`/alertas/${a.id}`} className={styles.rowLink} aria-label={`Abrir o alerta de ${a.elder.name}, ${formatDayMonthTime(a.triggeredAt, tz)}`}>
          {formatDayMonthTime(a.triggeredAt, tz)}
        </Link>
      </span>
      <span role="cell" className={styles.person}>
        <Avatar initials={a.elder.initials} size={28} className={styles.avatar} />
        <span className={styles.personName}>{a.elder.name}</span>
      </span>
      <span role="cell">
        {triggerLabel(a.trigger)}
        {a.testMode && (
          <Badge tone="purple" ring={false} className={styles.test}>
            Teste
          </Badge>
        )}
      </span>
      <span role="cell">{endedText(a)}</span>
      <span role="cell">{responderText(a)}</span>
      <span role="cell" className={styles.response}>
        {a.responseMs !== null ? (
          <>
            <ProgressBar value={responseBarPct(a.responseMs)} tone="ink" width={109} className={styles.bar} label={`Tempo de resposta: ${formatDuration(a.responseMs)}`} />
            <span className={styles.responseText}>{formatDuration(a.responseMs)}</span>
          </>
        ) : (
          <span className={styles.none}>—</span>
        )}
      </span>
    </div>
  );
}
