import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropPushSubscription, forgetPushOwner, pushOwner, rememberPushOwner, resyncPushSubscription } from './push';

function fakeSub(endpoint = 'https://push.exemplo/abc') {
  return {
    endpoint,
    unsubscribe: vi.fn(async () => true),
    toJSON: () => ({ endpoint, keys: { p256dh: 'p256', auth: 'auth' } }),
  };
}

afterEach(() => forgetPushOwner());

describe('push ao sair do painel', () => {
  it('apaga a assinatura no servidor e no navegador e esquece a conta', async () => {
    rememberPushOwner('ana');
    const sub = fakeSub();
    const order: string[] = [];
    const del = vi.fn(async (endpoint: string) => order.push(`servidor:${endpoint}`));
    sub.unsubscribe.mockImplementation(async () => (order.push('navegador'), true));
    await dropPushSubscription(del, async () => sub);
    expect(order).toEqual(['servidor:https://push.exemplo/abc', 'navegador']);
    expect(pushOwner()).toBeNull();
  });

  it('sai mesmo se o servidor falhar ou se não houver assinatura', async () => {
    const sub = fakeSub();
    await expect(dropPushSubscription(async () => Promise.reject(new Error('rede')), async () => sub)).resolves.toBeUndefined();
    expect(sub.unsubscribe).toHaveBeenCalled();
    await expect(dropPushSubscription(vi.fn(), async () => null)).resolves.toBeUndefined();
  });
});

describe('reenvio da assinatura ao entrar', () => {
  const base = { support: () => 'supported' as const, permission: () => 'granted' as NotificationPermission };

  it('reenvia a assinatura existente da mesma conta', async () => {
    const post = vi.fn(async () => undefined);
    const sent = await resyncPushSubscription('ana', post, { ...base, owner: () => 'ana', current: async () => fakeSub() });
    expect(sent).toBe(true);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.exemplo/abc', keys: { p256dh: 'p256', auth: 'auth' } }));
  });

  it('não assina outra conta nem pede nada sem permissão ou sem assinatura', async () => {
    const post = vi.fn(async () => undefined);
    expect(await resyncPushSubscription('pedro', post, { ...base, owner: () => 'ana', current: async () => fakeSub() })).toBe(false);
    expect(await resyncPushSubscription('ana', post, { ...base, permission: () => 'default', owner: () => 'ana', current: async () => fakeSub() })).toBe(false);
    expect(await resyncPushSubscription('ana', post, { ...base, owner: () => 'ana', current: async () => null })).toBe(false);
    expect(await resyncPushSubscription('ana', post, { ...base, support: () => 'unsupported', owner: () => 'ana' })).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});
