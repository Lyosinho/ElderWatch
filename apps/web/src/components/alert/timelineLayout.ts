/**
 * Posições da linha do tempo horizontal "O que aconteceu até agora" (slide 5).
 *
 * O eixo é proporcional ao tempo: do primeiro evento (a queda) ao último instante mostrado
 * (o próximo aviso automático ou "agora"), mapeado em [left, right]. Cada evento tem um
 * rótulo centralizado sob o ponto (horário + descrição em até duas linhas). Quando eventos
 * ficam próximos demais, os rótulos são empurrados para os lados; se ainda assim não couberem,
 * os de menor prioridade mostram só o horário.
 */

export interface LayoutEvent {
  id: string;
  at: number;
  /** Menor = mais importante manter a descrição. */
  priority: number;
}

export interface LayoutOptions {
  /** Início e fim do eixo (epoch ms). */
  start: number;
  end: number;
  /** Faixa em px onde ficam os pontos. */
  left: number;
  right: number;
  /** Limites em px que os rótulos não podem ultrapassar. */
  boundLeft: number;
  boundRight: number;
  /** Largura do rótulo completo e do rótulo só com horário. */
  labelWidth: number;
  compactWidth: number;
  /** Espaço mínimo entre rótulos vizinhos. */
  gap: number;
}

export interface PlacedEvent {
  id: string;
  /** Posição do ponto no eixo. */
  x: number;
  /** Centro do rótulo. */
  labelX: number;
  /** Só o horário (sem descrição). */
  compact: boolean;
}

export function timeToX(t: number, o: Pick<LayoutOptions, 'start' | 'end' | 'left' | 'right'>): number {
  if (o.end <= o.start) return o.left;
  return o.left + ((t - o.start) / (o.end - o.start)) * (o.right - o.left);
}

/**
 * Coloca os rótulos em ordem, sem sobreposição, minimizando o deslocamento: rótulos que se
 * sobrepõem formam um grupo contíguo centrado na média das posições ideais (e preso aos limites).
 */
function place(xs: number[], widths: number[], o: LayoutOptions): { centers: number[]; cluster: number[] } {
  interface Cluster {
    first: number;
    last: number;
    left: number;
  }
  const span = (c: Cluster) => {
    let w = 0;
    for (let i = c.first; i <= c.last; i++) w += widths[i]! + (i > c.first ? o.gap : 0);
    return w;
  };
  const bestLeft = (c: Cluster) => {
    let acc = 0;
    let sum = 0;
    for (let i = c.first; i <= c.last; i++) {
      const rel = acc + widths[i]! / 2;
      sum += xs[i]! - rel;
      acc += widths[i]! + o.gap;
    }
    const ideal = sum / (c.last - c.first + 1);
    return Math.min(Math.max(ideal, o.boundLeft), o.boundRight - span(c));
  };
  const clusters: Cluster[] = [];
  for (let i = 0; i < xs.length; i++) {
    let cur: Cluster = { first: i, last: i, left: 0 };
    cur.left = bestLeft(cur);
    while (clusters.length) {
      const prev = clusters[clusters.length - 1]!;
      if (prev.left + span(prev) + o.gap <= cur.left + 0.001) break;
      clusters.pop();
      cur = { first: prev.first, last: cur.last, left: 0 };
      cur.left = bestLeft(cur);
    }
    clusters.push(cur);
  }
  const centers: number[] = [];
  const cluster: number[] = [];
  clusters.forEach((c, k) => {
    let acc = c.left;
    for (let i = c.first; i <= c.last; i++) {
      centers[i] = acc + widths[i]! / 2;
      cluster[i] = k;
      acc += widths[i]! + o.gap;
    }
  });
  return { centers, cluster };
}

/** Distribui pontos e rótulos sem sobreposição (ver comentário do módulo). */
export function layoutTimeline(events: LayoutEvent[], o: LayoutOptions): PlacedEvent[] {
  const xs = events.map((e) => timeToX(e.at, o));
  const compact = new Set<number>();
  for (let attempt = 0; attempt <= events.length; attempt++) {
    const widths = events.map((_, i) => (compact.has(i) ? o.compactWidth : o.labelWidth));
    const { centers, cluster } = place(xs, widths, o);
    // um rótulo pode se afastar do ponto, mas precisa continuar "embaixo" dele
    const tooFar = centers.map((c, i) => Math.abs(c - xs[i]!) > widths[i]! / 2 - 6);
    if (!tooFar.some(Boolean)) {
      return events.map((e, i) => ({ id: e.id, x: xs[i]!, labelX: centers[i]!, compact: compact.has(i) }));
    }
    // compacta o menos importante dos grupos com problema (empate: o mais recente)
    const crowded = new Set(cluster.filter((_, i) => tooFar[i]));
    const candidates = events
      .map((e, i) => ({ e, i }))
      .filter(({ i }) => !compact.has(i) && crowded.has(cluster[i]!));
    if (!candidates.length) {
      // Aglomerado que não cabe nem só com horários: aceita o deslocamento (caso raro).
      return events.map((e, i) => ({ id: e.id, x: xs[i]!, labelX: centers[i]!, compact: compact.has(i) }));
    }
    candidates.sort((a, b) => b.e.priority - a.e.priority || b.i - a.i);
    compact.add(candidates[0]!.i);
  }
  const widths = events.map(() => o.compactWidth);
  const { centers } = place(xs, widths, o);
  return events.map((e, i) => ({ id: e.id, x: xs[i]!, labelX: centers[i]!, compact: true }));
}

/**
 * Posição dos rótulos de cima: a janela de cancelamento ("15 s para ela cancelar", alinhado à
 * esquerda no ponto da queda) e "Agora, 14:33:02" (centralizado no traço de agora). Se colidirem,
 * o de "agora" vai para a direita do outro; nunca passa dos limites.
 */
export function layoutTopLabels(
  windowX: number,
  windowLabelWidth: number,
  nowX: number,
  nowLabelWidth: number,
  boundRight: number,
  gap = 12,
): { nowLabelX: number } {
  let center = nowX;
  const windowRight = windowX + windowLabelWidth;
  if (center - nowLabelWidth / 2 < windowRight + gap) center = windowRight + gap + nowLabelWidth / 2;
  center = Math.min(center, boundRight - nowLabelWidth / 2);
  return { nowLabelX: center };
}
