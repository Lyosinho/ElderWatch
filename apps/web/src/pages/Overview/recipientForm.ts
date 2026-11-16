/**
 * Estado e validação do formulário "Quem recebe os alertas" (contatos de emergência, RF16).
 * Função pura para facilitar os testes; as regras vêm do contrato (`contactInputSchema`).
 */
import {
  contactInputSchema,
  recipientInputSchema,
  type Channel,
  type ContactInput,
  type Recipient,
  type RecipientInput,
  type TriggerFilter,
} from '@elderwatch/shared';

export interface RecipientFormState {
  name: string;
  relationship: string;
  /** '' = conta ainda não escolhida. */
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

/** O SMS está fora do painel por enquanto (D24): quem recebe precisa de uma conta. */
export const PANEL_CHANNELS = ['panel', 'push'] as const satisfies readonly Channel[];

export const CHANNEL_LABELS: Record<(typeof PANEL_CHANNELS)[number], { label: string; description: string }> = {
  panel: { label: 'Painel', description: 'O alerta aparece na tela do painel, com alarme.' },
  push: { label: 'Celular', description: 'Notificação no celular com o painel instalado.' },
};

/** Um contato antigo por SMS abre só com os canais do painel; salvar pede pelo menos um. */
export function panelChannels(channels: readonly Channel[]): Channel[] {
  return channels.filter((c) => c !== 'sms');
}

/** Escolher a conta preenche o nome, se ele ainda estiver vazio. */
export function withAccount(s: RecipientFormState, userId: string, users: ReadonlyArray<{ id: string; name: string }>): RecipientFormState {
  const user = users.find((u) => u.id === userId);
  if (!user || s.name.trim()) return { ...s, userId };
  return { ...s, userId, name: user.name };
}

export const DELAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Na hora' },
  { value: 60, label: 'Após 1 min sem resposta' },
  { value: 120, label: 'Após 2 min sem resposta' },
  { value: 300, label: 'Após 5 min sem resposta' },
];

export function emptyRecipientForm(elderIds: string[]): RecipientFormState {
  return {
    name: '',
    relationship: '',
    userId: '',
    channels: [...PANEL_CHANNELS],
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
    relationship: r.relationship ?? '',
    userId: r.userId ?? '',
    channels: panelChannels(r.channels),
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
  userId: 'Escolha a conta de quem vai receber os alertas.',
  relationship: 'Use no máximo 40 caracteres.',
  channels: 'Escolha pelo menos um canal.',
  scheduleStart: 'Informe um horário válido.',
  scheduleEnd: 'Informe um horário válido.',
  elderIds: 'Escolha pelo menos uma pessoa.',
};

/** Converte o formulário no corpo da API. */
export function formToContactInput(s: RecipientFormState): ContactInput {
  return {
    name: s.name.trim(),
    phone: null,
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
  if (!s.userId) return { ok: false, errors: { userId: FIELD_MESSAGES.userId } };
  const r = contactInputSchema.safeParse(formToContactInput(s));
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

/** Dica na linha do contato ligado à conta de um administrador, para quem não é (D26). */
export const ADMIN_ONLY_CONTACT = 'Só a administração altera este contato.';
