/**
 * Batimentos e oxigenação por período (RF14, docs/TELAS.md): 24 horas, 7, 30 ou 90 dias.
 * Números do período, gráficos com a faixa normal da pessoa e marcadores das quedas do período
 * (vindos da própria consulta de leituras). As leituras ficam guardadas por 90 dias (RN07).
 */
import { Link, useParams, useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import {
  READING_PERIODS,
  art,
  formatDayMonth,
  formatDecimal,
  formatTime,
  type ElderDetail,
  type ReadingPeriod,
  type ReadingsResponse,
} from '@elderwatch/shared';
import { useElder, useElderReadings } from '../../api/hooks';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { gridValues, periodAxis, steppedDomain } from '../../components/person/chartTicks';
import { TimeSeriesChart, type ChartMarker } from '../../components/person/TimeSeriesChart';
import { PageHeader } from '../../layout/PageHeader';
import { cx } from '../../lib/cx';
import styles from './PersonReadingsPage.module.css';

const LABELS: Record<ReadingPeriod, string> = { 1: '24 horas', 7: '7 dias', 30: '30 dias', 90: '90 dias' };

/** Lê `?dias=` da URL (padrão: 24 horas). */
export function periodFromParam(value: string | null): ReadingPeriod {
  const n = Number(value);
  return (READING_PERIODS as readonly number[]).includes(n) ? (n as ReadingPeriod) : 1;
}

/** Marcadores de queda do período: hora em 24 h ("Queda, 14:32"), dia nos demais ("Queda, 27/09"). */
export function fallMarkers(falls: ReadingsResponse['falls'], days: ReadingPeriod): ChartMarker[] {
  return falls.map((f) => ({
    t: Date.parse(f.at),
    label: `Queda, ${days === 1 ? formatTime(f.at) : formatDayMonth(f.at)}`,
    href: `/alertas/${f.alertId}`,
  }));
}

/** "a cada 10 minutos", "a cada hora", "a cada 4 horas", "a cada 12 horas". */
export function bucketText(minutes: number): string {
  if (minutes < 60) return `uma média a cada ${minutes} minutos`;
  if (minutes === 60) return 'uma média por hora';
  return `uma média a cada ${minutes / 60} horas`;
}

export default function PersonReadingsPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const days = periodFromParam(params.get('dias'));
  const elder = useElder(id);
  const readings = useElderReadings(id, days, { placeholderData: keepPreviousData });

  const setDays = (d: ReadingPeriod) => {
    const next = new URLSearchParams(params);
    if (d === 1) next.delete('dias');
    else next.set('dias', String(d));
    setParams(next, { replace: true });
  };

  const e = elder.data?.elder;
  const name = e?.name ?? 'Pessoa';
  const data = readings.data;

  const markers = fallMarkers(data?.falls ?? [], days);

  return (
    <div className={styles.page}>
      <Link to={`/pessoas/${id}`} className={styles.back}>
        <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" />
        {e ? `Voltar para ${art(e.pronoun)} ${e.shortName}` : 'Voltar'}
      </Link>
      <PageHeader
        title="Batimentos e oxigenação"
        subtitle={e ? `${name} · ${data ? bucketText(data.bucketMinutes) : 'uma média a cada 10 minutos'}` : ' '}
        className={styles.header}
      />

      <div className={styles.periods} role="radiogroup" aria-label="Período">
        {READING_PERIODS.map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={d === days}
            className={cx(styles.period, d === days && styles.periodActive)}
            onClick={() => setDays(d)}
          >
            {LABELS[d]}
          </button>
        ))}
      </div>

      {readings.isError && !data ? (
        <Card className={styles.card}>
          <p className="t-secondary" role="alert">
            Não foi possível carregar as leituras. {readings.error.message}
          </p>
        </Card>
      ) : !data || !elder.data ? (
        <ReadingsSkeleton />
      ) : (
        <ReadingsBody data={data} detail={elder.data} days={days} markers={markers} busy={readings.isFetching} />
      )}

      <p className={styles.note}>
        As leituras ficam guardadas por 90 dias. São valores de acompanhamento, não são diagnóstico.
      </p>
    </div>
  );
}

function fmt(v: number | null, digits = 0): string {
  if (v === null) return '—';
  return digits === 0 || Number.isInteger(v) ? String(Math.round(v)) : formatDecimal(v, digits);
}

