/**
 * Formulário da pessoa acompanhada: dados de cuidado (cuidador e administrador) e, para o
 * administrador, identificação e cuidadores vinculados (RN04, RN08). Também o registro do
 * consentimento (LGPD), exigido para ativar a pulseira.
 */
import { useState, type FormEvent } from 'react';
import { consentInputSchema, formatDayMonth, g, type ElderFull } from '@elderwatch/shared';
import { useCreateElder, useRecordConsent, useUpdateElder, useUsers } from '../../../api/hooks';
import { Button } from '../../../components/Button/Button';
import { Checkbox, FieldError, RadioCards, TextArea, TextField } from '../../../components/Field/Field';
import { Modal } from '../../../components/Modal/Modal';
import { useToast } from '../../../components/Toast/Toast';
import { useSession } from '../../../layout/session';
import { cx } from '../../../lib/cx';
import {
  elderToForm,
  emptyElderForm,
  validateElderAdmin,
  validateElderCare,
  type ElderFormKey,
  type ElderFormState,
  type FormErrors,
} from '../forms';
import s from '../settings.module.css';

type ElderModalProps =
  | { open: boolean; mode: 'create'; onClose: () => void; elder?: undefined; isAdmin?: true; onConsent?: undefined; onRevokeConsent?: undefined }
  | { open: boolean; mode: 'edit'; elder: ElderFull; isAdmin: boolean; onClose: () => void; onConsent: () => void; onRevokeConsent: () => void };

