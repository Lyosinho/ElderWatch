import { describe, expect, it } from 'vitest';
import type { Contact, ElderFull, UserSummary } from '@elderwatch/shared';
import {
  contactToForm,
  elderToForm,
  emptyElderForm,
  emptyUserForm,
  userToForm,
  validateElderAdmin,
  validateElderCare,
  validateUserCreate,
  validateUserUpdate,
} from './forms';

const MARIA: ElderFull = {
  id: '1f0e2d3c-4b5a-4968-8776-655443322111',
  name: 'Maria Aparecida',
  shortName: 'Maria',
  initials: 'MA',
  pronoun: 'ela',
  phone: '+5534998112040',
  livingSituation: 'mora sozinha',
  addressLine: 'Rua Olegário Maciel, 412',
  district: 'Centro',
  city: 'Patos de Minas',
  accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418',
  accessNotesShort: 'Chave com a Dona Célia, casa 418',
  homeWifiSsid: 'Souza_Casa',
  hrNormalMin: 60,
  hrNormalMax: 100,
  spo2NormalMin: 95,
  birthDate: '1948-03-10',
  age: 78,
  consentAt: '2026-08-17T13:00:00.000Z',
  consentBy: 'Ana Souza',
  caregiverIds: ['7a1c3e52-3f4b-4c6e-9a1d-2b5f8e9c0a11'],
};

describe('formulário da pessoa', () => {
  it('ida e volta sem mudanças gera os mesmos dados de cuidado', () => {
    const r = validateElderCare(elderToForm(MARIA));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toEqual({
        phone: '+5534998112040',
        livingSituation: 'mora sozinha',
        addressLine: 'Rua Olegário Maciel, 412',
        district: 'Centro',
        city: 'Patos de Minas',
        accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418',
        accessNotesShort: 'Chave com a Dona Célia, casa 418',
        homeWifiSsid: 'Souza_Casa',
        hrNormalMin: 60,
        hrNormalMax: 100,
        spo2NormalMin: 95,
      });
    }
  });

  it('normaliza telefone e transforma campos vazios em null', () => {
    const r = validateElderCare({ ...elderToForm(MARIA), phone: '(34) 99811-2040', district: '  ', homeWifiSsid: '' });
    expect(r.ok && r.value.phone).toBe('+5534998112040');
    expect(r.ok && r.value.district).toBeNull();
    expect(r.ok && r.value.homeWifiSsid).toBeNull();
  });

  it('valida faixa normal de batimentos', () => {
    const r = validateElderCare({ ...elderToForm(MARIA), hrNormalMin: '110', hrNormalMax: '100' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.hrNormalMax).toBe('O máximo precisa ser maior que o mínimo.');
    const r2 = validateElderCare({ ...elderToForm(MARIA), spo2NormalMin: '70' });
    expect(!r2.ok && r2.errors.spo2NormalMin).toBe('Use um valor entre 80 e 100.');
  });

  it('versão curta para o celular tem limite', () => {
    const r = validateElderCare({ ...elderToForm(MARIA), accessNotesShort: 'x'.repeat(61) });
    expect(!r.ok && r.errors.accessNotesShort).toBe('Use no máximo 60 caracteres (cabe numa linha do celular).');
  });

  it('cadastro do administrador exige nome e nascimento e deduz o apelido', () => {
    const empty = validateElderAdmin(emptyElderForm());
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.errors.name).toBe('Informe o nome completo (pelo menos 2 letras).');
      expect(empty.errors.birthDate).toBe('Informe a data de nascimento.');
    }
    const r = validateElderAdmin({ ...emptyElderForm(), name: 'Joana Lima', birthDate: '1950-01-02' });
    expect(r.ok && r.value.shortName).toBe('Joana');
  });
});

describe('formulário de usuário', () => {
  it('cria cuidador com pessoas vinculadas', () => {
    const r = validateUserCreate({
      ...emptyUserForm(),
      name: 'Carla Nunes',
      email: 'Carla@Exemplo.com ',
      password: 'segura123',
      elderIds: [MARIA.id],
    });
    expect(r).toEqual({
      ok: true,
      value: { name: 'Carla Nunes', email: 'carla@exemplo.com', phone: null, role: 'caregiver', password: 'segura123', elderIds: [MARIA.id] },
    });
  });

  it('administrador não leva vínculos e senha curta é recusada', () => {
    const r = validateUserCreate({ ...emptyUserForm(), name: 'Equipe', email: 'eq@exemplo.com', role: 'admin', password: '123', elderIds: [MARIA.id] });
    expect(!r.ok && r.errors.password).toBe('Use pelo menos 8 caracteres.');
    const ok = validateUserCreate({ ...emptyUserForm(), name: 'Equipe', email: 'eq@exemplo.com', role: 'admin', password: '12345678', elderIds: [MARIA.id] });
    expect(ok.ok && ok.value.elderIds).toEqual([]);
  });

  it('edição manda só o que mudou', () => {
    const user: UserSummary = {
      id: '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22',
      name: 'Pedro Souza',
      email: 'pedro@elderwatch.app',
      phone: '+5534999023344',
      role: 'caregiver',
      active: true,
      elderIds: [MARIA.id],
      lastLoginAt: null,
      createdAt: '2026-08-17T13:00:00.000Z',
    };
    expect(validateUserUpdate(userToForm(user), user)).toEqual({ ok: true, value: {} });
    expect(validateUserUpdate({ ...userToForm(user), active: false, password: 'novasenha1' }, user)).toEqual({
      ok: true,
      value: { active: false, password: 'novasenha1' },
    });
  });
});

describe('formulário de contato', () => {
  it('converte o contato no estado do formulário de destinatário', () => {
    const c: Contact = {
      id: 'c1300000-0000-4000-8000-00000000013a',
      elderId: MARIA.id,
      userId: null,
      isMe: false,
      name: 'Dra. Lúcia Mendes',
      phone: '+5534999035566',
      relationship: 'médica',
      channels: ['sms'],
      delaySeconds: 0,
      triggerFilter: 'falls_only',
      scheduleStart: null,
      scheduleEnd: null,
      active: true,
      position: 2,
    };
    const f = contactToForm(c);
    expect(f.elderIds).toEqual([MARIA.id]);
    expect(f.triggerFilter).toBe('falls_only');
    expect(f.useSchedule).toBe(false);
    expect(f.userId).toBe('');
  });
});
