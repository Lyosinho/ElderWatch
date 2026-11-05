/** Card "Hoje": o que aconteceu no dia, do mais recente para o mais antigo. */
import { formatTime, type FeedItem } from '@elderwatch/shared';
import { Link } from 'react-router';
import { useNow } from '../../api/clock';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { cx } from '../../lib/cx';
import { feedItemText } from '../../lib/feedText';
import styles from './TodayCard.module.css';

interface TodayCardProps {
  items: FeedItem[];
  className?: string;
}

export function TodayCard({ items, className }: TodayCardProps) {
  const now = useNow(15_000);
  const count = items.length === 1 ? '1 registro' : `${items.length} registros`;
  return (
    <Card className={cx(styles.card, className)} aria-labelledby="ew-today-title">
      <CardHeader title="Hoje" titleId="ew-today-title" meta={<span className={styles.count}>{count}</span>} />
      {items.length === 0 ? (
        <EmptyState title="Nada registrado hoje">Quedas, pedidos de ajuda e avisos das pulseiras aparecem aqui.</EmptyState>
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
                  <span className={styles.sub}>{text.sub}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
