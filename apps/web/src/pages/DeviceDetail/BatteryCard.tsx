/**
 * Bateria nas últimas 24 horas (RNF05): linha de 0 a 100% com a faixa roxa de "hora de
 * carregar" (≤ 20%). Serve também de evidência do teste de autonomia (TESTES.md, critério f).
 */
import { formatTime, zonedParts, type DeviceDetail } from '@elderwatch/shared';
import { Card } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { LineChart } from '../../components/LineChart/LineChart';
import { cx } from '../../lib/cx';
import styles from './DeviceDetail.module.css';

const HEIGHT = 212;
const PLOT = { left: 34, right: 44, top: 14, bottom: 30 };
const H = 3_600_000;

/** Marcas a cada 6 h em horas cheias (00:00, 06:00, 12:00, 18:00 no fuso do painel). */
function sixHourTicks(from: number, to: number): number[] {
  const ticks: number[] = [];
  // fusos do Brasil são de hora cheia: começar na hora UTC cheia já cai em hora cheia local
  for (let t = Math.ceil(from / H) * H; t <= to; t += H) {
    if (t > from + 0.5 * H && t < to - 0.5 * H && zonedParts(t).hour % 6 === 0) ticks.push(t);
  }
  return ticks;
}

export function BatteryCard({ device, now, className }: { device: DeviceDetail; now: number; className?: string }) {
  const data = device.batteryHistory.filter(([t]) => t >= now - 24 * H && t <= now + 60_000);
  const from = now - 24 * H;
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  const last = data[data.length - 1];
  return (
    <Card className={cx(styles.smallCard, className)} aria-labelledby="ew-device-battery">
      <header className={styles.smallHeader}>
        <h2 id="ew-device-battery" className={styles.cardTitle}>
          Bateria nas últimas 24 horas
        </h2>
      </header>
      {data.length < 2 ? (
        <EmptyState title="Ainda sem histórico">A curva aparece depois das primeiras horas de uso.</EmptyState>
      ) : (
        <div className={styles.batteryChart}>
          {/* faixa roxa até 20% (desenhada atrás do gráfico) */}
          <div
            className={styles.lowBand}
            style={{ left: PLOT.left, right: PLOT.right, top: PLOT.top + plotHeight * 0.8, height: plotHeight * 0.2 }}
            aria-hidden="true"
          >
            <span>Carregar</span>
          </div>
          <LineChart
            data={data}
            xDomain={[from, now]}
            yDomain={[0, 100]}
            height={HEIGHT}
            plot={PLOT}
            yTicks={[0, 50, 100]}
            yTickFormat={(v) => `${v}%`}
            yLabelX={PLOT.left - 8}
            xTicks={sixHourTicks(from, now)}
            xTickFormat={(t) => formatTime(t)}
            endLabel={last ? `${Math.round(last[1])}%` : undefined}
            ariaLabel={`Bateria da pulseira ${device.serial} nas últimas 24 horas${last ? `, agora em ${Math.round(last[1])}%` : ''}`}
          />
        </div>
      )}
    </Card>
  );
}
