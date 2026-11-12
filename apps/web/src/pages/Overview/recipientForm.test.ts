import { describe, expect, it } from 'vitest';
import {
  availableChannels,
  emptyRecipientForm,
  formToContactInput,
  validateContact,
  validateRecipient,
  type RecipientFormState,
} from './recipientForm';

const ELDER = '1f0e2d3c-4b5a-4968-8776-655443322111';
const USER = '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22';

const base = (over: Partial<RecipientFormState> = {}): RecipientFormState => ({
  ...emptyRecipientForm([ELDER]),
  name: 'Dra. Lúcia Mendes',
  phone: '(34) 99903-5566',
  relationship: 'médica',
  channels: ['sms'],
  triggerFilter: 'falls_only',
  ...over,
});

describe('formulário de quem recebe os alertas', () => {
  it('aceita um contato só por SMS e normaliza o telefone', () => {
    const r = validateRecipient(base());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.contact.phone).toBe('+5534999035566');
      expect(r.value.contact.scheduleStart).toBeNull();
      expect(r.value.elderIds).toEqual([ELDER]);
    }
  });

  it('exige nome', () => {
    const r = validateRecipient(base({ name: 'A' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.name).toBe('Informe o nome (pelo menos 2 letras).');
  });

  it('exige telefone para SMS', () => {
    const r = validateRecipient(base({ phone: '' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.phone).toBe('Informe o telefone para avisar por SMS');
  });

  it('rejeita telefone inválido', () => {
    const r = validateContact(base({ phone: 'abc' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.phone).toMatch(/Telefone inválido/);
  });

  it('rejeita telefone sem dígitos suficientes, mesmo com pontuação', () => {
    for (const phone of ['(34) 9999', '99999-0000', '(((())))']) {
      const r = validateContact(base({ phone }));
      expect(r.ok, phone).toBe(false);
      if (!r.ok) expect(r.errors.phone).toMatch(/Telefone inválido/);
    }
    expect(validateContact(base({ phone: '+1 415 555 0100' })).ok).toBe(true);
  });

  it('painel e celular só com conta de acesso', () => {
    expect(availableChannels({ userId: '' })).toEqual(['sms']);
    expect(availableChannels({ userId: USER })).toEqual(['panel', 'push', 'sms']);
    const r = validateContact(base({ channels: ['push'], userId: '' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.channels).toBe('Painel e celular exigem uma conta de acesso');
    expect(validateContact(base({ channels: ['push'], userId: USER })).ok).toBe(true);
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
