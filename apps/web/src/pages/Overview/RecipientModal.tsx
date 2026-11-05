/** Formulário de contato de emergência: adicionar, editar ou remover (RF16, RN05). */
import { useState, type FormEvent } from 'react';
import { type Channel, type OverviewPerson, type Recipient, type TriggerFilter } from '@elderwatch/shared';
import { useCreateRecipient, useDeleteRecipient, useUpdateRecipient, useUserOptions } from '../../api/hooks';
import { Button } from '../../components/Button/Button';
import { Checkbox, FieldError, RadioCards, SelectField, Switch, TextField } from '../../components/Field/Field';
import { Modal } from '../../components/Modal/Modal';
import { useToast } from '../../components/Toast/Toast';
import {
  availableChannels,
  DELAY_OPTIONS,
  emptyRecipientForm,
  recipientToForm,
  validateContact,
  validateRecipient,
  type RecipientFormErrors,
  type RecipientFormState,
} from './recipientForm';
import styles from './RecipientModal.module.css';

interface RecipientModalProps {
  open: boolean;
  /** null = novo contato. */
  recipient: Recipient | null;
  people: OverviewPerson[];
  onClose: () => void;
}

const CHANNEL_LABELS: Record<Channel, { label: string; description: string }> = {
  panel: { label: 'Painel', description: 'O alerta aparece na tela do painel, com alarme.' },
  push: { label: 'Celular', description: 'Notificação no celular com o painel instalado.' },
  sms: { label: 'SMS', description: 'Mensagem de texto, para quem não usa o painel.' },
};

const TRIGGER_OPTIONS: Array<{ value: TriggerFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'falls_only', label: 'Só quedas' },
  { value: 'sos_only', label: 'Só SOS' },
];

