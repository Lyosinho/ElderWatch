import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FeedItem, OverviewResponse } from '@elderwatch/shared';
import { feedItemText } from './feedText';
import { overviewSubtitle } from '../pages/Overview/OverviewPage';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'e2e', 'fixtures', 'slide-04-overview.json'), 'utf8')) as {
  time: string;
  routes: { 'GET /api/overview': OverviewResponse };
};
const overview = fx.routes['GET /api/overview'];
const now = Date.parse(fx.time);

describe('textos do resumo do dia (slide 4)', () => {
  it('reproduz as três frases do slide', () => {
    const texts = overview.today.map((i) => feedItemText(i, now));
    expect(texts).toEqual([
      { main: 'A pulseira da Helena está com 18% de bateria.', sub: 'Coloque no carregador antes de ela dormir.' },
      { main: 'José apertou o botão SOS e cancelou em 4 segundos.', sub: 'Como ele cancelou, ninguém foi chamado.' },
      { main: 'Helena tirou a pulseira por 30 minutos.', sub: 'Provavelmente para o banho.' },
    ]);
  });

  it('monta o subtítulo com a última queda', () => {
    expect(overviewSubtitle(overview, now)).toBe('Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.');
  });

  it('descreve avisos de pulseira e alertas encerrados', () => {
    const base = overview.today[0]!;
    const offline: FeedItem = { ...base, kind: 'device_offline', at: '2026-09-27T17:15:00.000Z', endedAt: null, data: {} };
    expect(feedItemText(offline, now)).toEqual({
      main: 'A pulseira da Helena está sem sinal há 15 min.',
      sub: 'Confira se ela está com a pulseira ligada e perto do Wi-Fi.',
    });
    const updated: FeedItem = { ...base, kind: 'firmware_updated', data: { version: '1.0.4' } };
    expect(feedItemText(updated, now).main).toBe('A pulseira da Helena foi atualizada para a versão 1.0.4.');
    const rollback: FeedItem = { ...base, kind: 'firmware_rollback', data: { fromVersion: '1.0.3' } };
    expect(feedItemText(rollback, now).sub).toBe('Ela voltou sozinha para a versão 1.0.3 e continua funcionando.');
  });
});
