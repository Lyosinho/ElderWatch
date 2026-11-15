/**
 * Anel do herói de alerta: "0:42" no centro (com "há" logo acima) e um arco que avança até o próximo aviso
 * automático (ver `ringProgress`). Trilho branco translúcido, arco branco com pontas
 * arredondadas começando no topo, sentido horário.
 */
import styles from './CountdownRing.module.css';

/** Com horas o tempo não cabe no tamanho de "0:42": "2:54:12" diminui e "12:54:12" diminui mais. */
enum ValueLength {
  Hours = 'horas',
  ManyHours = 'muitas-horas',
}

function valueLength(value: string): ValueLength | undefined {
  if (value.length > 7) return ValueLength.ManyHours;
  if (value.length > 5) return ValueLength.Hours;
  return undefined;
}

interface CountdownRingProps {
  /** 0–1. */
  progress: number;
  /** Texto pequeno de cima ("há"). */
  label: string;
  /** Tempo grande ("0:42"). */
  value: string;
  /** Tamanho da caixa (px), raio do traço e espessura. */
  size: number;
  radius: number;
  stroke: number;
  variant?: 'desktop' | 'mobile';
  /** Texto para leitores de tela ("Alerta enviado há 42 segundos"). */
  ariaLabel: string;
}

export function CountdownRing({ progress, label, value, size, radius, stroke, variant = 'desktop', ariaLabel }: CountdownRingProps) {
  const c = size / 2;
  const circumference = 2 * Math.PI * radius;
  const p = Math.min(1, Math.max(0, progress));
  return (
    <div
      className={`${styles.ring} ${styles[variant]}`}
      data-length={valueLength(value)}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={ariaLabel}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className={styles.svg}>
        <circle cx={c} cy={c} r={radius} fill="none" stroke="rgba(255, 255, 255, 0.28)" strokeWidth={stroke} />
        {p > 0.001 && (
          <circle
            cx={c}
            cy={c}
            r={radius}
            fill="none"
            stroke="#ffffff"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(p * circumference).toFixed(3)} ${circumference.toFixed(3)}`}
            transform={`rotate(-90 ${c} ${c})`}
          />
        )}
      </svg>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{value}</span>
    </div>
  );
}
