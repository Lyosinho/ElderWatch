/**
 * Relatório do histórico em PDF ("Baixar relatório em PDF", slide 8) e exportação CSV para a
 * planilha de testes do PI (todos os tempos medidos).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import {
  formatDayMonthTime,
  formatDuration,
  formatMonthYear,
  formatTime,
  outcomeLabel,
  triggerLabel,
  zonedParts,
  type AlertSummary,
  type HistoryQuery,
  type HistoryResponse,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { HistoryData } from './queries.js';

function fontsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../../../assets/fonts'), // src/modules/alerts -> apps/api/assets
    path.resolve(here, '../assets/fonts'), // dist -> apps/api/assets
    path.resolve(process.cwd(), 'assets/fonts'),
  ];
  return candidates.find((p) => fs.existsSync(path.join(p, 'Inter-Regular.ttf'))) ?? candidates[0]!;
}

const COLORS = {
  text: '#1c2326',
  text2: '#5e6a6e',
  text3: '#8a9598',
  border: '#dce1e2',
  bg: '#edf0f0',
  ink: '#3a4346',
  orange: '#e0602e',
};

/** "Como terminou" no mesmo texto da tela. */
export function endingLabel(a: AlertSummary): string {
  if (a.status === 'cancelled') return `Cancelado na pulseira em ${formatDuration(a.cancelAfterMs ?? 0)}`;
  if (a.status === 'closed' && a.closed) return outcomeLabel(a.closed.outcome);
  return a.ack ? `${a.ack.by.name.split(' ')[0]} está a caminho` : 'Em aberto';
}

export function responderLabel(a: AlertSummary): string {
  if (a.status === 'cancelled') return 'Ninguém foi avisado';
  return a.firstSeen?.by.name ?? '—';
}

/** Frase de resumo usada no cabeçalho do histórico. */
export function historySentence(h: HistoryResponse): string {
  const { total, cancelled, responded, medianResponseMs } = h.summary;
  const label = h.period === 'last7' ? 'Os últimos 7 dias' : formatMonthYear(h.period).split(' de ')[0]!;
  const intro = h.period === 'last7' ? `${label} tiveram` : `${label} teve`;
  if (total === 0) return `${intro} nenhum alerta.`;
  let s = `${intro} ${total} ${total === 1 ? 'alerta' : 'alertas'}.`;
  if (cancelled > 0) s += ` Em ${cancelled}, a própria pessoa cancelou na pulseira antes dos 15 s.`;
  const others = total - cancelled;
  if (others > 0 && responded > 0 && medianResponseMs !== null) {
    const med = formatDuration(medianResponseMs);
    if (responded === others) {
      s += others === 1 ? ` O outro foi respondido em ${med}.` : ` Os outros ${others} foram respondidos em ${med}, na mediana.`;
    } else {
      s += ` Dos outros ${others}, ${responded} foram respondidos em ${med}, na mediana.`;
    }
  }
  return s;
}

function filtersLabel(h: HistoryResponse, q: HistoryQuery): string {
  const period = h.period === 'last7' ? 'Últimos 7 dias' : formatMonthYear(h.period);
  const person = q.elderId ? (h.people.find((p) => p.id === q.elderId)?.name ?? 'Pessoa') : 'Todas as pessoas';
  const type = q.trigger ? (q.trigger === 'fall' ? 'Quedas' : 'Botão SOS') : 'Todos os tipos';
  return `${period} · ${person} · ${type}`;
}

