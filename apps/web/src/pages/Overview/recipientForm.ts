/**
 * Estado e validação do formulário "Quem recebe os alertas" (contatos de emergência, RF16).
 * Função pura para facilitar os testes; as regras vêm do contrato (`contactInputSchema`).
 */
import {
  contactInputSchema,
  normalizePhone,
  recipientInputSchema,
  type Channel,
  type ContactInput,
  type Recipient,
  type RecipientInput,
  type TriggerFilter,
} from '@elderwatch/shared';

export interface RecipientFormState {
  name: string;
  phone: string;
  relationship: string;
  /** '' = sem conta de acesso. */
  userId: string;
  channels: Channel[];
  delaySeconds: number;
  triggerFilter: TriggerFilter;
  useSchedule: boolean;
  scheduleStart: string;
  scheduleEnd: string;
  active: boolean;
  elderIds: string[];
}

export type RecipientFormErrors = Partial<Record<keyof RecipientFormState | 'form', string>>;

export const DELAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Na hora' },
  { value: 60, label: 'Após 1 min sem resposta' },
  { value: 120, label: 'Após 2 min sem resposta' },
  { value: 300, label: 'Após 5 min sem resposta' },
];

export function emptyRecipientForm(elderIds: string[]): RecipientFormState {
  return {
    name: '',
    phone: '',
    relationship: '',
    userId: '',
    channels: ['sms'],
    delaySeconds: 0,
    triggerFilter: 'all',
    useSchedule: false,
    scheduleStart: '08:00',
    scheduleEnd: '18:00',
    active: true,
    elderIds,
  };
}

export function recipientToForm(r: Recipient): RecipientFormState {
  return {
    name: r.name,
    phone: r.phone ?? '',
    relationship: r.relationship ?? '',
    userId: r.userId ?? '',
    channels: [...r.channels],
    delaySeconds: r.delaySeconds,
    triggerFilter: r.triggerFilter,
    useSchedule: r.scheduleStart !== null && r.scheduleEnd !== null,
    scheduleStart: r.scheduleStart ?? '08:00',
    scheduleEnd: r.scheduleEnd ?? '18:00',
    active: r.active,
    elderIds: [...r.elderIds],
  };
}

const FIELD_MESSAGES: Partial<Record<keyof RecipientFormState, string>> = {
  name: 'Informe o nome (pelo menos 2 letras).',
  phone: 'Telefone inválido. Use o DDD, por exemplo (34) 99999-0000.',
  relationship: 'Use no máximo 40 caracteres.',
  channels: 'Escolha pelo menos um canal.',
  scheduleStart: 'Informe um horário válido.',
  scheduleEnd: 'Informe um horário válido.',
  elderIds: 'Escolha pelo menos uma pessoa.',
};

/** Converte o formulário no corpo da API. Telefone vai normalizado para E.164 (+55…). */
export function formToContactInput(s: RecipientFormState): ContactInput {
  const phone = s.phone.trim();
  return {
    name: s.name.trim(),
    phone: phone ? normalizePhone(phone) : null,
    relationship: s.relationship.trim() || null,
    userId: s.userId || null,
    channels: s.channels,
    delaySeconds: s.delaySeconds,
    triggerFilter: s.triggerFilter,
    scheduleStart: s.useSchedule ? s.scheduleStart : null,
    scheduleEnd: s.useSchedule ? s.scheduleEnd : null,
    active: s.active,
  };
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: RecipientFormErrors };

function collect(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>, offset = 0): RecipientFormErrors {
  const errors: RecipientFormErrors = {};
  for (const issue of issues) {
    const key = String(issue.path[offset] ?? 'form') as keyof RecipientFormState | 'form';
    if (errors[key]) continue;
    // Mensagens próprias do contrato (em português) têm prioridade; as genéricas do Zod são trocadas.
    const custom = /[ãçéêíóôúà]|Informe|Escolha|exigem|Telefone|Use /i.test(issue.message);
    errors[key] = custom ? issue.message : (FIELD_MESSAGES[key as keyof RecipientFormState] ?? 'Confira este campo.');
  }
  return errors;
}

export function validateContact(s: RecipientFormState): ValidationResult<ContactInput> {
  const input = formToContactInput(s);
  if (s.phone.trim() && !/^\+?[\d\s().-]{8,20}$/.test(s.phone.trim())) {
    return { ok: false, errors: { phone: FIELD_MESSAGES.phone } };
  }
  const r = contactInputSchema.safeParse(input);
  return r.success ? { ok: true, value: r.data } : { ok: false, errors: collect(r.error.issues) };
}

export function validateRecipient(s: RecipientFormState): ValidationResult<RecipientInput> {
  const contact = validateContact(s);
  const elderErrors: RecipientFormErrors = s.elderIds.length === 0 ? { elderIds: FIELD_MESSAGES.elderIds } : {};
  if (!contact.ok) return { ok: false, errors: { ...contact.errors, ...elderErrors } };
  const r = recipientInputSchema.safeParse({ contact: contact.value, elderIds: s.elderIds });
  if (!r.success) return { ok: false, errors: { ...collect(r.error.issues), ...elderErrors } };
  return { ok: true, value: r.data };
}

/** Painel e celular exigem conta; sem conta, só SMS. */
export function availableChannels(s: Pick<RecipientFormState, 'userId'>): Channel[] {
  return s.userId ? ['panel', 'push', 'sms'] : ['sms'];
}
