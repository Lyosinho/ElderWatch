/**
 * Usuários (administrador): contas de acesso ao painel, papel (cuidador ou administrador) e as
 * pessoas que cada cuidador acompanha (RN08). Desativar não apaga o histórico.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { formatAgo, formatPhone, initials, type UserSummary } from '@elderwatch/shared';
import { ApiError } from '../../../api/client';
import { useCreateUser, useDeleteUser, usePeople, useUpdateUser, useUsers } from '../../../api/hooks';
import { useNow } from '../../../api/clock';
import { Avatar } from '../../../components/Avatar/Avatar';
import { Badge } from '../../../components/Badge/Badge';
import { Button } from '../../../components/Button/Button';
import { Card, CardHeader } from '../../../components/Card/Card';
import { EmptyState } from '../../../components/EmptyState/EmptyState';
import { Checkbox, FieldError, RadioCards, Switch, TextField } from '../../../components/Field/Field';
import { Modal } from '../../../components/Modal/Modal';
import { Skeleton } from '../../../components/Skeleton/Skeleton';
import { useToast } from '../../../components/Toast/Toast';
import { DataTable, type DataColumn } from '../../../components/admin/DataTable';
import { useSession } from '../../../layout/session';
import { cx } from '../../../lib/cx';
import {
  emptyUserForm,
  userToForm,
  validateUserCreate,
  validateUserUpdate,
  type FormErrors,
  type UserFormKey,
  type UserFormState,
} from '../forms';
import s from '../settings.module.css';

const joinNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;

export function UsersSection() {
  const { me } = useSession();
  const users = useUsers();
  const people = usePeople();
  const now = useNow(30_000);
  const [editing, setEditing] = useState<UserSummary | 'new' | null>(null);
  const names = useMemo(() => new Map((people.data?.people ?? []).map((p) => [p.elder.id, p.elder.shortName])), [people.data]);

  if (me.user.role !== 'admin') return null;
  const list = [...(users.data ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR'));

  const columns: Array<DataColumn<UserSummary>> = [
    {
      key: 'name',
      header: 'Nome',
      width: 'minmax(0, 300fr)',
      primary: true,
      cell: (u) => (
        <span className={s.userCell}>
          <Avatar initials={initials(u.name)} size={36} />
          <span className={s.rowText}>
            <span className={s.rowName}>
              {u.name}
              {u.id === me.user.id && <span className={s.me}>, você</span>}
            </span>
            <span className={s.rowSub}>{u.email}</span>
          </span>
        </span>
      ),
    },
    { key: 'role', header: 'Papel', width: 'minmax(0, 120fr)', mobileLabel: 'Papel', cell: (u) => (u.role === 'admin' ? 'Administração' : 'Cuidador') },
    {
      key: 'people',
      header: 'Pessoas',
      width: 'minmax(0, 170fr)',
      mobileLabel: 'Pessoas',
      cell: (u) =>
        u.role === 'admin' ? (
          <span className={s.muted}>Todas</span>
        ) : u.elderIds.length === 0 ? (
          <span className={s.muted}>Nenhuma</span>
        ) : (
          joinNames(u.elderIds.map((id) => names.get(id) ?? '…'))
        ),
    },
    {
      key: 'last',
      header: 'Último acesso',
      width: 'minmax(0, 116fr)',
      mobileLabel: 'Último acesso',
      cell: (u) => <span className={s.muted}>{u.lastLoginAt ? formatAgo(now - Date.parse(u.lastLoginAt)) : 'Nunca entrou'}</span>,
    },
    {
      key: 'status',
      header: 'Situação',
      width: 'minmax(0, 132fr)',
      mobileLabel: 'Situação',
      cell: (u) => <Badge tone={u.active ? 'green' : 'neutral'}>{u.active ? 'Ativa' : 'Desativada'}</Badge>,
    },
  ];

  return (
    <Card className={s.card} aria-labelledby="ew-users">
      <CardHeader
        title="Usuários"
        titleId="ew-users"
        action={
          <Button icon={<UserPlus size={18} strokeWidth={1.75} />} onClick={() => setEditing('new')}>
            Adicionar usuário
          </Button>
        }
      />
      <p className={s.lead}>Cuidadores só veem as pessoas vinculadas a eles (RN08). Administradores veem tudo e gerenciam pulseiras e firmware.</p>
      {users.isPending && (
        <div className={s.skeletonList}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={36} />
          ))}
        </div>
      )}
      {users.isError && <FieldError>Não foi possível carregar os usuários. {users.error.message}</FieldError>}
      {users.data && list.length === 0 && <EmptyState title="Nenhum usuário">Crie a primeira conta de cuidador.</EmptyState>}
      {list.length > 0 && (
        <DataTable
          ariaLabel="Usuários"
          columns={columns}
          rows={list}
          rowKey={(u) => u.id}
          onRowClick={(u) => setEditing(u)}
          rowLabel={(u) => `Editar ${u.name}`}
          muted={(u) => !u.active}
          listBelow={660}
        />
      )}
      {editing && <UserModal open user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function UserModal({ open, user, onClose }: { open: boolean; user: UserSummary | null; onClose: () => void }) {
  const { me } = useSession();
  const people = usePeople();
  const [form, setForm] = useState<UserFormState>(() => (user ? userToForm(user) : emptyUserForm()));
  const [errors, setErrors] = useState<FormErrors<UserFormKey>>({});
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const create = useCreateUser();
  const update = useUpdateUser();
  const deactivate = useDeleteUser();
  const toast = useToast();
  const busy = create.isPending || update.isPending || deactivate.isPending;
  const self = user?.id === me.user.id;

  const set = <K extends UserFormKey>(key: K, value: UserFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  const serverError = (err: Error) => {
    if (err instanceof ApiError && err.code === 'email_exists') setErrors({ email: err.message });
    else setErrors({ form: err.message });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      const v = validateUserCreate(form);
      if (!v.ok) return setErrors(v.errors);
      create.mutate(v.value, {
        onSuccess: (u) => {
          toast.show(`Conta de ${u.name} criada. Passe a senha para a pessoa por um canal seguro.`, 'success');
          onClose();
        },
        onError: serverError,
      });
      return;
    }
    const v = validateUserUpdate(form, user);
    if (!v.ok) return setErrors(v.errors);
    if (Object.keys(v.value).length === 0) return onClose();
    update.mutate(
      { id: user.id, body: v.value },
      {
        onSuccess: () => {
          toast.show('Usuário atualizado.', 'success');
          onClose();
        },
        onError: serverError,
      },
    );
  };

  const elders = people.data?.people ?? [];
  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      width={600}
      title={user ? `Editar ${user.name}` : 'Adicionar usuário'}
      description={user ? user.email : 'A pessoa entra no painel com este e-mail e a senha que você definir.'}
      footer={
        confirmDeactivate ? (
          <div className={s.confirmBox}>
            <p className={s.confirmText}>
              Desativar a conta de {user?.name}? Ela deixa de entrar no painel e de receber alertas pelo painel e pelo celular.
            </p>
            <div className={s.confirmActions}>
              <Button onClick={() => setConfirmDeactivate(false)} disabled={busy}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                loading={deactivate.isPending}
                onClick={() =>
                  user &&
                  deactivate.mutate(user.id, {
                    onSuccess: () => {
                      toast.show(`Conta de ${user.name} desativada.`, 'success');
                      onClose();
                    },
                    onError: (err) => {
                      setConfirmDeactivate(false);
                      serverError(err);
                    },
                  })
                }
              >
                Desativar
              </Button>
            </div>
          </div>
        ) : (
          <>
            {user?.active && !self && (
              <Button variant="danger" onClick={() => setConfirmDeactivate(true)} disabled={busy} className={s.pushLeft}>
                Desativar conta
              </Button>
            )}
            <Button onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="ew-user-form" loading={create.isPending || update.isPending}>
              {user ? 'Salvar' : 'Criar conta'}
            </Button>
          </>
        )
      }
    >
      <form id="ew-user-form" className={cx(s.form, s.modalForm)} onSubmit={onSubmit} noValidate>
        <div className={s.grid2}>
          <TextField label="Nome" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} autoComplete="off" data-autofocus />
          <TextField
            label="E-mail"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            error={errors.email}
          />
        </div>
        <div className={s.grid2}>
          <TextField
            label="Telefone (opcional)"
            type="tel"
            inputMode="tel"
            placeholder="(34) 99999-0000"
            value={form.phone}
            onChange={(e) => set('phone', e.target.value)}
            error={errors.phone}
          />
          <TextField
            label={user ? 'Nova senha (opcional)' : 'Senha inicial'}
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => set('password', e.target.value)}
            error={errors.password}
            hint={user ? 'Deixe em branco para manter a atual.' : 'Pelo menos 8 caracteres.'}
          />
        </div>
        <RadioCards
          name="user-role"
          legend="Papel"
          value={form.role}
          onChange={(v) => set('role', v)}
          options={[
            { value: 'caregiver', label: 'Cuidador', description: 'Acompanha as pessoas vinculadas e recebe alertas.', disabled: self && user?.role === 'admin' },
            { value: 'admin', label: 'Administração', description: 'Pulseiras, firmware, usuários e todas as pessoas.' },
          ]}
        />
        {form.role === 'caregiver' && (
          <fieldset className={s.group}>
            <legend className={s.smallLegend}>Pessoas que acompanha</legend>
            {elders.length === 0 ? (
              <p className={cx(s.lead, s.leadTight)}>Nenhuma pessoa cadastrada ainda.</p>
            ) : (
              <div className={s.checks}>
                {elders.map((p) => (
                  <Checkbox
                    key={p.elder.id}
                    label={p.elder.name}
                    checked={form.elderIds.includes(p.elder.id)}
                    onChange={(e) => set('elderIds', e.target.checked ? [...form.elderIds, p.elder.id] : form.elderIds.filter((x) => x !== p.elder.id))}
                  />
                ))}
              </div>
            )}
          </fieldset>
        )}
        {user && !user.active && (
          <Switch label="Reativar a conta" description="A pessoa volta a entrar no painel." checked={form.active} onChange={(e) => set('active', e.target.checked)} />
        )}
        {user?.phone && <p className={s.lead}>Telefone atual: {formatPhone(user.phone)}</p>}
        {errors.form && <FieldError>{errors.form}</FieldError>}
      </form>
    </Modal>
  );
}
