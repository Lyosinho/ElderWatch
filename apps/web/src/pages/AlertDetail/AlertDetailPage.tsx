/**
 * Detalhe do alerta (slide 6). Com o alerta aberto: herói compacto, o que a pulseira mediu,
 * linha do tempo, como encerrar e onde a pessoa está. No celular (< 600 px) mostra a tela de
 * socorro (slide 9) — "?completo=1" abre esta versão. Encerrado ou cancelado na pulseira:
 * resumo neutro com o desfecho.
 */
import { Hourglass, HeartPulse, BellRing, Zap } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { DEFAULTS, formatTime, g, outcomeLabel, periodOf, type AlertDetail } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useAlert } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { AlertChart } from '../../components/alert/AlertChart';
import { AlertCompactHero, AlertSettledHero } from '../../components/alert/AlertHero';
import { AlertMetrics, type MetricItem } from '../../components/alert/AlertMetrics';
import { CloseAlertForm } from '../../components/alert/CloseAlertForm';
import { MobileAlert } from '../../components/alert/MobileAlert';
import { VerticalTimeline } from '../../components/alert/VerticalTimeline';
import { WhereCard } from '../../components/alert/WhereCard';
import { hrMetric, impactMetric, sosMetric, stillMetric, verticalEntries, type AlertTextContext } from '../../components/alert/alertText';
import { useAlertPresence } from '../../components/alert/useAlertPresence';
import { useSession } from '../../layout/session';
import { PHONE_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import cardStyles from '../../components/alert/alertCard.module.css';
import styles from './AlertDetailPage.module.css';

export default function AlertDetailPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const full = params.get('completo') === '1';
  const phone = useMediaQuery(PHONE_QUERY);
  const { me } = useSession();
  const now = useNow(1000);
  const q = useAlert(id);
  const alert = q.data;
  useAlertPresence(alert, { markSeen: true });

  if (q.isPending) {
    return (
      <div className={styles.page} aria-busy="true">
        <Skeleton height={134} radius={20} />
      </div>
    );
  }
  if (q.isError || !alert) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    return (
      <div className={styles.page}>
        <EmptyState
          title={notFound ? 'Alerta não encontrado' : 'Não foi possível abrir o alerta'}
          action={
            <Button href="/" variant="secondary">
              Voltar para a visão geral
            </Button>
          }
        >
          {notFound ? 'Ele pode ter sido removido ou você não tem acesso a esta pessoa.' : q.error?.message}
        </EmptyState>
      </div>
    );
  }

  const ctx: AlertTextContext & { meId: string } = { now, meId: me.user.id, tz: me.timezone };
  if (alert.status === 'open' && phone && !full) return <MobileAlert alert={alert} ctx={ctx} />;

  const open = alert.status === 'open';
  // cancelado na pulseira: sem medições nem desfecho — a linha do tempo ocupa a coluna da esquerda
  const cancelled = alert.status === 'cancelled';
  const timeline = (
    <Card className={cardStyles.card} aria-labelledby="ew-vt-title">
      <CardHeader title="Linha do tempo" titleId="ew-vt-title" />
      <VerticalTimeline entries={verticalEntries(alert, ctx)} tz={me.timezone} />
    </Card>
  );
  return (
    <div className={styles.page}>
      {open ? <AlertCompactHero alert={alert} ctx={ctx} /> : <AlertSettledHero alert={alert} ctx={ctx} />}
      <div className={styles.columns}>
        <div className={styles.left}>
          {cancelled ? timeline : <MeasuredCard alert={alert} ctx={ctx} />}
          {open ? <CloseAlertForm alert={alert} /> : alert.closed ? <OutcomeCard alert={alert} ctx={ctx} /> : null}
        </div>
        <div className={styles.right}>
          {!cancelled && timeline}
          <WhereCard alert={alert} ctx={ctx} showNotified={false} />
        </div>
      </div>
    </div>
  );
}