export function RecipientModal({ open, recipient, people, onClose }: RecipientModalProps) {
  const editing = recipient !== null;
  const [form, setForm] = useState<RecipientFormState>(() =>
    recipient ? recipientToForm(recipient) : emptyRecipientForm(people.map((p) => p.elder.id)),
  );
  const [errors, setErrors] = useState<RecipientFormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const users = useUserOptions();
  const create = useCreateRecipient();
  const update = useUpdateRecipient();
  const remove = useDeleteRecipient();
  const toast = useToast();
  const busy = create.isPending || update.isPending || remove.isPending;

  const set = <K extends keyof RecipientFormState>(key: K, value: RecipientFormState[K]) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'userId') {
        const allowed = availableChannels(next);
        next.channels = next.channels.filter((c) => allowed.includes(c));
        if (next.channels.length === 0) next.channels = value ? ['panel', 'push'] : ['sms'];
      }
      return next;
    });
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  const toggleChannel = (c: Channel, on: boolean) =>
    set('channels', on ? [...form.channels, c] : form.channels.filter((x) => x !== c));

  const toggleElder = (id: string, on: boolean) =>
    set('elderIds', on ? [...form.elderIds, id] : form.elderIds.filter((x) => x !== id));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (editing) {
      const v = validateContact(form);
      if (!v.ok) return setErrors(v.errors);
      update.mutate(
        { key: recipient.key, body: v.value },
        {
          onSuccess: () => {
            toast.show('Contato atualizado.', 'success');
            onClose();
          },
          onError: (err) => setErrors({ form: err.message }),
        },
      );
    } else {
      const v = validateRecipient(form);
      if (!v.ok) return setErrors(v.errors);
      create.mutate(v.value, {
        onSuccess: () => {
          toast.show('Contato adicionado.', 'success');
          onClose();
        },
        onError: (err) => setErrors({ form: err.message }),
      });
    }
  };

  const onDelete = () => {
    if (!recipient) return;
    remove.mutate(recipient.key, {
      onSuccess: () => {
        toast.show('Contato removido.', 'success');
        onClose();
      },
      onError: (err) => {
        setConfirmDelete(false);
        setErrors({ form: err.message });
      },
    });
  };

  const allowed = availableChannels(form);
  const userOptions = [
    { value: '', label: 'Sem conta (só SMS)' },
    ...(users.data ?? []).map((u) => ({ value: u.id, label: u.name })),
  ];
  const peopleNames = people.filter((p) => form.elderIds.includes(p.elder.id)).map((p) => p.elder.shortName);

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title={editing ? `Editar ${recipient.name}` : 'Adicionar quem recebe os alertas'}
      description={
        editing
          ? `Recebe os alertas de ${peopleNames.join(', ').replace(/, ([^,]*)$/, ' e $1') || 'ninguém'}.`
          : 'Quem você cadastrar aqui é avisado quando a pulseira detectar uma queda ou um pedido de socorro.'
      }
      width={560}
      footer={
        confirmDelete ? (
          <div className={styles.confirm}>
            <p>Remover {recipient?.name}? Deixa de receber os alertas de todas as pessoas.</p>
            <div className={styles.confirmActions}>
              <Button onClick={() => setConfirmDelete(false)} disabled={busy}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={onDelete} loading={remove.isPending}>
                Remover
              </Button>
            </div>
          </div>
        ) : (
          <>
            {editing && (
              <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy} className={styles.deleteButton}>
                Remover
              </Button>
            )}
            <Button onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="ew-recipient-form" loading={create.isPending || update.isPending}>
              {editing ? 'Salvar' : 'Adicionar'}
            </Button>
          </>
        )
      }
    >
      <form id="ew-recipient-form" className={styles.form} onSubmit={onSubmit} noValidate>
        <div className={styles.grid2}>
          <TextField
            label="Nome"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            error={errors.name}
            autoComplete="name"
            data-autofocus
          />
          <TextField
            label="Relação"
            hint="Ex.: filha, vizinha, médica"
            value={form.relationship}
            onChange={(e) => set('relationship', e.target.value)}
            error={errors.relationship}
          />
        </div>
        <div className={styles.grid2}>
          <TextField
            label="Telefone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(34) 99999-0000"
            value={form.phone}
            onChange={(e) => set('phone', e.target.value)}
            error={errors.phone}
          />
          <SelectField
            label="Conta de acesso ao painel"
            value={form.userId}
            onChange={(e) => set('userId', e.target.value)}
            options={userOptions}
            error={errors.userId}
          />
        </div>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Como avisar</legend>
          <div className={styles.checks}>
            {(['panel', 'push', 'sms'] as const).map((c) => (
              <Checkbox
                key={c}
                label={CHANNEL_LABELS[c].label}
                description={allowed.includes(c) ? CHANNEL_LABELS[c].description : 'Precisa de uma conta de acesso.'}
                checked={form.channels.includes(c)}
                disabled={!allowed.includes(c)}
                onChange={(e) => toggleChannel(c, e.target.checked)}
              />
            ))}
          </div>
          {errors.channels && <FieldError>{errors.channels}</FieldError>}
        </fieldset>

        <SelectField
          label="Quando avisar"
          value={String(form.delaySeconds)}
          onChange={(e) => set('delaySeconds', Number(e.target.value))}
          options={DELAY_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
          hint="Com atraso, o contato só é avisado se ninguém disser que está a caminho."
        />

        <RadioCards
          name="trigger"
          legend="Quais alertas"
          value={form.triggerFilter}
          onChange={(v) => set('triggerFilter', v)}
          options={TRIGGER_OPTIONS}
        />

        <div className={styles.group}>
          <Switch
            label="Avisar só em um horário"
            description="Fora dele, este contato não é chamado."
            checked={form.useSchedule}
            onChange={(e) => set('useSchedule', e.target.checked)}
          />
          {form.useSchedule && (
            <div className={styles.grid2}>
              <TextField
                label="Das"
                type="time"
                value={form.scheduleStart}
                onChange={(e) => set('scheduleStart', e.target.value)}
                error={errors.scheduleStart}
              />
              <TextField
                label="Às"
                type="time"
                value={form.scheduleEnd}
                onChange={(e) => set('scheduleEnd', e.target.value)}
                error={errors.scheduleEnd}
              />
            </div>
          )}
        </div>

        {!editing && people.length > 0 && (
          <fieldset className={styles.group}>
            <legend className={styles.legend}>Recebe os alertas de</legend>
            <div className={styles.checks}>
              {people.map((p) => (
                <Checkbox
                  key={p.elder.id}
                  label={p.elder.name}
                  checked={form.elderIds.includes(p.elder.id)}
                  onChange={(e) => toggleElder(p.elder.id, e.target.checked)}
                />
              ))}
            </div>
            {errors.elderIds && <FieldError>{errors.elderIds}</FieldError>}
          </fieldset>
        )}

        <Switch
          label="Recebendo alertas"
          description="Desligue para pausar este contato sem apagá-lo."
          checked={form.active}
          onChange={(e) => set('active', e.target.checked)}
        />

        {errors.form && <FieldError>{errors.form}</FieldError>}
      </form>
    </Modal>
  );
}
