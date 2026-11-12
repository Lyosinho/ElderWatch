import { describe, expect, it } from 'vitest';
import {
  ageFrom,
  alertTitle,
  batteryEstimateText,
  calendarDayDiff,
  describeChannels,
  describeChannelsVia,
  describeContact,
  firstName,
  formatAgo,
  formatClock,
  formatDayMonthTime,
  formatDecimal,
  formatDuration,
  formatDurationLong,
  formatLongDate,
  formatMonthYear,
  formatPhone,
  formatRelativeDayTime,
  formatSyncAgo,
  formatTime,
  greeting,
  dayPeriod,
  initials,
  median,
  normalizePhone,
  percentile,
  rssiLabel,
  triggerMatches,
  withinSchedule,
} from './format.js';

// 27/09/2026 14:30:00 em Brasília (UTC−3), como nos slides.
const NOW = new Date('2026-09-27T17:30:00.000Z');

describe('datas e horas no fuso de Brasília', () => {
  it('formata hora com e sem segundos', () => {
    expect(formatTime('2026-09-27T17:32:05Z')).toBe('14:32');
    expect(formatTime('2026-09-27T17:32:05Z', { seconds: true })).toBe('14:32:05');
  });

  it('formata a data longa do cabeçalho', () => {
    expect(formatLongDate(NOW)).toBe('Domingo, 27 de setembro');
  });

  it('formata dia/mês com hora (tabela do histórico)', () => {
    expect(formatDayMonthTime('2026-09-06T05:40:00Z')).toBe('06/09, 02:40');
  });

  it('usa Hoje e Ontem quando aplicável', () => {
    expect(formatRelativeDayTime('2026-09-27T17:32:00Z', NOW)).toBe('Hoje, 14:32');
    expect(formatRelativeDayTime('2026-09-26T13:02:00Z', NOW)).toBe('Ontem, 10:02');
    expect(formatRelativeDayTime('2026-09-11T19:20:00Z', NOW)).toBe('11/09, 16:20');
  });

  it('respeita a virada do dia no fuso, não em UTC', () => {
    // 01:30 UTC do dia 28 ainda é dia 27 em Brasília.
    expect(calendarDayDiff('2026-09-28T01:30:00Z', NOW)).toBe(0);
    expect(calendarDayDiff('2026-09-28T03:30:00Z', NOW)).toBe(1);
  });

  it('formata mês e ano', () => {
    expect(formatMonthYear('2026-09')).toBe('Setembro de 2026');
  });

  it('cumprimenta conforme o horário', () => {
    expect(greeting(NOW)).toBe('Boa tarde');
    expect(greeting('2026-09-27T11:00:00Z')).toBe('Bom dia');
    expect(greeting('2026-09-27T23:00:00Z')).toBe('Boa noite');
  });

  it('divide o dia em manhã, tarde e noite no fuso de Brasília', () => {
    expect(dayPeriod('2026-09-27T07:59:00Z')).toBe('night');
    expect(dayPeriod('2026-09-27T08:00:00-03:00')).toBe('morning');
    expect(dayPeriod('2026-09-27T12:00:00-03:00')).toBe('afternoon');
    expect(dayPeriod('2026-09-27T17:59:00-03:00')).toBe('afternoon');
    expect(dayPeriod('2026-09-27T18:00:00-03:00')).toBe('night');
  });

  it('calcula a idade', () => {
    expect(ageFrom('1948-03-10', NOW)).toBe(78);
    expect(ageFrom('1948-09-28', NOW)).toBe(77);
  });
});

describe('durações', () => {
  it('formata "há quanto tempo"', () => {
    expect(formatAgo(12_400)).toBe('há 12 s');
    expect(formatAgo(3 * 60_000)).toBe('há 3 min');
    expect(formatAgo(2 * 3_600_000)).toBe('há 2 h');
    expect(formatAgo(12 * 86_400_000)).toBe('há 12 dias');
    expect(formatAgo(86_400_000)).toBe('há 1 dia');
    expect(formatSyncAgo(5_000)).toBe('há poucos segundos');
  });

  it('formata cronômetro', () => {
    expect(formatClock(42_000)).toBe('0:42');
    expect(formatClock(20_999)).toBe('0:20');
    expect(formatClock(3_723_000)).toBe('1:02:03');
  });

  it('formata duração compacta como nos slides', () => {
    expect(formatDuration(20_000)).toBe('20 s');
    expect(formatDuration(94_000)).toBe('1 min 34 s');
    expect(formatDuration(125_000)).toBe('2 min 05 s');
    expect(formatDuration(120_000)).toBe('2 min');
    expect(formatDuration(3_900_000)).toBe('1 h 05 min');
  });

  it('formata duração por extenso', () => {
    expect(formatDurationLong(4_000)).toBe('4 segundos');
    expect(formatDurationLong(1_000)).toBe('1 segundo');
    expect(formatDurationLong(30 * 60_000)).toBe('30 minutos');
    expect(formatDurationLong(80 * 60_000)).toBe('1 hora e 20 minutos');
  });
});

