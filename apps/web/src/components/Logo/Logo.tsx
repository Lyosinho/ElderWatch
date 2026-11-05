/**
 * Marca do ElderWatch: a caixa quadrada da pulseira vista de cima, com o botão de SOS no
 * canto inferior direito (recriada a partir da tela de referência, 28×28 px).
 */
interface LogoMarkProps {
  size?: number;
  color?: string;
  /** Cor do botão (por padrão, a mesma do contorno). */
  dotColor?: string;
  title?: string;
}

export function LogoMark({ size = 28, color = 'currentColor', dotColor, title }: LogoMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect x="1.15" y="1.15" width="25.7" height="25.7" rx="7.35" stroke={color} strokeWidth="2.3" />
      <circle cx="17.75" cy="18.15" r="5.15" stroke={dotColor ?? color} strokeWidth="2.3" />
    </svg>
  );
}

interface LogoProps {
  className?: string;
}

/** Marca + nome, como no topo da barra lateral. */
export function Logo({ className }: LogoProps) {
  return (
    <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
      <LogoMark />
      <span>ElderWatch</span>
    </span>
  );
}
