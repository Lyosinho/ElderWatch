/** Card "Hoje": o que aconteceu no dia, do mais recente para o mais antigo. */
import { formatTime, type FeedItem } from '@elderwatch/shared';
import { Link } from 'react-router';
import { useNow } from '../../api/clock';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { cx } from '../../lib/cx';
import { feedItemText } from '../../lib/feedText';
import styles from './TodayCard.module.css';

interface TodayCardProps {
  /** Os registros mais recentes; `total` conta o dia inteiro. */
  items: FeedItem[];
  total: number;
  /** Mostrando o dia inteiro (depois de "Ver os N registros de hoje"). */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  className?: string;
}

export function TodayCard({ items, total, expanded, onExpandedChange, className }: TodayCardProps) {
  const now = useNow(15_000);
  return (
    <Card className={cx(styles.card, className)} aria-labelledby="ew-today-title">
      <CardHeader title="Hoje" titleId="ew-today-title" />
      {items.length === 0 ? (
        <EmptyState title="Nada registrado hoje" />
      ) : (
        <ol className={styles.list}>
          {items.map((item) => {
            const text = feedItemText(item, now);
            const href = item.alert ? `/alertas/${item.alert.id}` : `/pessoas/${item.elder.id}`;
            return (
              <li key={item.id} className={styles.item}>
                <time className={styles.time} dateTime={item.at}>
                  {formatTime(item.at)}
                </time>
                <Link to={href} className={styles.text}>
                  <span className={styles.main}>{text.main}</span>
                  {text.sub && <span className={styles.sub}>{text.sub}</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      )}
      {(expanded || total > items.length) && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => onExpandedChange(!expanded)}
          className={styles.more}
        >
          {expanded ? 'Mostrar menos' : `Ver os ${total} registros de hoje`}
        </Button>
      )}
    </Card>
  );
}