export async function buildHistoryPdf(ctx: AppContext, data: HistoryData, q: HistoryQuery): Promise<Buffer> {
  const tz = ctx.config.APP_TIMEZONE;
  const h = data.response;
  const now = ctx.clock.now();
  const dir = fontsDir();
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 64, left: 48, right: 48 },
    bufferPages: true,
    info: {
      Title: `Histórico de alertas — ${h.period === 'last7' ? 'últimos 7 dias' : formatMonthYear(h.period)}`,
      Author: 'ElderWatch',
      Subject: 'Relatório de alertas da pulseira ElderWatch',
    },
  });
  doc.registerFont('Inter', path.join(dir, 'Inter-Regular.ttf'));
  doc.registerFont('Inter-Medium', path.join(dir, 'Inter-Medium.ttf'));
  doc.registerFont('Inter-SemiBold', path.join(dir, 'Inter-SemiBold.ttf'));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // Cabeçalho com a marca (quadrado arredondado com o botão SOS, como no painel)
  doc.lineWidth(2).strokeColor(COLORS.ink).roundedRect(left, 48, 22, 22, 6).stroke();
  doc.circle(left + 15, 63, 3).stroke();
  doc.font('Inter-SemiBold').fontSize(14).fillColor(COLORS.text).text('ElderWatch', left + 32, 51);
  const p = zonedParts(now, tz);
  doc
    .font('Inter')
    .fontSize(9)
    .fillColor(COLORS.text2)
    .text(`Gerado em ${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year} às ${formatTime(now, { tz })}`, left, 55, {
      width,
      align: 'right',
    });

  doc.font('Inter-SemiBold').fontSize(22).fillColor(COLORS.text).text('Histórico de alertas', left, 96);
  doc.font('Inter').fontSize(10.5).fillColor(COLORS.text2).text(filtersLabel(h, q), left, 126);
  doc.font('Inter').fontSize(11.5).fillColor(COLORS.text).text(historySentence(h), left, 150, { width, lineGap: 3 });

  // Tabela
  const cols = [
    { title: 'Quando', w: 64 },
    { title: 'Pessoa', w: 94 },
    { title: 'Tipo', w: 58 },
    { title: 'Como terminou', w: 130 },
    { title: 'Quem respondeu', w: 100 },
    { title: 'Resposta', w: width - 64 - 94 - 58 - 130 - 100 },
  ];
  /** Corta o texto com reticências para caber na coluna (sem quebrar linha). */
  const fit = (text: string, maxW: number): string => {
    if (doc.widthOfString(text) <= maxW) return text;
    let t = text;
    while (t.length > 1 && doc.widthOfString(`${t}…`) > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  let y = doc.y + 18;
  const rowH = 24;
  const bottom = doc.page.height - doc.page.margins.bottom - 20;
  const header = () => {
    doc.rect(left, y, width, rowH).fill(COLORS.bg);
    let x = left;
    doc.font('Inter-Medium').fontSize(8.5).fillColor(COLORS.text2);
    for (const c of cols) {
      doc.text(fit(c.title, c.w - 10), x + 6, y + 8, { lineBreak: false });
      x += c.w;
    }
    y += rowH;
  };
  header();
  if (h.rows.length === 0) {
    doc.font('Inter').fontSize(10).fillColor(COLORS.text2).text('Nenhum alerta no período.', left + 6, y + 10);
    y += rowH;
  }
  for (const a of h.rows) {
    if (y + rowH > bottom) {
      doc.addPage();
      y = doc.page.margins.top;
      header();
    }
    const muted = a.status === 'cancelled';
    const values = [
      formatDayMonthTime(a.triggeredAt, tz),
      a.elder.name,
      triggerLabel(a.trigger) + (a.testMode ? ' (teste)' : ''),
      endingLabel(a),
      responderLabel(a),
      a.responseMs !== null ? formatDuration(a.responseMs) : '—',
    ];
    let x = left;
    doc.font('Inter').fontSize(8.5).fillColor(muted ? COLORS.text3 : COLORS.text);
    values.forEach((v, i) => {
      doc.text(fit(v, cols[i]!.w - 10), x + 6, y + 8, { lineBreak: false });
      x += cols[i]!.w;
    });
    doc.moveTo(left, y + rowH).lineTo(left + width, y + rowH).lineWidth(0.6).strokeColor(COLORS.border).stroke();
    y += rowH;
  }

  // Observações registradas ao encerrar
  const notes = h.rows.filter((a) => a.closed?.note);
  if (notes.length) {
    y += 18;
    if (y + 40 > bottom) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    doc.font('Inter-SemiBold').fontSize(11).fillColor(COLORS.text).text('Observações de quem atendeu', left, y);
    y = doc.y + 6;
    for (const a of notes) {
      const line = `${formatDayMonthTime(a.triggeredAt, tz)} · ${a.elder.name}: ${a.closed!.note}`;
      const hgt = doc.heightOfString(line, { width });
      if (y + hgt > bottom) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      doc.font('Inter').fontSize(9.5).fillColor(COLORS.text).text(line, left, y, { width });
      y = doc.y + 4;
    }
  }

  // Rodapé com aviso (RN09) e numeração
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // o rodapé fica abaixo da margem: sem zerá-la, o pdfkit criaria páginas novas
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 50;
    doc
      .font('Inter')
      .fontSize(7.5)
      .fillColor(COLORS.text3)
      .text(
        'O ElderWatch é um recurso de apoio à comunicação de emergência. Não produz diagnóstico nem substitui avaliação profissional. ' +
          'Horários registrados pela pulseira e pelo servidor; dados pessoais tratados conforme a LGPD.',
        left,
        fy,
        { width: width - 60, lineGap: 1 },
      );
    doc.text(`Página ${i - range.start + 1} de ${range.count}`, left, fy, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function cell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  // texto que começa com = + - @ vira fórmula ao abrir na planilha: o apóstrofo mantém como texto
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function localStamp(d: Date | null | undefined, tz: string): string {
  if (!d) return '';
  const p = zonedParts(d, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ms = String(d.getTime() % 1000).padStart(3, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}.${ms}`;
}

export function buildHistoryCsv(ctx: AppContext, data: HistoryData): string {
  const tz = ctx.config.APP_TIMEZONE;
  const head = [
    'id',
    'pessoa',
    'gatilho',
    'situacao',
    'como_terminou',
    'observacao',
    'quem_respondeu',
    'modo_teste',
    'detectado_em',
    'enviado_em_fim_da_janela',
    'recebido_no_servidor',
    'exibido_no_painel',
    'aberto_em',
    'a_caminho_em',
    'encerrado_em',
    'cancelado_em',
    'latencia_pulseira_servidor_ms',
    'latencia_servidor_painel_ms',
    'latencia_total_fim_janela_ate_painel_ms',
    'tempo_resposta_ms',
    'cancelado_apos_ms',
    'impacto_g',
    'queda_livre_ms',
    'mudanca_orientacao_graus',
    'limite_impacto_g',
    'firmware',
  ];
  const lines = [head.join(';')];
  const summaries = new Map(data.response.rows.map((r) => [r.id, r]));
  for (const { alert: a, elder } of data.rows) {
    const s = summaries.get(a.id)!;
    const d2s = a.windowEndedAt ? a.receivedAt.getTime() - a.windowEndedAt.getTime() : null;
    const s2p = a.displayedAt ? a.displayedAt.getTime() - a.receivedAt.getTime() : null;
    const total = a.displayedAt && a.windowEndedAt ? a.displayedAt.getTime() - a.windowEndedAt.getTime() : null;
    lines.push(
      [
        a.id,
        elder.name,
        triggerLabel(a.trigger),
        a.status,
        endingLabel(s),
        a.outcomeNote,
        a.status === 'cancelled' ? '' : (s.firstSeen?.by.name ?? ''),
        a.testMode ? 'sim' : 'não',
        localStamp(a.triggeredAt, tz),
        localStamp(a.windowEndedAt, tz),
        localStamp(a.receivedAt, tz),
        localStamp(a.displayedAt, tz),
        localStamp(a.firstSeenAt, tz),
        localStamp(a.ackAt, tz),
        localStamp(a.closedAt, tz),
        localStamp(a.cancelledAt, tz),
        d2s,
        s2p,
        total,
        s.responseMs,
        a.cancelAfterMs,
        a.impactG?.toFixed(2).replace('.', ','),
        a.freeFallMs,
        a.orientationChangeDeg?.toFixed(0),
        a.impactThresholdG?.toFixed(2).replace('.', ','),
        a.fwVersion,
      ]
        .map(cell)
        .join(';'),
    );
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

