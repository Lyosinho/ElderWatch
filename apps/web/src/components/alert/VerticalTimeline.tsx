/**
 * "Linha do tempo" do detalhe do alerta (slide 6): horário à esquerda, ponto, título e
 * descrição. Entre a detecção e o envio, a janela de cancelamento aparece hachurada; entre os
 * demais pontos, uma linha cinza. "Agora" fica no fim com ponto vazado enquanto o alerta está aberto.
 */
import { formatTime } from '@elderwatch/shared';
import type { TimelineEntry } from './alertText';
import styles from './VerticalTimeline.module.css';

export function VerticalTimeline({ entries, tz }: { entries: TimelineEntry[]; tz?: string }) {
  return (
    <ol className={styles.list}>
      {entries.map((e, i) => {
        const last = i === entries.length - 1;
        return (
          <li key={e.id} className={styles.entry}>
            <span className={styles.time}>
              <time dateTime={new Date(e.at).toISOString()}>{formatTime(e.at, { tz, seconds: true })}</time>
            </span>
            <span className={styles.rail} aria-hidden="true">
              <span className={`${styles.dot} ${styles[`dot_${e.dot}`]}`} />
              {!last && <span className={e.window ? styles.window : styles.connector} />}
            </span>
            <span className={styles.text}>
              <span className={styles.title}>{e.title}</span>
              {e.desc && <span className={styles.desc}>{e.desc}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
