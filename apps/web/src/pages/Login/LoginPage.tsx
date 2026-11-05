/**
 * Entrada no painel (RF19). Duas colunas: à esquerda a pulseira (render da apresentação) com a
 * frase do slide 1; à direita o card de login. Depois de entrar, volta para `?next=`.
 */
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { loginRequestSchema } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useLogin, useMe } from '../../api/hooks';
import { Button } from '../../components/Button/Button';
import { FieldError, TextField } from '../../components/Field/Field';
import { LogoMark } from '../../components/Logo/Logo';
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

  if (me.data) return <Navigate to={next} replace />;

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
    <div className={styles.page}>
      <aside className={styles.visual} aria-label="ElderWatch">
        <div className={styles.brand}>
          <LogoMark size={29} color="var(--ew-text)" />
          <span>ElderWatch</span>
        </div>
        <p className={styles.tagline}>Uma pulseira que detecta quedas e avisa quem cuida.</p>
        <picture>
          <source srcSet="/login-pulseira.webp" type="image/webp" />
          <img
            src="/login-pulseira.jpg"
            alt="Pulseira ElderWatch: caixa cinza com o botão de SOS em laranja e entrada USB-C"
            className={styles.image}
            width={1200}
            height={1208}
          />
        </picture>
      </aside>

      <main className={styles.side}>
        <div className={styles.card}>
          <h1 className={styles.title}>Entrar</h1>
          <p className={styles.subtitle}>Acompanhe quem você cuida.</p>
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
          <p className={styles.note}>O ElderWatch é um recurso de apoio e não substitui avaliação médica.</p>
        </div>
      </main>
    </div>
  );
}
