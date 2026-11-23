/**
 * Várias instâncias da API: repasse do tempo real e liderança das tarefas periódicas.
 * A parte com PostgreSQL de verdade roda quando TEST_POSTGRES_URL está definido (CI e bancada):
 *   TEST_POSTGRES_URL=postgres://postgres:senha@localhost:5432/elderwatch_test
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { StreamEvent } from '@elderwatch/shared';
import { silentLogger } from '../src/context.js';
import { EventBus, type BusMessage } from '../src/realtime/bus.js';
import { PgCluster } from '../src/realtime/cluster.js';

const elderId = randomUUID();
const alertEvent: StreamEvent = { type: 'alert', alertId: randomUUID(), elderId, change: 'created' };

describe('barramento com repasse', () => {
  it('repassa o que foi publicado aqui e não devolve o que veio de fora', () => {
    const bus = new EventBus();
    const relayed: BusMessage[] = [];
    const access = vi.fn();
    bus.relay = { event: (m) => relayed.push(m), accessChanged: access };
    const got: BusMessage[] = [];
    bus.subscribe((m) => got.push(m));

    bus.publish(alertEvent, elderId);
    bus.deliver({ event: { type: 'feed', elderId }, elderId });
    bus.accessChanged();
    bus.remoteAccessChanged();

    expect(got.map((m) => m.event.type)).toEqual(['alert', 'feed']);
    expect(relayed.map((m) => m.event.type)).toEqual(['alert']);
    expect(access).toHaveBeenCalledTimes(1);
    expect(bus.accessVersion).toBe(2);
  });
});

const url = process.env.TEST_POSTGRES_URL;

describe.skipIf(!url)('duas instâncias no mesmo PostgreSQL', () => {
  const clusters: PgCluster[] = [];
  afterEach(async () => {
    await Promise.all(clusters.splice(0).map((c) => c.stop()));
  });

  async function instance() {
    const bus = new EventBus();
    const cluster = new PgCluster({ url: url!, bus, log: silentLogger, campaignMs: 100, reconnectMs: 100 });
    await cluster.start();
    clusters.push(cluster);
    const got: BusMessage[] = [];
    bus.subscribe((m) => got.push(m));
    return { bus, cluster, got };
  }

  it('o alerta publicado numa instância chega aos clientes da outra, uma vez só', async () => {
    const a = await instance();
    const b = await instance();
    a.bus.publish(alertEvent, elderId, { adminOnly: true });
    await vi.waitFor(() => expect(b.got).toHaveLength(1), { timeout: 3000 });
    expect(b.got[0]).toEqual({ event: alertEvent, elderId, adminOnly: true });
    // a instância de origem já entregou localmente: o NOTIFY não volta para ela
    await new Promise((r) => setTimeout(r, 200));
    expect(a.got).toHaveLength(1);
  });

  it('mudança de vínculo numa instância faz a outra recalcular o acesso', async () => {
    const a = await instance();
    const b = await instance();
    a.bus.accessChanged();
    await vi.waitFor(() => expect(b.bus.accessVersion).toBe(1), { timeout: 3000 });
  });

  it('só uma instância lidera, e outra assume quando a líder sai', async () => {
    const a = await instance();
    const b = await instance();
    await vi.waitFor(() => expect([a, b].filter((x) => x.cluster.isLeader())).toHaveLength(1), { timeout: 3000 });
    const [leader, follower] = a.cluster.isLeader() ? [a, b] : [b, a];
    await leader.cluster.stop();
    await vi.waitFor(() => expect(follower.cluster.isLeader()).toBe(true), { timeout: 3000 });
  });
});