describe('nomes', () => {
  it('gera iniciais ignorando títulos e preposições', () => {
    expect(initials('Maria Aparecida')).toBe('MA');
    expect(initials('Dra. Lúcia Mendes')).toBe('LM');
    expect(initials('Rafael Mariano de Paula Dias')).toBe('RD');
    expect(initials('Ana')).toBe('A');
  });

  it('extrai o primeiro nome', () => {
    expect(firstName('Maria Aparecida')).toBe('Maria');
    expect(firstName('Dra. Lúcia Mendes')).toBe('Lúcia');
  });

  it('monta o título do alerta', () => {
    expect(alertTitle('Maria Aparecida', 'fall')).toBe('Maria Aparecida pode ter caído');
    expect(alertTitle('José Carlos', 'sos')).toBe('José Carlos pediu ajuda');
  });
});

describe('contatos', () => {
  it('descreve os contatos exatamente como no slide 4', () => {
    expect(
      describeContact({ channels: ['panel', 'push'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null }),
    ).toBe('Painel e celular, 24 horas');
    expect(
      describeContact({ channels: ['push'], delaySeconds: 60, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null }),
    ).toBe('Celular, após 1 min sem resposta');
    expect(
      describeContact({ channels: ['sms'], delaySeconds: 0, triggerFilter: 'falls_only', scheduleStart: null, scheduleEnd: null }),
    ).toBe('Só quedas');
    expect(
      describeContact({ channels: ['sms', 'push'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: '08:00', scheduleEnd: '18:30' }),
    ).toBe('Celular, das 8h às 18h30');
  });

  it('descreve canais', () => {
    // o SMS está fora do painel por enquanto (D24)
    expect(describeChannels(['panel', 'push', 'sms'])).toBe('Painel e celular');
    expect(describeChannelsVia(['panel', 'push'])).toBe('no painel e no celular');
    expect(describeChannelsVia(['sms'])).toBe('');
  });

  it('aplica a janela de horário, inclusive virando a meia-noite', () => {
    expect(withinSchedule(NOW, '08:00', '18:00')).toBe(true);
    expect(withinSchedule(NOW, '18:00', '08:00')).toBe(false);
    expect(withinSchedule('2026-09-28T02:00:00Z', '22:00', '06:00')).toBe(true);
    expect(withinSchedule(NOW, null, null)).toBe(true);
  });

  it('filtra por gatilho', () => {
    expect(triggerMatches('falls_only', 'fall')).toBe(true);
    expect(triggerMatches('falls_only', 'sos')).toBe(false);
    expect(triggerMatches('sos_only', 'sos')).toBe(true);
    expect(triggerMatches('all', 'sos')).toBe(true);
  });
});

describe('pulseira', () => {
  it('classifica o sinal Wi-Fi', () => {
    expect(rssiLabel(-58)).toBe('sinal bom');
    expect(rssiLabel(-70)).toBe('sinal médio');
    expect(rssiLabel(-82)).toBe('sinal fraco');
  });

  it('estima a duração da bateria como no slide 7', () => {
    const now = new Date('2026-09-27T19:05:00Z'); // 16:05
    expect(batteryEstimateText('2026-09-28T21:50:00Z', now)).toBe('Dura até amanhã, por volta das 19h');
    expect(batteryEstimateText('2026-09-28T01:10:00Z', now)).toBe('Dura até hoje, por volta das 22h');
    expect(batteryEstimateText('2026-09-28T04:10:00Z', now)).toBe('Dura até amanhã, por volta da 1h');
    expect(batteryEstimateText(null, now)).toBeNull();
  });
});

describe('números', () => {
  it('calcula mediana e percentil', () => {
    expect(median([20, 41, 35, 94])).toBe(38); // "38 s, na mediana" do slide 8
    expect(median([])).toBeNull();
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
  });

  it('formata decimal e telefone', () => {
    expect(formatDecimal(3.8)).toBe('3,8');
    expect(normalizePhone('(34) 99876-5432')).toBe('+5534998765432');
    expect(formatPhone('+5534998765432')).toBe('(34) 99876-5432');
  });
});
