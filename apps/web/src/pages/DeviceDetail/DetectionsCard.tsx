/**
 * Detecções em 30 dias: alertas por tipo, cancelamentos na pulseira, alarmes falsos e o tempo
 * até o servidor (RNF01: meta de até 10 s depois da janela de cancelamento).
 */
import { formatDecimal, type DeviceDetail } from '@elderwatch/shared';
import { Badge } from '../../components/Badge/Badge';
import { Card } from '../../components/Card/Card';
import { cx } from '../../lib/cx';
import styles from './DeviceDetail.module.css';

const GOAL_MS = 10_000;

const seconds = (ms: number) => (ms < 10_000 ? `${formatDecimal(ms / 1000)} s` : `${Math.round(ms / 1000)} s`);

export function DetectionsCard({ device, className }: { device: DeviceDetail; className?: string }) {
  const s = device.stats;
  const tiles = [
    { label: 'Quedas', value: s.falls30d },
    { label: 'Botão SOS', value: s.sos30d },
    { label: 'Cancelados na pulseira', value: s.cancelled30d },
    { label: 'Alarmes falsos', value: s.falseAlarms30d },
  ];
  const withinGoal = s.p95LatencyMs !== null ? s.p95LatencyMs <= GOAL_MS : s.medianLatencyMs !== null ? s.medianLatencyMs <= GOAL_MS : null;
  return (
    <Card className={cx(styles.smallCard, className)} aria-labelledby="ew-device-detections">
      <header className={styles.smallHeader}>
        <h2 id="ew-device-detections" className={styles.cardTitle}>
          Detecções em 30 dias
        </h2>
        <span className={styles.cardMeta}>{s.alerts30d === 1 ? '1 registro' : `${s.alerts30d} registros`}</span>
      </header>
      <dl className={styles.tiles}>
        {tiles.map((t) => (
          <div key={t.label} className={styles.tile}>
            <dt className={styles.tileLabel}>{t.label}</dt>
            <dd className={styles.tileValue}>{t.value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.latency}>
        <p className={styles.latencyTitle}>
          <span>Tempo até o servidor</span>
          {withinGoal !== null && <Badge tone={withinGoal ? 'green' : 'purple'}>{withinGoal ? 'Na meta' : 'Fora da meta'}</Badge>}
        </p>
        {s.medianLatencyMs === null ? (
          <p className={styles.latencyText}>Sem alertas enviados no período.</p>
        ) : (
          <p className={styles.latencyText}>
            <strong className="tnum">{seconds(s.medianLatencyMs)}</strong> na mediana
            {s.p95LatencyMs !== null && (
              <>
                {' '}
                · 95% em até <strong className="tnum">{seconds(s.p95LatencyMs)}</strong>
              </>
            )}
            . Meta: até 10 s depois da janela de 15 s.
          </p>
        )}
      </div>
    </Card>
  );
}
