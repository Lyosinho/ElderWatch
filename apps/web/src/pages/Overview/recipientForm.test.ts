import { describe, expect, it } from 'vitest';
import type { Recipient } from '@elderwatch/shared';
import {
  emptyRecipientForm,
  formToContactInput,
  recipientToForm,
  validateContact,
  validateRecipient,
  withAccount,
  type RecipientFormState,
} from './recipientForm';

const ELDER = '1f0e2d3c-4b5a-4968-8776-655443322111';
const USER = '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22';

const base = (over: Partial<RecipientFormState> = {}): RecipientFormState => ({
  ...emptyRecipientForm([ELDER]),
  name: 'Pedro Souza',
  relationship: 'filho',
  userId: USER,
  triggerFilter: 'falls_only',
  ...over,
});

describe('formulário de quem recebe os alertas', () => {
  it('começa com painel e celular e manda o contato sem telefone', () => {
    expect(emptyRecipientForm([ELDER]).channels).toEqual(['panel', 'push']);
    const r = validateRecipient(base());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.contact).toMatchObject({ userId: USER, phone: null, channels: ['panel', 'push'], scheduleStart: null });
      expect(r.value.elderIds).toEqual([ELDER]);
    }
  });

  it('exige a conta de quem vai receber (sem SMS, D24)', () => {
    const r = validateContact(base({ userId: '' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.userId).toBe('Escolha a conta de quem vai receber os alertas.');
  });

  it('escolher a conta preenche o nome vazio e não troca um nome digitado', () => {
    const users = [{ id: USER, name: 'Pedro Souza' }];
    expect(withAccount(base({ name: '', userId: '' }), USER, users).name).toBe('Pedro Souza');
    expect(withAccount(base({ name: 'Pedro (filho)', userId: '' }), USER, users).name).toBe('Pedro (filho)');
  });

  it('um contato antigo por SMS abre só com os canais do painel', () => {
    const legacy: Recipient = {
      key: 'phone:+5534999035566',
      name: 'Dra. Lúcia Mendes',
      isMe: false,
      userId: null,
      phone: '+5534999035566',
      relationship: 'médica',
      channels: ['sms', 'push'],
      delaySeconds: 0,
      triggerFilter: 'all',
      scheduleStart: null,
      scheduleEnd: null,
      active: true,
      contactIds: [],
      elderIds: [ELDER],
    };
    expect(recipientToForm(legacy).channels).toEqual(['push']);
  });

  it('exige nome', () => {
    const r = validateRecipient(base({ name: 'A' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.name).toBe('Informe o nome (pelo menos 2 letras).');
  });

  it('exige pelo menos um canal e uma pessoa', () => {
    const r = validateRecipient(base({ channels: [], elderIds: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.channels).toBe('Escolha pelo menos um canal');
      expect(r.errors.elderIds).toBe('Escolha pelo menos uma pessoa.');
    }
  });

  it('envia o horário só quando ligado', () => {
    expect(formToContactInput(base({ useSchedule: true, scheduleStart: '08:00', scheduleEnd: '18:00' }))).toMatchObject({
      scheduleStart: '08:00',
      scheduleEnd: '18:00',
    });
    expect(formToContactInput(base({ useSchedule: false }))).toMatchObject({ scheduleStart: null, scheduleEnd: null });
  });
});
