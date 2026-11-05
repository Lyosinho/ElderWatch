/**
 * Card "Agora" da pulseira, no formato do card "Pulseira" da página da pessoa (slide 7):
 * selo no pulso/fora do pulso, bateria com estimativa e linhas rótulo–valor.
 */
import {
  batteryEstimateText,
  formatDayMonth,
  formatDayMonthTime,
  rssiLabel,
  type DeviceDetail,
} from '@elderwatch/shared';
import { Badge, type BadgeTone } from '../../components/Badge/Badge';
import { Card } from '../../components/Card/Card';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import { KeyValueList, type KeyValueItem } from '../../components/admin/KeyValueList';
import { cx } from '../../lib/cx';
import { batteryLabel, isLowBattery, lastSignal } from '../Devices/deviceText';
import { estimateBatteryEmptyAt } from './batteryEstimate';
import styles from './DeviceDetail.module.css';

const RESET_TEXT: Record<string, string> = {
  poweron: 'ligada normalmente',
  software: 'reinício pelo sistema',
  panic: 'reinício após erro',
  watchdog: 'reinício de segurança',
  brownout: 'queda de energia',
  deepsleep: 'acordou do modo de economia',
  other: 'outro motivo',
};

export function wristBadge(d: DeviceDetail): { label: string; tone: BadgeTone } {
  if (d.status === 'inactive') return { label: 'Inativa', tone: 'neutral' };
  if (!d.lastSeenAt) return { label: 'Sem comunicação', tone: 'neutral' };
  if (!d.online) return { label: 'Sem sinal', tone: 'purple' };
  if (d.charging) return { label: 'Carregando', tone: 'green' };
  if (d.onWrist === false) return { label: 'Fora do pulso', tone: 'purple' };
  if (d.onWrist === true) return { label: 'No pulso', tone: 'green' };
  return { label: 'Sem leitura', tone: 'neutral' };
}

export function NowCard({ device: d, now, className }: { device: DeviceDetail; now: number; className?: string }) {
  const badge = wristBadge(d);
  const low = isLowBattery(d);
  const emptyAt = d.charging ? null : estimateBatteryEmptyAt(d.batteryHistory, now);
  const hint = d.charging
    ? 'Carregando agora.'
    : low
      ? 'Coloque no carregador hoje.'
      : (batteryEstimateText(emptyAt, now) ?? 'A estimativa aparece depois de algumas horas de uso.');
  const signal = lastSignal(d, now);
  const boot = d.boots[0];
  const items: KeyValueItem[] = [
    { label: 'Wi-Fi', value: d.wifiSsid ? `${d.wifiSsid}, ${rssiLabel(d.rssi)}` : 'Sem informação' },
    { label: 'Último sinal', value: signal.text, attention: signal.attention },
    {
      label: 'Ligada desde',
      value: boot ? `${formatDayMonthTime(boot.at)} (${RESET_TEXT[boot.reason] ?? boot.reason})` : 'Sem registro',
    },
    {
      label: 'Versão',
      value: d.fwVersion ? (d.fwUpdatedAt ? `${d.fwVersion}, atualizada em ${formatDayMonth(d.fwUpdatedAt)}` : d.fwVersion) : '—',
    },
  ];
  return (
    <Card className={cx(styles.smallCard, className)} aria-labelledby="ew-device-now">
      <header className={styles.smallHeader}>
        <h2 id="ew-device-now" className={styles.cardTitle}>
          Agora
        </h2>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </header>
      {d.batteryPct === null ? (
        <p className={cx(styles.batteryHint, styles.batteryBlock)}>Ainda sem leitura de bateria.</p>
      ) : (
        <div className={styles.batteryBlock}>
          <p className={styles.batteryLine}>
            <span className={cx(styles.batteryLabel, low && styles.batteryLow)}>{batteryLabel(d)}</span>
            <span className={styles.batteryPct}>{d.batteryPct}%</span>
          </p>
          <ProgressBar value={d.batteryPct} tone={low ? 'purple' : 'green'} label={`Bateria da pulseira ${d.serial}`} className={styles.batteryBar} />
          <p className={styles.batteryHint}>{hint}</p>
        </div>
      )}
      <KeyValueList items={items} labelWidth={104} className={styles.kv} />
    </Card>
  );
}