export function ElderModal(props: ElderModalProps) {
  const { open, mode, onClose } = props;
  const { me } = useSession();
  const isAdmin = mode === 'create' || props.isAdmin;
  const [form, setForm] = useState<ElderFormState>(() => (props.elder ? elderToForm(props.elder) : emptyElderForm()));
  const [errors, setErrors] = useState<FormErrors<ElderFormKey>>({});
  const create = useCreateElder();
  const update = useUpdateElder(props.elder?.id ?? '');
  const users = useUsers({ enabled: isAdmin && me.user.role === 'admin' });
  const toast = useToast();
  const busy = create.isPending || update.isPending;
  const caregivers = (users.data ?? []).filter((u) => u.role === 'caregiver' && u.active);

  const set = <K extends ElderFormKey>(key: K, value: ElderFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (mode === 'create') {
      const v = validateElderAdmin(form);
      if (!v.ok) return setErrors(v.errors);
      create.mutate(v.value, {
        onSuccess: (d) => {
          toast.show(`${d.elder.name} ${g(d.elder.pronoun, 'adicionada', 'adicionado')} ao painel.`, 'success');
          onClose();
        },
        onError: (err) => setErrors({ form: err.message }),
      });
      return;
    }
    const v = isAdmin ? validateElderAdmin(form) : validateElderCare(form);
    if (!v.ok) return setErrors(v.errors);
    update.mutate(v.value, {
      onSuccess: () => {
        toast.show('Dados salvos.', 'success');
        onClose();
      },
      onError: (err) => setErrors({ form: err.message }),
    });
  };

  const field = (key: Exclude<ElderFormKey, 'pronoun' | 'caregiverIds'>, label: string, extra: Record<string, unknown> = {}) => (
    <TextField label={label} value={form[key]} onChange={(e) => set(key, e.target.value)} error={errors[key]} {...extra} />
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      width={640}
      title={mode === 'create' ? 'Adicionar pessoa' : `Dados de ${props.elder.name}`}
      description={
        mode === 'create'
          ? 'Depois de salvar, registre o consentimento, cadastre os contatos e vincule a pulseira.'
          : 'Estes dados aparecem para quem atende um alerta.'
      }
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="ew-elder-form" loading={busy}>
            {mode === 'create' ? 'Adicionar' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id="ew-elder-form" className={cx(s.form, s.modalForm)} onSubmit={onSubmit} noValidate>
        {isAdmin && (
          <fieldset className={s.group}>
            <legend className={s.legend}>Identificação</legend>
            <div className={s.grid2}>
              {field('name', 'Nome completo', { autoComplete: 'off', 'data-autofocus': true })}
              {field('shortName', 'Como é chamada', { placeholder: 'Ex.: Maria', hint: 'Usado nos textos: “a Maria não cancelou”.' })}
            </div>
            <div className={s.grid2}>
              {field('birthDate', 'Data de nascimento', { type: 'date' })}
              <RadioCards
                name="pronoun"
                legend="Tratamento nos textos"
                value={form.pronoun}
                onChange={(v) => set('pronoun', v)}
                options={[
                  { value: 'ela', label: 'Ela' },
                  { value: 'ele', label: 'Ele' },
                ]}
              />
            </div>
            {me.user.role === 'admin' && (
              <div className={s.group}>
                <p className={s.smallLegend}>Cuidadores vinculados</p>
                {caregivers.length === 0 ? (
                  <p className={cx(s.lead, s.leadTight)}>Nenhum cuidador cadastrado. Crie as contas em Ajustes › Usuários.</p>
                ) : (
                  <div className={s.checks}>
                    {caregivers.map((u) => (
                      <Checkbox
                        key={u.id}
                        label={u.name}
                        description={u.email}
                        checked={form.caregiverIds.includes(u.id)}
                        onChange={(e) =>
                          set('caregiverIds', e.target.checked ? [...form.caregiverIds, u.id] : form.caregiverIds.filter((x) => x !== u.id))
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </fieldset>
        )}

        <fieldset className={s.group}>
          <legend className={s.legend}>Casa e contato</legend>
          <div className={s.grid2}>
            {field('phone', 'Telefone da pessoa', { type: 'tel', inputMode: 'tel', placeholder: '(34) 99999-0000', hint: 'Usado no botão “Ligar para…”.' })}
            {field('livingSituation', 'Com quem mora', { placeholder: 'Ex.: mora sozinha' })}
          </div>
          {field('addressLine', 'Endereço', { placeholder: 'Rua Olegário Maciel, 412' })}
          <div className={s.grid2}>
            {field('district', 'Bairro')}
            {field('city', 'Cidade')}
          </div>
          <TextArea
            label="Como entrar na casa"
            placeholder="Ex.: Chave reserva com a vizinha, Dona Célia, casa 418"
            value={form.accessNotes}
            onChange={(e) => set('accessNotes', e.target.value)}
            error={errors.accessNotes}
            rows={2}
            maxLength={200}
          />
          <div className={s.grid2}>
            {field('accessNotesShort', 'Versão curta para o celular', { placeholder: 'Chave com a Dona Célia, casa 418', maxLength: 60 })}
            {field('homeWifiSsid', 'Wi-Fi da casa', { placeholder: 'Nome da rede', hint: 'Na rede da casa, o alerta mostra “Em casa”.' })}
          </div>
        </fieldset>

        <fieldset className={s.group}>
          <legend className={s.legend}>Faixa normal</legend>
          <p className={cx(s.lead, s.leadTight)}>
            Só para desenhar a “faixa normal dela” nos gráficos. O ElderWatch não faz diagnóstico (RN09).
          </p>
          <div className={s.grid3}>
            {field('hrNormalMin', 'Batimentos, mínimo (bpm)', { inputMode: 'numeric' })}
            {field('hrNormalMax', 'Batimentos, máximo (bpm)', { inputMode: 'numeric' })}
            {field('spo2NormalMin', 'Oxigenação mínima (%)', { inputMode: 'numeric' })}
          </div>
        </fieldset>

        {mode === 'edit' && (
          <div className={s.consent}>
            <p className={s.consentText}>
              {props.elder.consentAt
                ? `Consentimento registrado${props.elder.consentBy ? ` por ${props.elder.consentBy}` : ''} em ${formatDayMonth(props.elder.consentAt)}.`
                : 'Sem consentimento registrado. A pulseira só é ativada depois dele (LGPD).'}
            </p>
            {props.elder.consentAt ? (
              <Button size="sm" onClick={props.onRevokeConsent}>
                Revogar
              </Button>
            ) : (
              <Button size="sm" onClick={props.onConsent}>
                Registrar consentimento
              </Button>
            )}
          </div>
        )}
        {errors.form && <FieldError>{errors.form}</FieldError>}
      </form>
    </Modal>
  );
}

interface ConsentModalProps {
  open: boolean;
  elderId: string;
  elderName: string;
  onClose: () => void;
}

/** Registro do consentimento do idoso ou do responsável para coletar dados de saúde (LGPD). */
export function ConsentModal({ open, elderId, elderName, onClose }: ConsentModalProps) {
  const [givenBy, setGivenBy] = useState('');
  const [notes, setNotes] = useState('');
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<{ givenBy?: string; agree?: string; form?: string }>({});
  const record = useRecordConsent(elderId);
  const toast = useToast();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const r = consentInputSchema.safeParse({ givenBy, notes: notes.trim() || undefined });
    if (!r.success) next.givenBy = 'Informe quem deu o consentimento (a própria pessoa ou o responsável).';
    if (!agree) next.agree = 'Confirme que a pessoa foi informada.';
    setErrors(next);
    if (Object.keys(next).length > 0 || !r.success) return;
    record.mutate(r.data, {
      onSuccess: () => {
        toast.show('Consentimento registrado.', 'success');
        onClose();
      },
      onError: (err) => setErrors({ form: err.message }),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!record.isPending}
      width={560}
      title={`Consentimento de ${elderName}`}
      description="Batimentos e oxigenação são dados de saúde (LGPD). A coleta só começa com o consentimento da pessoa ou do responsável."
      footer={
        <>
          <Button onClick={onClose} disabled={record.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="ew-consent-form" loading={record.isPending}>
            Registrar
          </Button>
        </>
      }
    >
      <form id="ew-consent-form" className={cx(s.form, s.modalForm)} onSubmit={onSubmit} noValidate>
        <ul className={cx(s.bullets, s.leadTight)}>
          <li>O que é coletado: quedas, pedidos de socorro, batimentos, oxigenação e o estado da pulseira.</li>
          <li>Para quê: avisar quem cuida numa emergência. Não é diagnóstico.</li>
          <li>Por quanto tempo: leituras de saúde por 90 dias; alertas encerrados por 12 meses.</li>
          <li>Quem vê: os cuidadores vinculados e a equipe do ElderWatch.</li>
          <li>Pode ser revogado quando a pessoa quiser: a pulseira para de monitorar na hora.</li>
          <li>
            <a href="/privacidade" target="_blank" rel="noopener" className={s.inlineLink}>
              Aviso de privacidade completo
            </a>
          </li>
        </ul>
        <TextField
          label="Quem consentiu"
          placeholder="Ex.: a própria Maria, ou Ana Souza (filha e responsável)"
          value={givenBy}
          onChange={(e) => {
            setGivenBy(e.target.value);
            setErrors((x) => ({ ...x, givenBy: undefined }));
          }}
          error={errors.givenBy}
          data-autofocus
        />
        <TextArea label="Observações (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={300} />
        <Checkbox
          label="A pessoa (ou o responsável) foi informada e concordou com a coleta."
          checked={agree}
          onChange={(e) => {
            setAgree(e.target.checked);
            setErrors((x) => ({ ...x, agree: undefined }));
          }}
        />
        {errors.agree && <FieldError>{errors.agree}</FieldError>}
        {errors.form && <FieldError>{errors.form}</FieldError>}
      </form>
    </Modal>
  );
}
