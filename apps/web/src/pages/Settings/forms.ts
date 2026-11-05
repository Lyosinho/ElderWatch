/**
 * Estado e validação dos formulários de Ajustes (pessoa, usuário, contato). Funções puras com
 * as regras do contrato (`packages/shared`) e mensagens em português.
 */
import {
  elderAdminInputSchema,
  elderCareUpdateSchema,
  firstName,
  formatPhone,
  normalizePhone,
  userCreateSchema,
  userUpdateSchema,
  type Contact,
  type ElderAdminInput,
  type ElderCareUpdate,
  type ElderFull,
  type Pronoun,
  type Role,
  type UserCreate,
  type UserSummary,
  type UserUpdate,
} from '@elderwatch/shared';
import { emptyRecipientForm, type RecipientFormState } from '../Overview/recipientForm';

export type FormErrors<K extends string> = Partial<Record<K | 'form', string>>;
export type Validation<T, K extends string> = { ok: true; value: T } | { ok: false; errors: FormErrors<K> };

const PHONE_RE = /^\+?[\d\s().-]{8,20}$/;
const optional = (s: string): string | null => (s.trim() ? s.trim() : null);

// ---------------------------------------------------------------------------
// Pessoa acompanhada
// ---------------------------------------------------------------------------

export interface ElderFormState {
  name: string;
  shortName: string;
  pronoun: Pronoun;
  birthDate: string;
  caregiverIds: string[];
  phone: string;
  livingSituation: string;
  addressLine: string;
  district: string;
  city: string;
  accessNotes: string;
  accessNotesShort: string;
  homeWifiSsid: string;
  hrNormalMin: string;
  hrNormalMax: string;
  spo2NormalMin: string;
}
export type ElderFormKey = keyof ElderFormState;

export function emptyElderForm(): ElderFormState {
  return {
    name: '',
    shortName: '',
    pronoun: 'ela',
    birthDate: '',
    caregiverIds: [],
    phone: '',
    livingSituation: '',
    addressLine: '',
    district: '',
    city: 'Patos de Minas',
    accessNotes: '',
    accessNotesShort: '',
    homeWifiSsid: '',
    hrNormalMin: '60',
    hrNormalMax: '100',
    spo2NormalMin: '95',
  };
}

export function elderToForm(e: ElderFull): ElderFormState {
  return {
    name: e.name,
    shortName: e.shortName,
    pronoun: e.pronoun,
    birthDate: e.birthDate,
    caregiverIds: [...e.caregiverIds],
    phone: formatPhone(e.phone),
    livingSituation: e.livingSituation ?? '',
    addressLine: e.addressLine ?? '',
    district: e.district ?? '',
    city: e.city ?? '',
    accessNotes: e.accessNotes ?? '',
    accessNotesShort: e.accessNotesShort ?? '',
    homeWifiSsid: e.homeWifiSsid ?? '',
    hrNormalMin: String(e.hrNormalMin),
    hrNormalMax: String(e.hrNormalMax),
    spo2NormalMin: String(e.spo2NormalMin),
  };
}

const ELDER_MESSAGES: Partial<Record<ElderFormKey, string>> = {
  name: 'Informe o nome completo (pelo menos 2 letras).',
  shortName: 'Informe como a pessoa é chamada (ex.: Maria).',
  birthDate: 'Informe a data de nascimento.',
  phone: 'Telefone inválido. Use o DDD, por exemplo (34) 99999-0000.',
  livingSituation: 'Use no máximo 80 caracteres.',
  addressLine: 'Use no máximo 120 caracteres.',
  district: 'Use no máximo 80 caracteres.',
  city: 'Use no máximo 80 caracteres.',
  accessNotes: 'Use no máximo 200 caracteres.',
  accessNotesShort: 'Use no máximo 60 caracteres (cabe numa linha do celular).',
  homeWifiSsid: 'Nomes de rede têm no máximo 32 caracteres.',
  hrNormalMin: 'Use um valor entre 30 e 120.',
  hrNormalMax: 'Use um valor entre 60 e 200.',
  spo2NormalMin: 'Use um valor entre 80 e 100.',
};

function int(s: string): number {
  const n = Number(s.trim());
  return Number.isInteger(n) ? n : Number.NaN;
}

function careFrom(s: ElderFormState): ElderCareUpdate {
  return {
    phone: optional(s.phone) ? normalizePhone(s.phone) : null,
    livingSituation: optional(s.livingSituation),
    addressLine: optional(s.addressLine),
    district: optional(s.district),
    city: optional(s.city),
    accessNotes: optional(s.accessNotes),
    accessNotesShort: optional(s.accessNotesShort),
    homeWifiSsid: optional(s.homeWifiSsid),
    hrNormalMin: int(s.hrNormalMin),
    hrNormalMax: int(s.hrNormalMax),
    spo2NormalMin: int(s.spo2NormalMin),
  };
}

function collectElder(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>): FormErrors<ElderFormKey> {
  const errors: FormErrors<ElderFormKey> = {};
  for (const i of issues) {
    const key = String(i.path[0] ?? 'form') as ElderFormKey;
    errors[key] ??= ELDER_MESSAGES[key] ?? 'Confira este campo.';
  }
  return errors;
}

function preCheck(s: ElderFormState): FormErrors<ElderFormKey> {
  const errors: FormErrors<ElderFormKey> = {};
  if (s.phone.trim() && !PHONE_RE.test(s.phone.trim())) errors.phone = ELDER_MESSAGES.phone;
  const min = int(s.hrNormalMin);
  const max = int(s.hrNormalMax);
  if (Number.isFinite(min) && Number.isFinite(max) && min >= max) errors.hrNormalMax = 'O máximo precisa ser maior que o mínimo.';
  return errors;
}

