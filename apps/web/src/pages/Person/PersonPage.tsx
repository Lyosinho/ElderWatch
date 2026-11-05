/**
 * Página da pessoa (slide 7): estado agora, batimentos e oxigenação das últimas 24 horas,
 * estado da pulseira e alertas recentes (RF13, RF14, RF20). Medidas de 1440×900 no CSS.
 */
import { Link, useParams } from 'react-router';
import { Phone } from 'lucide-react';
import {
  batteryEstimateText,
  formatDayMonth,
  formatRelativeDayTime,
  formatTime,
  rssiLabel,
  triggerLabel,
  type AlertSummary,
  type ElderDetail,
  type PersonSummary,
} from '@elderwatch/shared';
import { useElder } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Avatar } from '../../components/Avatar/Avatar';
import { Badge, type BadgeTone } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { outcomeLine } from '../../components/history/alertText';
import { gridValues, hourTicks, steppedDomain } from '../../components/person/chartTicks';
import { TimeSeriesChart } from '../../components/person/TimeSeriesChart';
import { PageHeader } from '../../layout/PageHeader';
import { cx } from '../../lib/cx';
import styles from './PersonPage.module.css';

const DAY = 86_400_000;

export default function PersonPage() {
  const { id } = useParams();
  const query = useElder(id);
  const data = query.data;

  if (query.isError && !data) {
    return (
      <div className={styles.page}>
        <PageHeader title="Pessoa" subtitle=" " />
        <Card className={styles.hrCard}>
          <p className="t-secondary" role="alert">
            {query.error.message || 'Não foi possível carregar esta pessoa.'}
          </p>
        </Card>
      </div>
    );
  }
  if (!data) return <PersonSkeleton />;
  return <PersonView data={data} />;
}