function ReadingsBody({
  data,
  detail,
  days,
  markers,
  busy,
}: {
  data: ReadingsResponse;
  detail: ElderDetail;
  days: ReadingPeriod;
  markers: ChartMarker[];
  busy: boolean;
}) {
  const { elder } = detail;
  const from = Date.parse(data.from);
  const to = Date.parse(data.to);
  const axis = periodAxis(from, to);
  const hrBand: [number, number] = [elder.hrNormalMin, elder.hrNormalMax];
  const spBand: [number, number] = [elder.spo2NormalMin, 100];
  const hrDomain = steppedDomain(
    data.hr.map(([, v]) => v),
    hrBand,
    20,
  );
  const spDomain = steppedDomain(
    data.spo2.map(([, v]) => v),
    spBand,
    4,
    100,
  );
  const lastHr = data.hr[data.hr.length - 1];
  const lastSp = data.spo2[data.spo2.length - 1];
  const s = data.stats;
  const period = LABELS[days];
  return (
    <div className={styles.body} aria-busy={busy || undefined}>
      <div className={styles.stats}>
        <Card className={styles.statCard} aria-label={`Batimentos em ${period}`}>
          <p className={styles.statLabel}>Batimentos</p>
          <dl className={styles.statRow}>
            <Stat label="média" value={fmt(s.hrAvg)} unit="bpm" />
            <Stat label="mínimo" value={fmt(s.hrMin)} unit="bpm" />
            <Stat label="máximo" value={fmt(s.hrMax)} unit="bpm" />
          </dl>
        </Card>
        <Card className={styles.statCard} aria-label={`Oxigenação em ${period}`}>
          <p className={styles.statLabel}>Oxigenação</p>
          <dl className={styles.statRow}>
            <Stat label="média" value={fmt(s.spo2Avg, 1)} unit="%" />
            <Stat label="mínima" value={fmt(s.spo2Min, 1)} unit="%" />
          </dl>
        </Card>
        <Card className={styles.statCard} aria-label="Leituras">
          <p className={styles.statLabel}>Leituras</p>
          <dl className={styles.statRow}>
            <Stat label={`em ${period}`} value={s.count.toLocaleString('pt-BR')} />
          </dl>
        </Card>
      </div>

      <Card className={styles.card} aria-labelledby="ew-readings-hr">
        <CardHeader titleId="ew-readings-hr" title={`Batimentos, ${period}`} meta={bucketText(data.bucketMinutes).replace(/^uma/, 'Uma')} />
        {data.hr.length > 1 ? (
          <TimeSeriesChart
            className={styles.chart}
            data={data.hr}
            xDomain={[from, to]}
            yDomain={hrDomain}
            yTicks={gridValues(hrDomain, 20)}
            xTicks={axis.ticks}
            xTickFormat={axis.format}
            height={252}
            plot={{ left: 38, right: 70, top: 36.5, bottom: 58 }}
            yLabelX={29.5}
            xLabelBaseline={46.5}
            band={{ from: hrBand[0], to: hrBand[1], label: elder.pronoun === 'ela' ? 'Faixa normal dela' : 'Faixa normal dele' }}
            markers={markers}
            endLabel={lastHr ? `${Math.round(lastHr[1])} bpm` : undefined}
            ariaLabel={`Batimentos de ${elder.shortName}, ${period}`}
          />
        ) : (
          <EmptyState title="Sem leituras neste período">As leituras aparecem quando a pulseira está no pulso e conectada.</EmptyState>
        )}
      </Card>

      <Card className={styles.card} aria-labelledby="ew-readings-spo2">
        <CardHeader titleId="ew-readings-spo2" title={`Oxigenação, ${period}`} meta="Estimativa da pulseira, sem uso clínico" />
        {data.spo2.length > 1 ? (
          <TimeSeriesChart
            className={styles.chart}
            data={data.spo2}
            xDomain={[from, to]}
            yDomain={spDomain}
            yTicks={gridValues(spDomain, 4)}
            xTicks={axis.ticks}
            xTickFormat={axis.format}
            height={220}
            plot={{ left: 38, right: 70, top: 20, bottom: 58 }}
            yLabelX={29.5}
            xLabelBaseline={46.5}
            band={{ from: spBand[0], to: spBand[1], label: 'Normal' }}
            endLabel={lastSp ? `${Math.round(lastSp[1])}%` : undefined}
            ariaLabel={`Oxigenação de ${elder.shortName}, ${period}`}
          />
        ) : (
          <EmptyState title="Sem leituras neste período">Nenhuma medição de oxigenação no período.</EmptyState>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className={styles.stat}>
      <dt className={styles.statName}>{label}</dt>
      <dd className={styles.statValue}>
        {value}
        {unit && <span className={styles.statUnit}>{unit === '%' ? '%' : ` ${unit}`}</span>}
      </dd>
    </div>
  );
}

function ReadingsSkeleton() {
  return (
    <div className={styles.body} aria-busy="true">
      <div className={styles.stats}>
        {[0, 1, 2].map((i) => (
          <Card key={i} className={styles.statCard}>
            <Skeleton width={110} height={16} />
            <Skeleton width={160} height={34} style={{ marginTop: 14 }} />
          </Card>
        ))}
      </div>
      <Card className={styles.card}>
        <Skeleton width={240} height={20} />
        <Skeleton height={220} style={{ marginTop: 24 }} />
      </Card>
    </div>
  );
}