/** Dados de cuidado (cuidador ou administrador). */
export function validateElderCare(s: ElderFormState): Validation<ElderCareUpdate, ElderFormKey> {
  const pre = preCheck(s);
  const r = elderCareUpdateSchema.safeParse(careFrom(s));
  const errors = { ...(r.success ? {} : collectElder(r.error.issues)), ...pre };
  if (Object.keys(errors).length > 0 || !r.success) return { ok: false, errors };
  return { ok: true, value: r.data };
}

/** Cadastro completo (administrador). */
export function validateElderAdmin(s: ElderFormState): Validation<ElderAdminInput, ElderFormKey> {
  const pre = preCheck(s);
  if (s.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(s.birthDate)) pre.birthDate = ELDER_MESSAGES.birthDate;
  const r = elderAdminInputSchema.safeParse({
    ...careFrom(s),
    name: s.name.trim(),
    shortName: s.shortName.trim() || firstName(s.name),
    pronoun: s.pronoun,
    birthDate: s.birthDate,
    caregiverIds: s.caregiverIds,
  });
  const errors = { ...(r.success ? {} : collectElder(r.error.issues)), ...pre };
  if (Object.keys(errors).length > 0 || !r.success) return { ok: false, errors };
  return { ok: true, value: r.data };
}

// ---------------------------------------------------------------------------
// Usuário (administração)
// ---------------------------------------------------------------------------

export interface UserFormState {
  name: string;
  email: string;
  phone: string;
  role: Role;
  password: string;
  elderIds: string[];
  active: boolean;
}
export type UserFormKey = keyof UserFormState;

export function emptyUserForm(): UserFormState {
  return { name: '', email: '', phone: '', role: 'caregiver', password: '', elderIds: [], active: true };
}

export function userToForm(u: UserSummary): UserFormState {
  return { name: u.name, email: u.email, phone: formatPhone(u.phone), role: u.role, password: '', elderIds: [...u.elderIds], active: u.active };
}

const USER_MESSAGES: Partial<Record<UserFormKey, string>> = {
  name: 'Informe o nome (pelo menos 2 letras).',
  email: 'Informe um e-mail válido.',
  phone: 'Telefone inválido. Use o DDD, por exemplo (34) 99999-0000.',
  password: 'Use pelo menos 8 caracteres.',
};

function collectUser(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>): FormErrors<UserFormKey> {
  const errors: FormErrors<UserFormKey> = {};
  for (const i of issues) {
    const key = String(i.path[0] ?? 'form') as UserFormKey;
    errors[key] ??= USER_MESSAGES[key] ?? 'Confira este campo.';
  }
  return errors;
}

export function validateUserCreate(s: UserFormState): Validation<UserCreate, UserFormKey> {
  const phoneBad = s.phone.trim() && !PHONE_RE.test(s.phone.trim());
  const r = userCreateSchema.safeParse({
    name: s.name.trim(),
    email: s.email.trim().toLowerCase(),
    phone: optional(s.phone) ? normalizePhone(s.phone) : null,
    role: s.role,
    password: s.password,
    elderIds: s.role === 'admin' ? [] : s.elderIds,
  });
  const errors = { ...(r.success ? {} : collectUser(r.error.issues)), ...(phoneBad ? { phone: USER_MESSAGES.phone } : {}) };
  if (Object.keys(errors).length > 0 || !r.success) return { ok: false, errors };
  return { ok: true, value: r.data };
}

/** Edição: só manda o que mudou; senha só se foi digitada. */
export function validateUserUpdate(s: UserFormState, original: UserSummary): Validation<UserUpdate, UserFormKey> {
  const phoneBad = s.phone.trim() && !PHONE_RE.test(s.phone.trim());
  const candidate: UserUpdate = {};
  const name = s.name.trim();
  const email = s.email.trim().toLowerCase();
  const phone = optional(s.phone) ? normalizePhone(s.phone) : null;
  const elderIds = s.role === 'admin' ? [] : [...s.elderIds].sort();
  if (name !== original.name) candidate.name = name;
  if (email !== original.email) candidate.email = email;
  if (phone !== original.phone) candidate.phone = phone;
  if (s.role !== original.role) candidate.role = s.role;
  if (JSON.stringify(elderIds) !== JSON.stringify([...original.elderIds].sort())) candidate.elderIds = elderIds;
  if (s.active !== original.active) candidate.active = s.active;
  if (s.password) candidate.password = s.password;
  const r = userUpdateSchema.safeParse(candidate);
  const errors = { ...(r.success ? {} : collectUser(r.error.issues)), ...(phoneBad ? { phone: USER_MESSAGES.phone } : {}) };
  if (Object.keys(errors).length > 0 || !r.success) return { ok: false, errors };
  return { ok: true, value: r.data };
}

// ---------------------------------------------------------------------------
// Contato de emergência (reaproveita o formulário de "Quem recebe os alertas")
// ---------------------------------------------------------------------------

export function contactToForm(c: Contact): RecipientFormState {
  return {
    ...emptyRecipientForm([c.elderId]),
    name: c.name,
    phone: formatPhone(c.phone),
    relationship: c.relationship ?? '',
    userId: c.userId ?? '',
    channels: [...c.channels],
    delaySeconds: c.delaySeconds,
    triggerFilter: c.triggerFilter,
    useSchedule: c.scheduleStart !== null && c.scheduleEnd !== null,
    scheduleStart: c.scheduleStart ?? '08:00',
    scheduleEnd: c.scheduleEnd ?? '18:00',
    active: c.active,
  };
}