/** "O que a pulseira mediu": impacto (ou SOS), imobilidade, batimentos e o gráfico. */
function MeasuredCard({ alert, ctx }: { alert: AlertDetail; ctx: AlertTextContext }) {
  const p = alert.elder.pronoun;
  const event = alert.trigger === 'fall' ? 'a queda' : 'o pedido';
  const first: MetricItem =
    alert.trigger === 'fall'
      ? { key: 'impact', icon: <Zap size={16} strokeWidth={1.75} />, label: 'Impacto', metric: impactMetric(alert) }
      : { key: 'sos', icon: <BellRing size={16} strokeWidth={1.75} />, label: 'Botão SOS', metric: sosMetric(alert, ctx) };
  const hms = formatTime(alert.triggeredAt, { tz: ctx.tz, seconds: true });
  return (
    <Card className={cardStyles.card} aria-labelledby="ew-measured-title">
      <CardHeader
        title="O que a pulseira mediu"
        titleId="ew-measured-title"
        meta={alert.status === 'open' ? `Uma leitura a cada ${DEFAULTS.alertReadingEveryS} s desde ${event}` : 'Leituras durante o alerta'}
      />
      <div className={styles.metrics}>
        <AlertMetrics
          items={[
            first,
            { key: 'still', icon: <Hourglass size={16} strokeWidth={1.75} />, label: 'Sem se mexer', metric: stillMetric(alert, ctx, 'detail') },
            { key: 'hr', icon: <HeartPulse size={16} strokeWidth={1.75} />, label: 'Batimentos', metric: hrMetric(alert) },
          ]}
        />
      </div>
      <div className={styles.chart}>
        <AlertChart
          variant="detail"
          readings={alert.readings}
          triggeredAt={Date.parse(alert.triggeredAt)}
          now={alert.closed ? Date.parse(alert.closed.at) : ctx.now}
          band={{ min: alert.elder.hrNormalMin, max: alert.elder.hrNormalMax, label: `Faixa normal ${g(p, 'dela', 'dele')}` }}
          markerLabel={`${alert.trigger === 'fall' ? 'Queda' : 'SOS'}, ${hms}`}
          tz={ctx.tz}
        />
      </div>
    </Card>
  );
}

/** Como terminou (alerta encerrado): desfecho, quem encerrou e a observação. */
function OutcomeCard({ alert, ctx }: { alert: AlertDetail; ctx: AlertTextContext }) {
  const closed = alert.closed!;
  const who = closed.by ? (closed.by.id === ctx.meId ? 'Você' : closed.by.name) : 'Alguém';
  return (
    <Card className={cardStyles.card} aria-labelledby="ew-outcome-title">
      <CardHeader title="Como terminou" titleId="ew-outcome-title" meta={formatTime(closed.at, { tz: ctx.tz })} />
      <dl className={styles.outcome}>
        <div>
          <dt>Desfecho</dt>
          <dd>{outcomeLabel(closed.outcome)}</dd>
        </div>
        <div>
          <dt>Encerrado por</dt>
          <dd>{who}</dd>
        </div>
        {alert.firstSeen && (
          <div>
            <dt>Primeira resposta</dt>
            <dd>
              {alert.firstSeen.by.id === ctx.meId ? 'Você' : alert.firstSeen.by.name}
              {alert.responseMs !== null ? `, em ${Math.round(alert.responseMs / 1000)} s` : ''}
            </dd>
          </div>
        )}
      </dl>
      {closed.note && <p className={styles.note}>“{closed.note}”</p>}
      <p className={styles.historyLink}>
        {/* o histórico lê `?periodo=`; o mês é o do fuso de exibição, não o de UTC */}
        <Link to={`/historico?periodo=${periodOf(alert.triggeredAt, ctx.tz)}`}>Ver no histórico de alertas</Link>
      </p>
    </Card>
  );
}
