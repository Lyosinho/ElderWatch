/**
 * "Onde ela está" (slides 5 e 6): casa inferida pela rede Wi-Fi (a pulseira não tem GPS,
 * DECISOES D16), como entrar e, na visão geral, "Quem foi avisado".
 */
import { Check, Clock, House, KeyRound, Minus, TriangleAlert, Wifi } from 'lucide-react';
import { g, type AlertDetail } from '@elderwatch/shared';
import { Card, CardHeader } from '../Card/Card';
import { keepNumbersTogether, notifiedRows, type AlertTextContext, type NotifiedRow } from './alertText';
import cardStyles from './alertCard.module.css';
import styles from './WhereCard.module.css';

interface WhereCardProps {
  alert: AlertDetail;
  ctx: AlertTextContext;
  showNotified: boolean;
  className?: string;
}

/** Localização em texto a partir do endereço e da rede Wi-Fi da última comunicação. */
export function whereLines(a: AlertDetail): { atHome: boolean; place: string; via: string } {
  const e = a.elder;
  const ssid = a.device?.wifiSsid ?? null;
  const atHome = !ssid || !e.homeWifiSsid || ssid === e.homeWifiSsid;
  const address = [e.addressLine, e.district].filter(Boolean).join(', ');
  if (atHome) {
    return {
      atHome,
      place: address,
      via: 'Veio pelo Wi-Fi da casa. A pulseira não tem GPS.',
    };
  }
  return {
    atHome,
    place: address ? `Endereço cadastrado: ${address}` : 'Endereço não cadastrado',
    via: `Veio pela rede “${ssid}”, fora de casa. A pulseira não tem GPS.`,
  };
}

const ICONS = {
  check: Check,
  clock: Clock,
  dash: Minus,
  alert: TriangleAlert,
} satisfies Record<NotifiedRow['icon'], unknown>;

export function NotifiedList({ rows }: { rows: NotifiedRow[] }) {
  return (
    <ul className={styles.notified}>
      {rows.map((r) => {
        const Icon = ICONS[r.icon];
        return (
          <li key={r.key} className={`${styles.notifiedRow} ${r.state === 'failed' || r.state === 'skipped' ? styles.problem : ''}`}>
            <span className={`${styles.notifiedIcon} ${styles[`icon_${r.icon}`]}`} aria-hidden="true">
              <Icon size={16} strokeWidth={1.75} />
            </span>
            <span className={styles.notifiedLabel}>{r.label}</span>
            <span className={styles.notifiedStatus}>{r.status}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function WhereCard({ alert, ctx, showNotified, className }: WhereCardProps) {
  const where = whereLines(alert);
  const pronoun = alert.elder.pronoun;
  const rows = showNotified ? notifiedRows(alert, ctx) : [];
  return (
    <Card className={`${styles.card} ${cardStyles.card} ${className ?? ''}`} aria-labelledby={`where-${alert.id}`}>
      <CardHeader title={`Onde ${pronoun} está`} titleId={`where-${alert.id}`} />
      <ul className={styles.list}>
        <li className={styles.item}>
          <span className={styles.icon} aria-hidden="true">
            {where.atHome ? <House size={18} strokeWidth={1.6} /> : <Wifi size={18} strokeWidth={1.6} />}
          </span>
          <span className={styles.itemText}>
            <span className={styles.main}>
              {where.atHome ? (
                <>
                  <strong className={styles.strong}>Em casa</strong>
                  {where.place ? `, ${keepNumbersTogether(where.place)}` : ''}
                </>
              ) : (
                keepNumbersTogether(where.place)
              )}
            </span>
            <span className={styles.sub}>{where.via}</span>
          </span>
        </li>
        <li className={styles.item}>
          <span className={styles.icon} aria-hidden="true">
            <KeyRound size={18} strokeWidth={1.6} />
          </span>
          <span className={styles.itemText}>
            <span className={styles.main}>{alert.elder.accessNotes ? keepNumbersTogether(alert.elder.accessNotes) : `Nenhuma orientação de acesso cadastrada para ${g(pronoun, 'ela', 'ele')}.`}</span>
          </span>
        </li>
      </ul>
      {showNotified && rows.length > 0 && (
        <>
          <hr className={styles.divider} />
          <h3 className={styles.subhead}>Quem foi avisado</h3>
          <NotifiedList rows={rows} />
        </>
      )}
    </Card>
  );
}
