/**
 * Faixa laranja do alerta.
 * - `takeover` (slide 5): anel com o tempo desde o envio, título, texto e as três ações.
 * - `compact` (slide 6): título e texto à esquerda, ações à direita.
 * - `AlertSettledHero`: card neutro para alerta encerrado ou cancelado na pulseira.
 * - `AlertStrip`: faixa compacta para os demais alertas abertos (mais de um ao mesmo tempo).
 */
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { alertTitle, formatClock, formatDuration, outcomeLabel, type AlertDetail, type AlertSummary } from '@elderwatch/shared';
import { Badge } from '../Badge/Badge';
import { AlertActions } from './AlertActions';
import { CountdownRing } from './CountdownRing';
import { compactHeroText, heroText, ringProgress, settledText, settledTitle, sinceSentMs, type AlertTextContext } from './alertText';
import styles from './AlertHero.module.css';

interface HeroProps {
  alert: AlertDetail;
  ctx: AlertTextContext & { meId: string };
}

function TestBadge({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <Badge tone="purple" className={styles.testBadge}>
      Teste
    </Badge>
  );
}

export function AlertTakeoverHero({ alert, ctx }: HeroProps) {
  const elapsed = sinceSentMs(alert, ctx.now);
  const clock = formatClock(elapsed);
  return (
    <section className={`${styles.hero} ${styles.takeover}`} aria-labelledby={`alert-title-${alert.id}`} aria-live="polite">
      <CountdownRing
        progress={ringProgress(alert, ctx.now)}
        label="há"
        value={clock}
        size={138}
        radius={64}
        stroke={10}
        ariaLabel={`Alerta enviado há ${formatDuration(elapsed)}`}
      />
      <div className={styles.body}>
        <h1 id={`alert-title-${alert.id}`} className={styles.title}>
          {alertTitle(alert.elder.name, alert.trigger)}
          <TestBadge on={alert.testMode} />
        </h1>
        <p className={styles.text}>{heroText(alert, ctx)}</p>
        <AlertActions alert={alert} meId={ctx.meId} showOnTheWay className={styles.actions} />
      </div>
    </section>
  );
}

export function AlertCompactHero({ alert, ctx }: HeroProps) {
  return (
    <section className={`${styles.hero} ${styles.compact}`} aria-labelledby={`alert-title-${alert.id}`}>
      <div className={styles.compactBody}>
        <h1 id={`alert-title-${alert.id}`} className={styles.compactTitle}>
          {alertTitle(alert.elder.name, alert.trigger)}
          <TestBadge on={alert.testMode} />
        </h1>
        <p className={styles.compactText}>{compactHeroText(alert, ctx)}</p>
      </div>
      <AlertActions alert={alert} meId={ctx.meId} showOnTheWay={!alert.ack} afterOnTheWay={null} className={styles.compactActions} />
    </section>
  );
}

export function AlertSettledHero({ alert, ctx }: { alert: AlertSummary; ctx: AlertTextContext }) {
  return (
    <section className={styles.settled} aria-labelledby={`alert-title-${alert.id}`}>
      <div className={styles.settledHead}>
        <h1 id={`alert-title-${alert.id}`} className={styles.settledTitle}>
          {settledTitle(alert, ctx)}
        </h1>
        {alert.status === 'cancelled' ? (
          <Badge tone="neutral">Cancelado na pulseira</Badge>
        ) : alert.closed ? (
          <Badge tone={alert.closed.outcome === 'false_alarm' ? 'neutral' : 'green'} ring>
            {outcomeLabel(alert.closed.outcome)}
          </Badge>
        ) : null}
        <TestBadge on={alert.testMode} />
      </div>
      <p className={styles.settledText}>{settledText(alert, ctx)}</p>
      {alert.closed?.note && <p className={styles.note}>“{alert.closed.note}”</p>}
    </section>
  );
}

/** Faixa compacta para alertas abertos além do principal. */
export function AlertStrip({ alert, now }: { alert: AlertSummary; now: number }) {
  const what = alertTitle(alert.elder.name, alert.trigger);
  return (
    <Link to={`/alertas/${alert.id}`} className={styles.strip}>
      <span className={styles.stripDot} aria-hidden="true" />
      <span className={styles.stripTitle}>{what}</span>
      <span className={styles.stripMeta}>há {formatClock(sinceSentMs(alert, now))}</span>
      <span className={styles.stripOpen}>
        Abrir <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
      </span>
    </Link>
  );
}
