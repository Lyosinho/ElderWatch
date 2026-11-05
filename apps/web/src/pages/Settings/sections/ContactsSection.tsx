/**
 * Contatos de emergência por pessoa (RF16, RN05): quem é avisado, por qual canal, em quanto
 * tempo e para quais alertas. O formulário reaproveita as regras de "Quem recebe os alertas".
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { describeContact, initials, type Channel, type Contact, type TriggerFilter } from '@elderwatch/shared';
import { useContacts, useCreateContact, useDeleteContact, usePeople, useUpdateContact, useUserOptions } from '../../../api/hooks';
import { Avatar } from '../../../components/Avatar/Avatar';
import { Badge } from '../../../components/Badge/Badge';
import { Button } from '../../../components/Button/Button';
import { Card, CardHeader } from '../../../components/Card/Card';
import { Checkbox, FieldError, RadioCards, SelectField, Switch, TextField } from '../../../components/Field/Field';
import { EmptyState } from '../../../components/EmptyState/EmptyState';
import { Modal } from '../../../components/Modal/Modal';
import { Skeleton } from '../../../components/Skeleton/Skeleton';
import { useToast } from '../../../components/Toast/Toast';
import {
  availableChannels,
  DELAY_OPTIONS,
  emptyRecipientForm,
  validateContact,
  type RecipientFormErrors,
  type RecipientFormState,
} from '../../Overview/recipientForm';
import { cx } from '../../../lib/cx';
import { contactToForm } from '../forms';
import s from '../settings.module.css';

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

export function ContactsSection() {
  const people = usePeople();
  const list = people.data?.people ?? [];
  const firstElderId = people.data?.people[0]?.elder.id;
  const [elderId, setElderId] = useState<string>('');
  useEffect(() => {
    if (!elderId && firstElderId) setElderId(firstElderId);
  }, [elderId, firstElderId]);
  const person = list.find((p) => p.elder.id === elderId);
  const contacts = useContacts(elderId || undefined);
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);

  if (people.data && list.length === 0) {
    return (
      <Card className={s.card}>
        <EmptyState title="Ninguém acompanhado ainda">Os contatos de emergência são cadastrados para cada pessoa acompanhada.</EmptyState>
      </Card>
    );
  }

  const items = contacts.data ?? [];
  const active = items.filter((c) => c.active).length;
  return (
    <Card className={s.card} aria-labelledby="ew-contacts">
      <CardHeader
        title={person ? `Contatos de ${person.elder.shortName}` : 'Contatos de emergência'}
        titleId="ew-contacts"
        action={
          <Button icon={<Plus size={18} strokeWidth={1.75} />} onClick={() => setEditing('new')} disabled={!person}>
            Adicionar contato
          </Button>
        }
      />
      <div className={s.selectorRow}>
        <SelectField
          label="Pessoa"
          className={s.selector}
          value={elderId}
          onChange={(e) => setElderId(e.target.value)}
          options={list.map((p) => ({ value: p.elder.id, label: p.elder.name }))}
        />
      </div>
      <p className={cx(s.lead, s.leadSpaced)}>
        {active === 0 && items.length > 0
          ? 'Todos os contatos estão pausados: ninguém seria avisado. A pulseira só fica ativa com pelo menos um contato ativo (RN05).'
          : 'A pulseira só fica ativa com pelo menos um contato ativo (RN05). Quem tem atraso só é chamado se ninguém disser que está a caminho.'}
      </p>
      {contacts.isPending && elderId && (
        <div className={s.skeletonList}>
          {[0, 1].map((i) => (
            <Skeleton key={i} height={36} />
          ))}
        </div>
      )}
      {contacts.data && items.length === 0 && (
        <EmptyState title="Nenhum contato cadastrado">Cadastre quem deve ser avisado quando a pulseira detectar uma queda ou um pedido de socorro.</EmptyState>
      )}
      {items.length > 0 && (
        <ul className={s.list}>
          {[...items]
            .sort((a, b) => a.position - b.position)
            .map((c) => (
              <li key={c.id}>
                <button type="button" className={s.rowButton} onClick={() => setEditing(c)} aria-label={`Editar ${c.name}`}>
                  <Avatar initials={initials(c.name)} size={36} />
                  <span className={s.rowText}>
                    <span className={s.rowName}>
                      {c.name}
                      {c.isMe && <span className={s.me}>, você</span>}
                    </span>
                    <span className={s.rowSub}>
                      {describeContact(c)}
                      {c.relationship ? ` · ${c.relationship}` : ''}
                    </span>
                  </span>
                  <span className={s.rowEnd}>
                    <Badge tone={c.active ? 'green' : 'neutral'}>{c.active ? 'Ativa' : 'Pausada'}</Badge>
                  </span>
                </button>
              </li>
            ))}
        </ul>
      )}
      {editing && person && (
        <ContactModal
          open
          elderId={person.elder.id}
          elderName={person.elder.shortName}
          contact={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

interface ContactModalProps {
  open: boolean;
  elderId: string;
  elderName: string;
  contact: Contact | null;
  onClose: () => void;
}

function ContactModal({ open, elderId, elderName, contact, onClose }: ContactModalProps) {
  const editing = contact !== null;
  const [form, setForm] = useState<RecipientFormState>(() => (contact ? contactToForm(contact) : emptyRecipientForm([elderId])));
  const [errors, setErrors] = useState<RecipientFormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const users = useUserOptions();
  const create = useCreateContact(elderId);
  const update = useUpdateContact();
  const remove = useDeleteContact();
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

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const v = validateContact(form);
    if (!v.ok) return setErrors(v.errors);
    const done = (text: string) => {
      toast.show(text, 'success');
      onClose();
    };
    if (contact) {
      update.mutate({ id: contact.id, body: v.value }, { onSuccess: () => done('Contato atualizado.'), onError: (err) => setErrors({ form: err.message }) });
    } else {
      create.mutate(v.value, { onSuccess: () => done('Contato adicionado.'), onError: (err) => setErrors({ form: err.message }) });
    }
  };

  const onDelete = () => {
    if (!contact) return;
    remove.mutate(
      { id: contact.id, elderId },
      {
        onSuccess: () => {
          toast.show('Contato removido.', 'success');
          onClose();
        },
        onError: (err) => {
          setConfirmDelete(false);
          setErrors({ form: err.message });
        },
      },
    );
  };

  const allowed = availableChannels(form);
  const userOptions = [{ value: '', label: 'Sem conta (só SMS)' }, ...(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))];

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      width={560}
      title={editing ? `Editar ${contact.name}` : `Adicionar contato de ${elderName}`}
      description={editing ? `Recebe os alertas de ${elderName}.` : `Quem você cadastrar aqui é avisado quando a pulseira de ${elderName} detectar uma queda ou um pedido de socorro.`}
      footer={
        confirmDelete ? (
          <div className={s.confirmBox}>
            <p className={s.confirmText}>
              Remover {contact?.name}? Deixa de receber os alertas de {elderName}.
            </p>
            <div className={s.confirmActions}>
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
              <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy} className={s.pushLeft}>
                Remover
              </Button>
            )}
            <Button onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="ew-contact-form" loading={create.isPending || update.isPending}>
              {editing ? 'Salvar' : 'Adicionar'}
            </Button>
          </>
        )
      }
    >
      <form id="ew-contact-form" className={cx(s.form, s.modalForm)} onSubmit={onSubmit} noValidate>
        <div className={s.grid2}>
          <TextField label="Nome" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} autoComplete="name" data-autofocus />
          <TextField
            label="Relação"
            hint="Ex.: filha, vizinha, médica"
            value={form.relationship}
            onChange={(e) => set('relationship', e.target.value)}
            error={errors.relationship}
          />
        </div>
        <div className={s.grid2}>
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
          <SelectField label="Conta de acesso ao painel" value={form.userId} onChange={(e) => set('userId', e.target.value)} options={userOptions} error={errors.userId} />
        </div>
        <fieldset className={s.group}>
          <legend className={s.smallLegend}>Como avisar</legend>
          <div className={cx(s.checks, s.oneColumn)}>
            {(['panel', 'push', 'sms'] as const).map((c) => (
              <Checkbox
                key={c}
                label={CHANNEL_LABELS[c].label}
                description={allowed.includes(c) ? CHANNEL_LABELS[c].description : 'Precisa de uma conta de acesso.'}
                checked={form.channels.includes(c)}
                disabled={!allowed.includes(c)}
                onChange={(e) => set('channels', e.target.checked ? [...form.channels, c] : form.channels.filter((x) => x !== c))}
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
        <RadioCards name="contact-trigger" legend="Quais alertas" value={form.triggerFilter} onChange={(v) => set('triggerFilter', v)} options={TRIGGER_OPTIONS} />
        <div className={s.group}>
          <Switch
            label="Avisar só em um horário"
            description="Fora dele, este contato não é chamado."
            checked={form.useSchedule}
            onChange={(e) => set('useSchedule', e.target.checked)}
          />
          {form.useSchedule && (
            <div className={s.grid2}>
              <TextField label="Das" type="time" value={form.scheduleStart} onChange={(e) => set('scheduleStart', e.target.value)} error={errors.scheduleStart} />
              <TextField label="Às" type="time" value={form.scheduleEnd} onChange={(e) => set('scheduleEnd', e.target.value)} error={errors.scheduleEnd} />
            </div>
          )}
        </div>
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
