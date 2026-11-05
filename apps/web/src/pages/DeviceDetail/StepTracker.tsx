/**
 * Trilha horizontal de etapas da atualização, no estilo da linha do tempo do alerta (slide 5):
 * pontos escuros ligados por traço, etapa atual em anel vazado, futuras em anel tracejado e
 * falha em roxo.
 */
import { Check } from 'lucide-react';
import { cx } from '../../lib/cx';
import type { OtaStepView } from './otaSteps';
import styles from './DeviceDetail.module.css';

export function StepTracker({ steps, label }: { steps: OtaStepView[]; label: string }) {
  return (
    <ol className={styles.steps} aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.key} className={cx(styles.step, styles[`step_${s.state}`])} aria-current={s.state === 'current' ? 'step' : undefined}>
          {i > 0 && <span className={cx(styles.stepLine, (s.state === 'done' || s.state === 'failed' || s.state === 'current') && styles.stepLineOn)} aria-hidden="true" />}
          <span className={styles.stepDot} aria-hidden="true">
            {s.state === 'done' && <Check size={11} strokeWidth={3} />}
            {s.state === 'failed' && <span className={styles.stepBang}>!</span>}
          </span>
          <span className={styles.stepLabel}>
            {s.label}
            <span className="sr-only">
              {s.state === 'done' ? ' (concluída)' : s.state === 'current' ? ' (agora)' : s.state === 'failed' ? ' (falhou)' : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