function PersonView({ data }: { data: ElderDetail }) {
  const now = useNow(60_000);
  const { elder, person } = data;
  const subtitle = [
    [`${elder.age} anos`, elder.livingSituation].filter(Boolean).join(', '),
    [elder.addressLine, elder.district, elder.city].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('. ');
  const status = personBadge(person);
  return (
    <div className={styles.page}>
      <PageHeader
        className={styles.header}
        leading={<Avatar initials={elder.initials} size={60} className={styles.avatar} />}
        title={elder.name}
        subtitle={<span className={styles.subtitleText}>{subtitle}</span>}
        aside={
          <div className={styles.actions}>
            {status.href ? (
              <Link to={status.href} className={styles.badgeLink}>
                <Badge tone={status.tone} className={styles.statusBadge}>
                  {status.text}
                </Badge>
              </Link>
            ) : (
              <Badge tone={status.tone} className={styles.statusBadge}>
                {status.text}
              </Badge>
            )}
            {elder.phone && (
              <Button size="lg" icon={<Phone size={18.5} strokeWidth={1.75} />} href={`tel:${elder.phone}`} className={styles.call}>
                Ligar para {elder.shortName}
              </Button>
            )}
          </div>
        }
      />
      <HeartRateCard data={data} now={now} />
      <div className={styles.bottomRow}>
        <OxygenCard data={data} now={now} />
        <BraceletCard data={data} now={now} />
        <RecentAlertsCard data={data} now={now} />
      </div>
    </div>
  );
}

/** Selo de estado do cabeçalho. */
export function personBadge(p: PersonSummary): { tone: BadgeTone; text: string; href?: string } {
  if (p.state === 'alert' && p.activeAlert) {
    return {
      tone: 'orange',
      text: p.activeAlert.trigger === 'fall' ? 'Pode ter caído' : 'Pediu ajuda',
      href: `/alertas/${p.activeAlert.id}`,
    };
  }
  if (p.state === 'attention' && p.attention) {
    switch (p.attention.kind) {
      case 'battery_low': {
        const pct = p.attention.batteryPct ?? p.device?.batteryPct ?? null;
        return { tone: 'purple', text: pct !== null ? `Bateria em ${pct}%` : 'Bateria baixa' };
      }
      case 'off_wrist':
        return { tone: 'purple', text: 'Fora do pulso' };
      case 'offline':
        return { tone: 'purple', text: 'Pulseira sem sinal' };
      case 'no_device':
        return { tone: 'purple', text: 'Sem pulseira' };
    }
  }
  if (p.state === 'inactive') return { tone: 'neutral', text: 'Pulseira desativada' };
  return { tone: 'green', text: 'Tudo bem agora' };
}

/** Início do eixo: primeira leitura da janela (como no slide), ou 24 h atrás se faltarem dados no começo. */
function windowStart(series: ElderDetail['hr24h'], now: number): number {
  const start = now - DAY;
  const first = series.find(([t]) => t >= start)?.[0];
  return first !== undefined && first - start <= 30 * 60_000 ? first : start;
}

function HeartRateCard({ data, now }: { data: ElderDetail; now: number }) {
  const { elder } = data;
  const series = data.hr24h;
  const from = windowStart(series, now);
  const band: [number, number] = [elder.hrNormalMin, elder.hrNormalMax];
  const domain = steppedDomain(
    series.map(([, v]) => v),
    band,
    20,
  );
  const last = series[series.length - 1];
  const fem = elder.pronoun === 'ela';
  return (
    <Card className={styles.hrCard} aria-labelledby="ew-hr-title">
      <CardHeader
        titleId="ew-hr-title"
        title={
          <Link to={`/pessoas/${elder.id}/batimentos`} className={cx(styles.titleLink, styles.hrTitle)}>
            Batimentos nas últimas 24 horas
          </Link>
        }
        meta="Média a cada 10 minutos; durante o alerta, uma leitura a cada 20 s"
      />
      {series.length > 1 ? (
        <TimeSeriesChart
          className={styles.hrChart}
          data={series}
          xDomain={[from, now]}
          yDomain={domain}
          yTicks={gridValues(domain, 20)}
          xTicks={hourTicks(from, now, 4)}
          xTickFormat={(t) => formatTime(t)}
          height={252}
          plot={{ left: 38, right: 70, top: 36.5, bottom: 58 }}
          yLabelX={29.5}
          xLabelBaseline={46.5}
          band={{ from: band[0], to: band[1], label: fem ? 'Faixa normal dela' : 'Faixa normal dele' }}
          markers={data.falls.map((f) => ({
            t: Date.parse(f.at),
            label: `Queda, ${formatTime(f.at)}`,
            href: `/alertas/${f.alertId}`,
          }))}
          endLabel={last ? `${Math.round(last[1])} bpm` : undefined}
          ariaLabel={`Batimentos de ${elder.shortName} nas últimas 24 horas${last ? `; último valor ${Math.round(last[1])} bpm` : ''}`}
        />
      ) : (
        <EmptyState title="Sem leituras nas últimas 24 horas">
          As leituras aparecem aqui quando a pulseira estiver no pulso e conectada.
        </EmptyState>
      )}
    </Card>
  );
}

function OxygenCard({ data, now }: { data: ElderDetail; now: number }) {
  const { elder } = data;
  const series = data.spo2_24h;
  const from = windowStart(series, now);
  const band: [number, number] = [elder.spo2NormalMin, 100];
  const domain = steppedDomain(
    series.map(([, v]) => v),
    band,
    4,
    100,
  );
  const last = series[series.length - 1];
  return (
    <Card className={styles.smallCard} aria-labelledby="ew-spo2-title">
      <CardHeader titleId="ew-spo2-title" title="Oxigenação" meta="24 horas" />
      {series.length > 1 ? (
        <TimeSeriesChart
          className={styles.spo2Chart}
          data={series}
          xDomain={[from, now]}
          yDomain={domain}
          yTicks={gridValues(domain, 4)}
          xTicks={hourTicks(from, now, 8)}
          xTickFormat={(t) => formatTime(t)}
          height={209}
          plot={{ left: 38, right: 70, top: 18.75, bottom: 65.5 }}
          yLabelX={29.5}
          xLabelBaseline={51.5}
          band={{ from: band[0], to: band[1], label: 'Normal' }}
          endLabel={last ? `${Math.round(last[1])}%` : undefined}
          ariaLabel={`Oxigenação de ${elder.shortName} nas últimas 24 horas${last ? `; último valor ${Math.round(last[1])}%` : ''}`}
        />
      ) : (
        <EmptyState title="Sem leituras">Nenhuma medição de oxigenação nas últimas 24 horas.</EmptyState>
      )}
    </Card>
  );
}

function BraceletCard({ data, now }: { data: ElderDetail; now: number }) {
  const dev = data.device;
  if (!dev) {
    return (
      <Card className={styles.smallCard} aria-labelledby="ew-dev-title">
        <CardHeader titleId="ew-dev-title" title="Pulseira" />
        <EmptyState title="Sem pulseira vinculada">A equipe vincula a pulseira em Pulseiras.</EmptyState>
      </Card>
    );
  }
  const pct = dev.batteryPct;
  const low = pct !== null && pct <= 20 && !dev.charging;
  const status: { tone: BadgeTone; text: string } = !dev.online
    ? { tone: 'purple', text: 'Sem sinal' }
    : dev.charging
      ? { tone: 'green', text: 'Carregando' }
      : dev.onWrist === false
        ? { tone: 'purple', text: 'Fora do pulso' }
        : { tone: 'green', text: 'No pulso' };
  const hint = dev.charging
    ? 'Carregando agora'
    : low
      ? 'Carregue hoje para não ficar sem alerta'
      : batteryEstimateText(dev.batteryEmptyAt, now);
  const wifi =
    dev.wifiSsid !== null
      ? `${dev.wifiSsid}, ${rssiLabel(dev.rssi)}`
      : 'Sem informação';
  const version =
    dev.fwVersion !== null
      ? dev.fwUpdatedAt
        ? `${dev.fwVersion}, atualizada em ${formatDayMonth(dev.fwUpdatedAt)}`
        : dev.fwVersion
      : '—';
  return (
    <Card className={styles.smallCard} aria-labelledby="ew-dev-title">
      <CardHeader
        titleId="ew-dev-title"
        title="Pulseira"
        action={
          <Badge tone={status.tone} className={styles.cardBadge}>
            {status.text}
          </Badge>
        }
      />
      <div className={styles.battery}>
        <p className={styles.batteryLine}>
          <span className={cx(styles.batteryLabel, low && styles.batteryLow)}>{low ? 'Carregar hoje' : 'Bateria'}</span>
          <span className={styles.batteryPct}>{pct !== null ? `${pct}%` : '—'}</span>
        </p>
        {pct !== null && (
          <ProgressBar value={pct} tone={low ? 'purple' : 'green'} className={styles.batteryBar} label={`Bateria da pulseira de ${data.elder.shortName}`} />
        )}
        {hint && <p className={styles.batteryHint}>{hint}</p>}
      </div>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>Wi-Fi</dt>
          <dd>{wifi}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Versão</dt>
          <dd>{version}</dd>
        </div>
      </dl>
    </Card>
  );
}

function RecentAlertsCard({ data, now }: { data: ElderDetail; now: number }) {
  const { elder } = data;
  const alerts: AlertSummary[] = data.recentAlerts.slice(0, 3);
  return (
    <Card className={styles.smallCard} aria-labelledby="ew-recent-title">
      <CardHeader
        titleId="ew-recent-title"
        title="Alertas recentes"
        action={
          <Link to={`/historico?pessoa=${elder.id}`} className={styles.seeAll}>
            Ver todos
          </Link>
        }
      />
      {alerts.length === 0 ? (
        <EmptyState title="Nenhum alerta">Quando houver um alerta, ele aparece aqui.</EmptyState>
      ) : (
        <ul className={styles.recent}>
          {alerts.map((a) => (
            <li key={a.id} className={cx(styles.recentItem, a.status === 'cancelled' && styles.recentMuted)}>
              <Link to={`/alertas/${a.id}`} className={styles.recentLink}>
                <span className={styles.recentTop}>
                  <span className={styles.recentType}>{triggerLabel(a.trigger)}</span>
                  <time className={styles.recentWhen} dateTime={a.triggeredAt}>
                    {formatRelativeDayTime(a.triggeredAt, now)}
                  </time>
                </span>
                <span className={styles.recentSub}>{outcomeLine(a)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PersonSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <div className={styles.skeletonHeader}>
        <Skeleton width={60} height={60} radius={30} />
        <span>
          <Skeleton width={260} height={30} />
          <Skeleton width={420} height={16} style={{ marginTop: 12 }} />
        </span>
      </div>
      <Card className={styles.hrCard}>
        <Skeleton width={300} height={20} />
        <Skeleton height={220} style={{ marginTop: 24 }} />
      </Card>
      <div className={styles.bottomRow}>
        {[0, 1, 2].map((i) => (
          <Card key={i} className={styles.smallCard}>
            <Skeleton width={140} height={20} />
          </Card>
        ))}
      </div>
    </div>
  );
}
