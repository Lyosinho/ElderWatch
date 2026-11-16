/** Gráficos da apresentação: a aceleração numa queda (curva ilustrativa) e o sinal real do sensor óptico. */
import { cx } from '../../lib/cx';
import s from './PresentationPage.module.css';

const W = 600;

type Fase = 'andando' | 'quedaLivre' | 'impacto' | 'imobilidade';

/** |a| em g a 50 amostras/s: andando, queda livre, impacto e imobilidade (determinística, sem sorteio). */
export function curvaDeQueda(): { t: number; a: number; fase: Fase }[] {
  const out: { t: number; a: number; fase: Fase }[] = [];
  for (let i = 0; i <= 275; i++) {
    const t = i / 50;
    if (t < 0.8)
      out.push({
        t,
        a: 1 + 0.12 * Math.sin(2 * Math.PI * 1.8 * t) + 0.03 * Math.sin(37 * t),
        fase: 'andando',
      });
    else if (t < 1.12) out.push({ t, a: 0.25 + 0.02 * Math.sin(50 * t), fase: 'quedaLivre' });
    else if (t < 1.5) {
      const k = (t - 1.12) / 0.38;
      out.push({ t, a: Math.max(0, 1.1 + 2.9 * Math.exp(-k * 7) * Math.cos(k * 18)), fase: 'impacto' });
    } else out.push({ t, a: 1 + 0.015 * Math.sin(23 * t), fase: 'imobilidade' });
  }
  return out;
}

const FASES: { fase: Fase; rotulo: string; classe: string | undefined }[] = [
  { fase: 'andando', rotulo: 'andando', classe: s.faseAndando },
  { fase: 'quedaLivre', rotulo: 'queda livre', classe: s.faseQueda },
  { fase: 'impacto', rotulo: 'impacto', classe: s.faseImpacto },
  { fase: 'imobilidade', rotulo: 'imobilidade', classe: s.faseParado },
];

export function GraficoQueda() {
  const H = 200;
  const x0 = 44;
  const top = 10;
  const bottom = H - 14;
  const pts = curvaDeQueda();
  const tMax = pts[pts.length - 1]!.t;
  const x = (t: number) => x0 + (t / tMax) * (W - x0 - 6);
  const y = (g: number) => bottom - (Math.min(g, 4) / 4) * (bottom - top);
  const trecho = (fase: Fase) => {
    const idx = pts.findIndex((p) => p.fase === fase);
    let fim = idx;
    while (fim + 1 < pts.length && pts[fim + 1]!.fase === fase) fim++;
    return pts
      .slice(Math.max(0, idx - 1), fim + 1)
      .map((p) => `${x(p.t).toFixed(1)},${y(p.a).toFixed(1)}`)
      .join(' ');
  };
  return (
    <figure className={s.grafico}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Aceleração total durante uma queda: queda livre abaixo de 0,5 g, pico de impacto perto de 4 g e depois a pulseira parada em 1 g"
      >
        {[0, 1, 2, 3, 4].map((g) => (
          <g key={g}>
            <line x1={x0} x2={W - 6} y1={y(g)} y2={y(g)} className={s.grade} />
            <text x={x0 - 8} y={y(g) + 4} className={s.eixo} textAnchor="end">
              {g} g
            </text>
          </g>
        ))}
        {[0.5, 2.5].map((g) => (
          <line key={g} x1={x0} x2={W - 6} y1={y(g)} y2={y(g)} className={s.limite} />
        ))}
        {FASES.map(({ fase, classe }) => (
          <polyline key={fase} points={trecho(fase)} className={cx(s.curva, classe)} />
        ))}
      </svg>
      <figcaption className={s.legenda}>
        {FASES.map(({ fase, rotulo, classe }) => (
          <span key={fase}>
            <i className={cx(s.ponto, classe)} aria-hidden="true" />
            {rotulo}
          </span>
        ))}
        <span className={s.legendaNota}>tracejado: limites de 0,5 g e 2,5 g · curva ilustrativa</span>
      </figcaption>
    </figure>
  );
}

export function GraficoSinal({ y, alerta, rotulo }: { y: number[]; alerta?: boolean; rotulo: string }) {
  const H = 120;
  const pts = y
    .map(
      (v, i) => `${((i / (y.length - 1)) * W).toFixed(1)},${(6 + (1 - (v + 1) / 2) * (H - 12)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.sinal} role="img" aria-label={rotulo}>
      <polyline points={pts} className={cx(s.curva, alerta ? s.faseImpacto : s.faseQueda)} />
    </svg>
  );
}
