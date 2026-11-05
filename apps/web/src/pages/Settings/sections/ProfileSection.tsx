/** Seu perfil: nome e telefone (o e-mail é o login) e troca de senha. */
import { useState, type FormEvent } from 'react';
import { formatPhone, normalizePhone, passwordChangeSchema, profileUpdateSchema } from '@elderwatch/shared';
import { ApiError } from '../../../api/client';
import { useChangePassword, useUpdateProfile } from '../../../api/hooks';
import { Avatar } from '../../../components/Avatar/Avatar';
import { Badge } from '../../../components/Badge/Badge';
import { Button } from '../../../components/Button/Button';
import { Card, CardHeader } from '../../../components/Card/Card';
import { FieldError, TextField } from '../../../components/Field/Field';
import { useToast } from '../../../components/Toast/Toast';
import { useSession } from '../../../layout/session';
import s from '../settings.module.css';

export function ProfileSection() {
  return (
    <>
      <ProfileCard />
      <PasswordCard />
    </>
  );
}

function ProfileCard() {
  const { me } = useSession();
  const [name, setName] = useState(me.user.name);
  const [phone, setPhone] = useState(formatPhone(me.user.phone));
  const [errors, setErrors] = useState<{ name?: string; phone?: string; form?: string }>({});
  const update = useUpdateProfile();
  const toast = useToast();
  const dirty = name.trim() !== me.user.name || (phone.trim() ? normalizePhone(phone) : null) !== me.user.phone;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const phoneValue = phone.trim() ? phone.trim() : null;
    const r = profileUpdateSchema.safeParse({ name, phone: phoneValue });
    if (!r.success) {
      const next: typeof errors = {};
      for (const i of r.error.issues) {
        if (i.path[0] === 'name') next.name ??= 'Informe o nome (pelo menos 2 letras).';
        if (i.path[0] === 'phone') next.phone ??= 'Telefone inválido. Use o DDD, por exemplo (34) 99999-0000.';
      }
      setErrors(next);
      return;
    }
    update.mutate(
      { name: r.data.name, phone: r.data.phone ? normalizePhone(r.data.phone) : null },
      {
        onSuccess: () => toast.show('Perfil atualizado.', 'success'),
        onError: (err) => setErrors({ form: err.message }),
      },
    );
  };

  return (
    <Card className={s.card} aria-labelledby="ew-profile">
      <CardHeader title="Seu perfil" titleId="ew-profile" meta={me.user.role === 'admin' ? 'Administração' : 'Cuidador'} />
      <div className={s.row}>
        <Avatar initials={me.user.initials} size={40} />
        <span className={s.rowText}>
          <span className={s.rowName}>{me.user.name}</span>
          <span className={s.rowSub}>{me.user.email}</span>
        </span>
        <span className={s.rowEnd}>
          <Badge tone="green">{me.user.role === 'admin' ? 'Equipe' : 'Recebendo alertas'}</Badge>
        </span>
      </div>
      <form className={s.form} onSubmit={onSubmit} noValidate>
        <div className={s.grid2}>
          <TextField
            label="Nome"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((x) => ({ ...x, name: undefined }));
            }}
            error={errors.name}
            autoComplete="name"
          />
          <TextField
            label="Telefone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(34) 99999-0000"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setErrors((x) => ({ ...x, phone: undefined }));
            }}
            error={errors.phone}
            hint="Usado quando você também recebe alertas por SMS."
          />
        </div>
        <TextField label="E-mail" value={me.user.email} disabled hint="O e-mail é o seu login. Para mudar, fale com a equipe." />
        {errors.form && <FieldError>{errors.form}</FieldError>}
        <div className={s.actions}>
          <Button type="submit" variant="primary" disabled={!dirty} loading={update.isPending}>
            Salvar perfil
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string; form?: string }>({});
  const change = useChangePassword();
  const toast = useToast();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    const r = passwordChangeSchema.safeParse({ current, next });
    if (!r.success) {
      for (const i of r.error.issues) {
        if (i.path[0] === 'current') found.current ??= 'Informe a senha atual.';
        if (i.path[0] === 'next') found.next ??= 'Use pelo menos 8 caracteres.';
      }
    }
    if (next && confirm !== next) found.confirm = 'As senhas não conferem.';
    if (next && next === current) found.next = 'A nova senha precisa ser diferente da atual.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    change.mutate(
      { current, next },
      {
        onSuccess: () => {
          toast.show('Senha alterada.', 'success');
          setCurrent('');
          setNext('');
          setConfirm('');
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'wrong_password') setErrors({ current: err.message });
          else setErrors({ form: err.message });
        },
      },
    );
  };

  return (
    <Card className={s.card} aria-labelledby="ew-password">
      <CardHeader title="Senha" titleId="ew-password" meta="Pelo menos 8 caracteres" />
      <form className={s.form} onSubmit={onSubmit} noValidate>
        <div className={s.grid3}>
          <TextField
            label="Senha atual"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            error={errors.current}
          />
          <TextField label="Nova senha" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} />
          <TextField
            label="Confirmar a nova senha"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={errors.confirm}
          />
        </div>
        {errors.form && <FieldError>{errors.form}</FieldError>}
        <div className={s.actions}>
          <Button type="submit" variant="primary" disabled={!current || !next || !confirm} loading={change.isPending}>
            Trocar senha
          </Button>
        </div>
      </form>
    </Card>
  );
}
