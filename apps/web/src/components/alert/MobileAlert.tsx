/**
 * Tela de socorro no celular (slide 9): laranja em tela cheia, aberta pelo toque na
 * notificação. Cobre a barra superior do painel; "Abrir o painel completo" leva ao detalhe.
 */
import { useEffect } from 'react';
import { House, KeyRound } from 'lucide-react';
import { Link } from 'react-router';
import { alertTitle, formatClock, formatDuration, type AlertDetail } from '@elderwatch/shared';
import { AlertActions } from './AlertActions';
import { CountdownRing } from './CountdownRing';
import { mobileText, ringProgress, sinceSentMs, type AlertTextContext } from './alertText';
import { whereLines } from './WhereCard';
import styles from './MobileAlert.module.css';

interface MobileAlertProps {
  alert: AlertDetail;
  ctx: AlertTextContext & { meId: string };
}

export function MobileAlert({ alert, ctx }: MobileAlertProps) {
  const elapsed = sinceSentMs(alert, ctx.now);
  const where = whereLines(alert);
  const home = where.atHome ? `Em casa${alert.elder.addressLine ? `, ${alert.elder.addressLine}` : ''}` : where.place;
  const key = alert.elder.accessNotesShort || alert.elder.accessNotes;

  // impede a rolagem da página por trás da tela cheia
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className={styles.screen} role="alertdialog" aria-modal="true" aria-labelledby={`m-title-${alert.id}`} aria-describedby={`m-text-${alert.id}`}>
      <div className={styles.top}>
        <CountdownRing
          variant="mobile"
          progress={ringProgress(alert, ctx.now)}
          label="há"
          value={formatClock(elapsed)}
          size={126}
          radius={58.5}
          stroke={9}
          ariaLabel={`Alerta enviado há ${formatDuration(elapsed)}`}
        />
        <h1 id={`m-title-${alert.id}`} className={styles.title}>
          {alertTitle(alert.elder.name, alert.trigger)}
        </h1>
        <p id={`m-text-${alert.id}`} className={styles.text}>
          {mobileText(alert, ctx)}
        </p>
        <ul className={styles.info}>
          <li className={styles.infoRow}>
            <House size={19.5} strokeWidth={1.7} aria-hidden="true" />
            <span>{home}</span>
          </li>
          {key && (
            <li className={styles.infoRow}>
              <KeyRound size={19.5} strokeWidth={1.7} aria-hidden="true" />
              <span>{key}</span>
            </li>
          )}
        </ul>
      </div>
      <div className={styles.bottom}>
        <AlertActions alert={alert} meId={ctx.meId} showOnTheWay size="xl" layout="stack" afterOnTheWay={null} />
        <Link to={`/alertas/${alert.id}?completo=1`} className={styles.full}>
          Abrir o painel completo
        </Link>
      </div>
    </div>
  );
}
