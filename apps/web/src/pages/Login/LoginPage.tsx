/**
 * Entrada no painel (RF19): o formulário ao lado da casa da marca. Depois de entrar, volta para `?next=`.
 */
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { loginRequestSchema } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useLogin, useMe } from '../../api/hooks';
import { Button } from '../../components/Button/Button';
import { FieldError, TextField } from '../../components/Field/Field';
import { LogoMark } from '../../components/Logo/Logo';
import heroAltoAvif from '../../assets/casa/hero-alto-1152.avif';
import heroAltoWebp from '../../assets/casa/hero-alto-1152.webp';
import heroLargoAvif from '../../assets/casa/hero-largo-1600.avif';
import heroLargoWebp from '../../assets/casa/hero-largo-1600.webp';
import styles from './LoginPage.module.css';

export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/entrar')) return '/';
  // "\" vira "/" na interpretação de URLs ("/\site.com" = "//site.com", outro domínio) e
  // caracteres de controle não fazem parte de um caminho do painel.
  // eslint-disable-next-line no-control-regex -- a expressão existe justamente para rejeitar caracteres de controle
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return '/';
  return raw;
}

/** Mensagem de erro do login em linguagem simples. */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return err.code === 'invalid_credentials' ? err.message : 'E-mail ou senha incorretos.';
    if (err.status === 429) return err.message || 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
    if (err.status === 0) return 'Não foi possível falar com o servidor. Verifique a conexão e tente de novo.';
    if (err.status >= 500) return 'O servidor está com problemas agora. Tente de novo em instantes.';
    return err.message;
  }
  return 'Não foi possível entrar. Tente de novo.';
}

export default function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const me = useMe();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});

  // só volta para o painel com a sessão confirmada agora, não com um usuário antigo do cache
  if (me.data && !me.isError) return <Navigate to={next} replace />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const fieldErrors: typeof errors = {};
    if (!email.trim()) fieldErrors.email = 'Informe o seu e-mail.';
    else if (!loginRequestSchema.shape.email.safeParse(email.trim()).success) fieldErrors.email = 'Este e-mail não parece válido.';
    if (!password) fieldErrors.password = 'Informe a senha.';
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;
    login.mutate(
      { email: email.trim(), password },
      {
        onSuccess: () => navigate(next, { replace: true }),
        onError: (err) => setErrors({ form: loginErrorMessage(err) }),
      },
    );
  };

  return (
    <main className={styles.page}>
      <picture className={styles.art}>
        <source media="(max-width: 899px)" type="image/avif" srcSet={heroLargoAvif} />
        <source media="(max-width: 899px)" type="image/webp" srcSet={heroLargoWebp} />
        <source type="image/avif" srcSet={heroAltoAvif} />
        <img src={heroAltoWebp} alt="" />
      </picture>
      <div className={styles.content}>
        <div className={styles.brand}>
          <LogoMark size={28} color="var(--ew-text)" />
          <span>ElderWatch</span>
        </div>
        <h1 className={styles.title}>Entrar no ElderWatch</h1>
        <p className={styles.lead}>Para acompanhar quem você cuida e receber os alertas.</p>
        <div className={styles.card}>
          <form className={styles.form} onSubmit={onSubmit} noValidate>
            <TextField
              label="E-mail"
              type="email"
              autoComplete="username"
              inputMode="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((x) => ({ ...x, email: undefined, form: undefined }));
              }}
              error={errors.email}
              required
              autoFocus
            />
            <TextField
              label="Senha"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setErrors((x) => ({ ...x, password: undefined, form: undefined }));
              }}
              error={errors.password}
              required
            />
            {errors.form && <FieldError>{errors.form}</FieldError>}
            <Button type="submit" variant="primary" size="lg" block loading={login.isPending} className={styles.submit}>
              Entrar
            </Button>
          </form>
        </div>
        <nav className={styles.links} aria-label="Sobre o ElderWatch">
          <Link to="/conheca">Conheça o ElderWatch</Link>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
      </div>
    </main>
  );
}
