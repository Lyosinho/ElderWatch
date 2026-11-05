/**
 * Visão geral em modo alerta (slide 5): substitui a tela calma quando há alerta aberto.
 * O alerta principal é o mais antigo que ninguém assumiu; os demais aparecem em faixas
 * compactas. No celular, vira a tela de socorro em tela cheia (slide 9).
 */
import { useMemo } from 'react';
import { Droplet, HeartPulse, Hourglass } from 'lucide-react';
import { DEFAULTS, g, type AlertSummary, type OverviewResponse } from '@elderwatch/shared';
import { useAlert } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Card, CardHeader } from '../../components/Card/Card';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { AlertChart } from '../../components/alert/AlertChart';
import { AlertStrip, AlertTakeoverHero } from '../../components/alert/AlertHero';
import { AlertMetrics } from '../../components/alert/AlertMetrics';
import { HorizontalTimeline } from '../../components/alert/HorizontalTimeline';
import { MobileAlert } from '../../components/alert/MobileAlert';
import { WhereCard } from '../../components/alert/WhereCard';
import { hrMetric, spo2Metric, stillMetric } from '../../components/alert/alertText';
import { useAlertPresence } from '../../components/alert/useAlertPresence';
import { useSession } from '../../layout/session';
import { PHONE_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import cardStyles from '../../components/alert/alertCard.module.css';
import styles from './AlertTakeover.module.css';

export interface AlertTakeoverProps {
  alerts: AlertSummary[];
  overview: OverviewResponse;
}

/** Alerta principal: o mais antigo sem "Estou a caminho"; se todos foram assumidos, o mais antigo. */
export function pickPrimary(alerts: AlertSummary[]): { primary: AlertSummary; others: AlertSummary[] } {
  const byAge = [...alerts].sort((a, b) => Date.parse(a.triggeredAt) - Date.parse(b.triggeredAt));
  const primary = byAge.find((a) => !a.ack) ?? byAge[0]!;
  return { primary, others: byAge.filter((a) => a.id !== primary.id) };
}

export function AlertTakeover({ alerts }: AlertTakeoverProps) {
  const { me } = useSession();
  const now = useNow(1000);
  const phone = useMediaQuery(PHONE_QUERY);
  const { primary, others } = useMemo(() => pickPrimary(alerts), [alerts]);
  const detail = useAlert(primary.id);
  const alert = detail.data;
  useAlertPresence(alert ?? primary, { markSeen: true });
  const ctx = { now, meId: me.user.id, tz: me.timezone };

  if (!alert) {
    return (
      <div className={styles.page} aria-busy="true">
        <div className={styles.heroLoading}>
          <Skeleton width={420} height={36} />
        </div>
      </div>
    );
  }

  if (phone) return <MobileAlert alert={alert} ctx={ctx} />;

  const p = alert.elder.pronoun;
  const event = alert.trigger === 'fall' ? 'Queda' : 'SOS';
  return (
    <div className={styles.page}>
      <AlertTakeoverHero alert={alert} ctx={ctx} />
      {others.length > 0 && (
        <div className={styles.others} aria-label="Outros alertas abertos">
          {others.map((o) => (
            <OtherAlert key={o.id} alert={o} now={now} />
          ))}
        </div>
      )}
      <Card className={`${styles.timeline} ${cardStyles.card}`} aria-labelledby="ew-tl-title">
        <CardHeader
          title="O que aconteceu até agora"
          titleId="ew-tl-title"
          meta={`Horários enviados pela pulseira ${g(p, 'da', 'do')} ${alert.elder.shortName}`}
        />
        <HorizontalTimeline alert={alert} ctx={ctx} />
      </Card>
      <div className={styles.bottomRow}>
        <Card className={`${styles.now} ${cardStyles.card}`} aria-labelledby="ew-now-title">
          <CardHeader title={`${alert.elder.shortName} agora`} titleId="ew-now-title" meta={`Uma leitura a cada ${DEFAULTS.alertReadingEveryS} s`} />
          <div className={styles.metrics}>
            <AlertMetrics
              items={[
                { key: 'hr', icon: <HeartPulse size={16} strokeWidth={1.75} />, label: 'Batimentos', metric: hrMetric(alert) },
                { key: 'spo2', icon: <Droplet size={16} strokeWidth={1.75} />, label: 'Oxigenação', metric: spo2Metric(alert) },
                { key: 'still', icon: <Hourglass size={16} strokeWidth={1.75} />, label: 'Sem se mexer', metric: stillMetric(alert, ctx, 'takeover') },
              ]}
            />
          </div>
          <div className={styles.chart}>
            <AlertChart
              variant="takeover"
              readings={alert.readings}
              triggeredAt={Date.parse(alert.triggeredAt)}
              now={now}
              band={{ min: alert.elder.hrNormalMin, max: alert.elder.hrNormalMax, label: `Faixa normal ${g(p, 'dela', 'dele')}` }}
              markerLabel={event}
              tz={me.timezone}
            />
          </div>
        </Card>
        <WhereCard alert={alert} ctx={ctx} showNotified className={styles.where} />
      </div>
    </div>
  );
}

/** Outro alerta aberto ao mesmo tempo: faixa compacta que leva ao detalhe. */
function OtherAlert({ alert, now }: { alert: AlertSummary; now: number }) {
  useAlertPresence(alert, { markSeen: false });
  return <AlertStrip alert={alert} now={now} />;
}
