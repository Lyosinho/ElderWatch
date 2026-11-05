import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeviceEvent } from '@elderwatch/shared';
import { BACKOFF_SECONDS, backoffDelayMs, EventQueue, MAX_BATCH, MAX_QUEUE } from '../src/event-queue.js';
import { newEventId } from '../src/bracelet.js';

const boot = (): DeviceEvent => ({ id: newEventId(), type: 'boot', at: 1790500000000, fw: '1.0.3', reset: 'poweron' });
const alert = (): DeviceEvent => ({
  id: newEventId(),
  type: 'alert',
  trigger: 'fall',
  triggeredAt: 1790530325000,
  windowEndedAt: 1790530340000,
  fw: '1.0.3',
});

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-queue-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('espera crescente (PROTOCOLO.md seção 2)', () => {
  it('segue 1, 2, 4, 8, 15 e depois 30 s', () => {
    expect(BACKOFF_SECONDS).toEqual([1, 2, 4, 8, 15, 30]);
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(backoffDelayMs)).toEqual([1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000]);
  });
});

describe('EventQueue', () => {
  it('persiste no arquivo e sobrevive a uma reinicialização (RF07)', () => {
    const file = path.join(dir, 'EW-0001', 'queue.json');
    const q = new EventQueue(file);
    const a = alert();
    const b = boot();
    q.enqueue(a);
    q.enqueue(b);
    q.enqueue(a); // mesmo id não duplica
    expect(q.size).toBe(2);
    const reloaded = new EventQueue(file);
    expect(reloaded.batch().map((e) => e.id)).toEqual([a.id, b.id]);
  });

  it('remove resolvidos (created, duplicate, ignored, invalid) e mantém os sem resposta', () => {
    const q = new EventQueue(null);
    const evs = [alert(), boot(), boot(), boot(), boot()];
    for (const e of evs) q.enqueue(e);
    const applied = q.applyResults([
      { id: evs[0]!.id, status: 'created', alertId: '4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10' },
      { id: evs[1]!.id, status: 'duplicate' },
      { id: evs[2]!.id, status: 'ignored', reason: 'device_inactive' },
      { id: evs[3]!.id, status: 'invalid' },
    ]);
    expect(applied).toHaveLength(4);
    expect(q.batch().map((e) => e.id)).toEqual([evs[4]!.id]);
  });

  it('monta lotes de no máximo 20 eventos', () => {
    const q = new EventQueue(null);
    for (let i = 0; i < 45; i++) q.enqueue(boot());
    expect(q.batch()).toHaveLength(MAX_BATCH);
    expect(MAX_BATCH).toBe(20);
  });

  it('descarta lote rejeitado com 400 e conta tentativas', () => {
    const q = new EventQueue(null);
    const a = boot();
    const b = boot();
    q.enqueue(a);
    q.enqueue(b);
    q.markAttempt([a.id]);
    expect(q.list()[0]!.attempts).toBe(1);
    q.drop([a.id]);
    expect(q.batch().map((e) => e.id)).toEqual([b.id]);
  });

  it('arquivo corrompido não derruba a pulseira e é guardado para diagnóstico', () => {
    const file = path.join(dir, 'queue.json');
    fs.writeFileSync(file, '{ isto não é json');
    const q = new EventQueue(file);
    expect(q.size).toBe(0);
    expect(fs.existsSync(`${file}.corrompido`)).toBe(true);
  });

  it('no limite de segurança descarta primeiro o que não é alerta', () => {
    const q = new EventQueue(null);
    const a = alert();
    q.enqueue(a);
    for (let i = 0; i < MAX_QUEUE + 5; i++) q.enqueue(boot());
    expect(q.size).toBe(MAX_QUEUE);
    expect(q.has(a.id)).toBe(true);
  });
});
