/**
 * Card "Agora": cada pessoa acompanhada com batimentos das últimas 6 horas, oxigenação,
 * bateria da pulseira e último sinal (RF13, RF20). Linha inteira leva à página da pessoa.
 */
import { Link } from 'react-router';
import { formatAgo, formatSyncAgo, type OverviewPerson, type OverviewResponse } from '@elderwatch/shared';
import { useNow } from '../../api/clock';
import { Avatar } from '../../components/Avatar/Avatar';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import { Sparkline } from '../../components/Sparkline/Sparkline';
import { cx } from '../../lib/cx';
import styles from './AgoraCard.module.css';

interface AgoraCardProps {
  data: OverviewResponse;
  className?: string;
}

export function AgoraCard({ data, className }: AgoraCardProps) {
  const now = useNow(1000);
  const meta = data.lastSyncAt
    ? `Pulseiras sincronizadas ${formatSyncAgo(now - Date.parse(data.lastSyncAt))}`
    : 'Nenhuma pulseira sincronizada ainda';
  return (
    <Card className={cx(styles.card, className)} aria-labelledby="ew-agora-title">
      <CardHeader title="Agora" titleId="ew-agora-title" meta={meta} />
      {data.people.length === 0 ? (
        <EmptyState title="Ninguém acompanhado ainda">
          Quando a equipe cadastrar uma pessoa e vincular a pulseira, ela aparece aqui.
        </EmptyState>
      ) : (
        <div role="table" aria-labelledby="ew-agora-title" className={styles.table}>
          <div role="rowgroup">
            <div role="row" className={cx(styles.row, styles.head)}>
              <span role="columnheader">Pessoa</span>
              <span role="columnheader">Batimentos, últimas 6 horas</span>
              <span role="columnheader">Oxigenação</span>
              <span role="columnheader">Pulseira</span>
              <span role="columnheader">Último sinal</span>
            </div>
          </div>
          <div role="rowgroup">
            {data.people.map((p) => (
              <AgoraRow key={p.elder.id} person={p} now={now} />
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function AgoraRow({ person, now }: { person: OverviewPerson; now: number }) {
  const { elder, device, lastHr, lastSpo2 } = person;
  const lowBattery = device?.batteryPct !== null && device?.batteryPct !== undefined && device.batteryPct <= 20 && !device.charging;
  const batteryLabel = !device ? 'Sem pulseira' : device.charging ? 'Carregando' : lowBattery ? 'Carregar hoje' : 'Bateria';
  const sub = [`${elder.age} anos`, elder.livingSituation].filter(Boolean).join(', ');
  return (
    <div role="row" className={cx(styles.row, styles.body)}>
      <span role="cell" className={styles.person}>
        <Avatar initials={elder.initials} size={40} />
        <span className={styles.personText}>
          <Link to={`/pessoas/${elder.id}`} className={styles.name}>
            {elder.name}
          </Link>
          <span className={styles.sub}>{sub}</span>
        </span>
      </span>
      <span role="cell" className={styles.hr}>
        {lastHr ? (
          <span className={styles.value}>
            {lastHr.bpm}
            <span className={styles.unit}> bpm</span>
          </span>
        ) : (
          <span className={cx(styles.value, styles.missing)}>—</span>
        )}
        {person.hr6h.length > 1 && (
          <Sparkline
            data={person.hr6h}
            fluid
            className={styles.spark}
            ariaLabel={`Batimentos de ${elder.shortName} nas últimas 6 horas`}
          />
        )}
      </span>
      <span role="cell" className={styles.spo2}>
        {lastSpo2 ? (
          <span className={styles.value}>
            {lastSpo2.pct}
            <span className={styles.unit}>%</span>
          </span>
        ) : (
          <span className={cx(styles.value, styles.missing)}>—</span>
        )}
      </span>
      <span role="cell" className={styles.battery}>
        <span className={styles.batteryLine}>
          <span className={cx(styles.batteryLabel, lowBattery && styles.batteryLow)}>{batteryLabel}</span>
          {device?.batteryPct !== null && device?.batteryPct !== undefined && (
            <span className={styles.batteryPct}>{device.batteryPct}%</span>
          )}
        </span>
        {device?.batteryPct !== null && device?.batteryPct !== undefined && (
          <span className={styles.batteryBar}>
            <ProgressBar
              value={device.batteryPct}
              tone={lowBattery ? 'purple' : 'green'}
              label={`Bateria da pulseira de ${elder.shortName}`}
            />
          </span>
        )}
      </span>
      <span role="cell" className={cx(styles.signal, device && !device.online && styles.signalOff)}>
        {device?.lastSeenAt ? formatAgo(now - Date.parse(device.lastSeenAt)) : '—'}
      </span>
    </div>
  );
}
