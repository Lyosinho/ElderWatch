/**
 * Sessão do usuário: carrega `/api/me`, redireciona para /entrar quando a sessão termina e,
 * com sessão ativa, liga o tempo real (SSE), o alarme e os sinais na aba do navegador.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { alertTitle, type Me } from '@elderwatch/shared';
import { ApiError, api, setUnauthorizedHandler } from '../api/client';
import { useMe, usePeople } from '../api/hooks';
import { qk } from '../api/keys';
import { useConnectionState, useStream, type ConnectionState } from '../api/sse';
import { useDisplayedAlerts } from '../components/alert/useAlertPresence';
import { useAlarm, useAudioUnlock } from '../lib/alarm';
import { isAndroidApp } from '../lib/androidBridge';
import { useTabAttention } from '../lib/attention';
import { registerServiceWorker, resyncPushSubscription } from '../lib/push';

interface SessionValue {
  me: Me;
  connection: ConnectionState;
  disconnectedSince: number | null;
  alarm: ReturnType<typeof useAlarm>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession fora de <RequireAuth>');
  return v;
}

/** Usuário logado, ou null fora da área autenticada. */
export function useOptionalSession(): SessionValue | null {
  return useContext(SessionContext);
}

function loginPath(location: { pathname: string; search: string }): string {
  const next = location.pathname + location.search;
  return next && next !== '/' ? `/entrar?next=${encodeURIComponent(next)}` : '/entrar';
}

/** Quem chega sem sessão pelo endereço do site vê a apresentação; no app, e nas outras rotas, vai ao login. */
function visitorPath(location: { pathname: string; search: string }): string {
  if (location.pathname === '/' && !isAndroidApp()) return '/conheca';
  return loginPath(location);
}

/** Protege as rotas internas: sem sessão, vai para /entrar (preservando o destino) ou, na raiz, para /conheca. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const meQuery = useMe();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      // remove o usuário em cache: setQueryData(…, undefined) é ignorado pelo TanStack Query 5, e o
      // login, vendo o usuário antigo, mandava de volta para a rota protegida (laço sem fim)
      qc.removeQueries({ queryKey: qk.me });
      navigate(loginPath(window.location), { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate, qc]);

  if (meQuery.isPending) return <FullScreenLoading />;
  if (meQuery.isError) {
    const status = meQuery.error instanceof ApiError ? meQuery.error.status : 0;
    if (status === 401 || status === 403) return <Navigate to={visitorPath(location)} replace />;
    return <FullScreenError message={meQuery.error.message} onRetry={() => void meQuery.refetch()} />;
  }
  return <SessionRuntime me={meQuery.data}>{children}</SessionRuntime>;
}

function SessionRuntime({ me, children }: { me: Me; children: ReactNode }) {
  const qc = useQueryClient();
  // Ao perder o SSE, confere se a sessão ainda vale (um 401 aqui leva ao login).
  const onClosed = useCallback(() => {
    void api.get('/api/me').catch(() => undefined);
  }, []);
  const stream = useStream(qc, true, onClosed);
  const connection = useConnectionState(stream);
  useAudioUnlock();

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  // Reenvia a assinatura de push deste navegador (o servidor pode ter perdido, ex.: banco recriado).
  useEffect(() => {
    if (!me.pushPublicKey) return;
    resyncPushSubscription(me.user.id, (body) => api.post<void>('/api/push/subscriptions', body)).catch(() => undefined);
  }, [me.user.id, me.pushPublicKey]);

  const people = usePeople();
  const openAlerts = useMemo(
    () => (people.data?.people ?? []).flatMap((p) => (p.activeAlert && p.activeAlert.status === 'open' ? [p.activeAlert] : [])),
    [people.data],
  );
  // O alerta aparece na barra lateral em qualquer tela: já conta como exibido no painel (RN03).
  useDisplayedAlerts(openAlerts);
  // Toca enquanto existir alerta aberto que ninguém abriu nem assumiu.
  const unattended = openAlerts.some((a) => !a.firstSeen && !a.ack);
  const alarm = useAlarm(unattended);
  const first = openAlerts[0];
  useTabAttention(first ? alertTitle(first.elder.name, first.trigger) : null);

  const value = useMemo<SessionValue>(
    () => ({ me, connection, disconnectedSince: stream?.getDisconnectedSince() ?? null, alarm }),
    [me, connection, stream, alarm],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

function FullScreenLoading() {
  return (
    <div role="status" aria-live="polite" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ew-text-2)' }}>
      Carregando…
    </div>
  );
}

function FullScreenError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <p style={{ fontWeight: 600, marginBottom: 8 }}>Não foi possível abrir o painel.</p>
        <p style={{ color: 'var(--ew-text-2)', marginBottom: 16 }}>{message}</p>
        <button type="button" onClick={onRetry} style={{ padding: '10px 16px', borderRadius: 10, boxShadow: 'inset 0 0 0 1px var(--ew-border)', background: '#fff' }}>
          Tentar de novo
        </button>
      </div>
    </div>
  );
}
