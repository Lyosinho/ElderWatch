/** Chaves das consultas do React Query (usadas também na invalidação por SSE). */
import type { HistoryQuery, ReadingPeriod } from '@elderwatch/shared';

export const qk = {
  me: ['me'] as const,
  people: ['people'] as const,
  overview: ['overview'] as const,
  overviewToday: (todayLimit: number) => ['overview', todayLimit] as const,
  elder: (id: string) => ['elder', id] as const,
  readings: (id: string, days: ReadingPeriod) => ['readings', id, days] as const,
  readingsOf: (id: string) => ['readings', id] as const,
  contacts: (elderId: string) => ['contacts', elderId] as const,
  alertsActive: ['alerts', 'active'] as const,
  alert: (id: string) => ['alerts', 'detail', id] as const,
  alertsAll: ['alerts'] as const,
  history: (q: HistoryQuery) => ['history', q] as const,
  historyAll: ['history'] as const,
  devices: ['devices'] as const,
  device: (id: string) => ['device', id] as const,
  deviceAll: ['device'] as const,
  firmware: ['firmware'] as const,
  system: ['system'] as const,
  users: ['users'] as const,
  userOptions: ['users', 'options'] as const,
};
