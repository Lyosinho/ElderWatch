/**
 * Visão geral (slide 4). Com alerta aberto, a tela inteira vira o modo alerta (slide 5),
 * implementado em `pages/AlertTakeover`.
 */
import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import {
  TODAY_MAX,
  TODAY_PAGE_SIZE,
  art,
  firstName,
  formatAgo,
  formatLongDate,
  formatTime,
  greeting,
  type OverviewResponse,
} from '@elderwatch/shared';
import { useOverview } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Card } from '../../components/Card/Card';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import { COMPACT_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import { AlertTakeover } from '../AlertTakeover/AlertTakeover';
import { AgoraCard } from './AgoraCard';
import { Postcard } from './Postcard';
import { RecipientsCard } from './RecipientsCard';
import { TodayCard } from './TodayCard';
import styles from './OverviewPage.module.css';

export default function OverviewPage() {
  const [todayLimit, setTodayLimit] = useState(TODAY_PAGE_SIZE);
  const overview = useOverview(todayLimit, { placeholderData: keepPreviousData });
  const data = overview.data;

  if (data && data.activeAlerts.length > 0) {
    return <AlertTakeover alerts={data.activeAlerts} overview={data} />;
  }
  return (
    <div className={styles.page}>
      <OverviewHeader data={data} />
      {overview.isError && !data && (
        <Card className={styles.agora}>
          <p className="t-secondary" role="alert">
            Não foi possível carregar a visão geral. {overview.error.message}
          </p>
        </Card>
      )}
      {!data && !overview.isError && <OverviewSkeleton />}
      {data && (
        <>
          <AgoraCard data={data} className={styles.agora} />
          <div className={styles.bottomRow}>
            <TodayCard
              items={data.today}
              total={data.todayTotal}
              expanded={todayLimit === TODAY_MAX}
              onExpandedChange={(open) => setTodayLimit(open ? TODAY_MAX : TODAY_PAGE_SIZE)}
              className={styles.today}
            />
            <RecipientsCard recipients={data.recipients} people={data.people} className={styles.recipients} />
          </div>
        </>
      )}
    </div>
  );
}

/** Frase de resumo do subtítulo: "Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena." */
export function overviewSubtitle(data: OverviewResponse | undefined, now: number): string {
  // sem ninguém acompanhado, o card "Agora" já diz isso
  if (!data || data.people.length === 0) return '';
  const parts = ['Ninguém precisa de ajuda agora.'];
  if (data.lastFall) {
    const p = data.lastFall.elder.pronoun;
    parts.push(`A última queda foi ${formatAgo(now - Date.parse(data.lastFall.at))}, com ${art(p)} ${data.lastFall.elder.shortName}.`);
  } else {
    parts.push('Nenhuma queda registrada.');
  }
  return parts.join(' ');
}

function OverviewHeader({ data }: { data: OverviewResponse | undefined }) {
  const { me } = useSession();
  const now = useNow(1000);
  const compact = useMediaQuery(COMPACT_QUERY);
  const title = `${greeting(now)}, ${firstName(me.user.name)}`;
  const subtitle = data ? overviewSubtitle(data, now) : ' ';
  if (compact) return <Postcard title={title} subtitle={subtitle} now={now} />;
  return (
    <PageHeader
      title={title}
      subtitle={subtitle}
      aside={
        <div className={styles.now}>
          <p className={styles.date}>{formatLongDate(now)}</p>
          <p className={styles.clock}>
            <time dateTime={new Date(now).toISOString()}>{formatTime(now)}</time>
          </p>
        </div>
      }
    />
  );
}

function OverviewSkeleton() {
  return (
    <>
      <Card className={styles.agora} aria-busy="true">
        <Skeleton width={80} height={20} />
        <div style={{ display: 'grid', gap: 18, marginTop: 28 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={40} />
          ))}
        </div>
      </Card>
      <div className={styles.bottomRow}>
        <Card className={styles.today}>
          <Skeleton width={60} height={20} />
        </Card>
        <Card className={styles.recipients}>
          <Skeleton width={200} height={20} />
        </Card>
      </div>
    </>
  );
}
