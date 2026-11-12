/**
 * Notificações neste aparelho (Web Push, D06) e alarme sonoro do painel. No iPhone o push só
 * funciona com o painel instalado na tela de início; notificações da web não tocam no modo
 * silencioso — por isso existe o SMS como canal extra.
 */
import { useCallback, useEffect, useState } from 'react';
import { BellRing, Volume2 } from 'lucide-react';
import { usePushSubscribe, usePushTest, usePushUnsubscribe } from '../../../api/hooks';
import { Badge, type BadgeTone } from '../../../components/Badge/Badge';
import { Button } from '../../../components/Button/Button';
import { Card, CardHeader } from '../../../components/Card/Card';
import { FieldError, Switch } from '../../../components/Field/Field';
import { useToast } from '../../../components/Toast/Toast';
import { useSession } from '../../../layout/session';
import { getAlarm } from '../../../lib/alarm';
import { cx } from '../../../lib/cx';
import { forgetPushOwner, getCurrentSubscription, pushSupport, rememberPushOwner, subscribeToPush, unsubscribeFromPush } from '../../../lib/push';
import s from '../settings.module.css';

type PushState = 'loading' | 'server-off' | 'unsupported' | 'needs-install' | 'android-app' | 'denied' | 'on' | 'off';

export function pushStatusView(state: PushState): { label: string; tone: BadgeTone; text: string } {
  switch (state) {
    case 'on':
      return { label: 'Ativadas', tone: 'green', text: 'Os alertas chegam neste aparelho mesmo com o painel fechado.' };
    case 'off':
      return { label: 'Desativadas', tone: 'neutral', text: 'Ative para receber os alertas neste aparelho mesmo com o painel fechado.' };
    case 'denied':
      return {
        label: 'Bloqueadas no navegador',
        tone: 'neutral',
        text: 'O navegador bloqueou as notificações deste site. Libere nas configurações do navegador e volte aqui.',
      };
    case 'needs-install':
      return {
        label: 'Instale no iPhone',
        tone: 'neutral',
        text: 'No iPhone, o ElderWatch precisa estar na Tela de Início para receber notificações.',
      };
    case 'android-app':
      return {
        label: 'Pelo app',
        tone: 'green',
        text: 'Neste celular, quedas e SOS tocam pelo app ElderWatch, como despertador, mesmo no silencioso.',
      };
    case 'unsupported':
      return { label: 'Não disponível', tone: 'neutral', text: 'Este navegador não recebe notificações. Use o Chrome, o Edge, o Firefox ou o Safari atualizado.' };
    case 'server-off':
      return {
        label: 'Não configurado',
        tone: 'neutral',
        text: 'O servidor ainda não está configurado para enviar notificações ao celular. Os alertas continuam no painel e por SMS.',
      };
    default:
      return { label: 'Verificando…', tone: 'neutral', text: 'Conferindo as notificações deste aparelho.' };
  }
}

export function NotificationsSection() {
  return (
    <>
      <PushCard />
      <AlarmCard />
    </>
  );
}

function PushCard() {
  const { me } = useSession();
  const [state, setState] = useState<PushState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const subscribe = usePushSubscribe();
  const unsubscribe = usePushUnsubscribe();
  const test = usePushTest();
  const toast = useToast();

  const refresh = useCallback(async () => {
    const support = pushSupport();
    if (support === 'android-app') return setState(support);
    if (!me.pushPublicKey) return setState('server-off');
    if (support !== 'supported') return setState(support);
    if (Notification.permission === 'denied') return setState('denied');
    try {
      const sub = await getCurrentSubscription();
      setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
    } catch {
      setState('off');
    }
  }, [me.pushPublicKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = async () => {
    setError(null);
    setWorking(true);
    try {
      const body = await subscribeToPush(me.pushPublicKey!);
      try {
        await subscribe.mutateAsync(body);
      } catch (err) {
        // o servidor não guardou: desfaz a assinatura do navegador para a tela não dizer "Ativadas"
        await unsubscribeFromPush().catch(() => null);
        throw err;
      }
      rememberPushOwner(me.user.id);
      toast.show('Notificações ativadas neste aparelho.', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
      void refresh();
    }
  };

  const disable = async () => {
    setError(null);
    setWorking(true);
    try {
      const endpoint = await unsubscribeFromPush();
      forgetPushOwner();
      if (endpoint) await unsubscribe.mutateAsync(endpoint);
      toast.show('Notificações desativadas neste aparelho.', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
      void refresh();
    }
  };

  const view = pushStatusView(state);
  return (
    <Card className={s.card} aria-labelledby="ew-push">
      <CardHeader title="Notificações neste aparelho" titleId="ew-push" />
      <p className={s.lead}>
        Quando a pulseira detecta uma queda ou um pedido de socorro, o alerta chega como notificação, com vibração, e abre a tela de
        socorro ao tocar.
      </p>
      <div className={s.statusRow}>
        <span className={s.statusText}>
          <span className={s.statusTitle}>
            <Badge tone={view.tone}>{view.label}</Badge>
          </span>
          <span className={s.statusSub}>{view.text}</span>
        </span>
        <span className={s.rowEnd}>
          {state === 'off' && (
            <Button variant="primary" icon={<BellRing size={18} strokeWidth={1.75} />} onClick={() => void enable()} loading={working}>
              Ativar notificações
            </Button>
          )}
          {state === 'on' && (
            <>
              <Button
                onClick={() =>
                  test.mutate(undefined, {
                    onSuccess: () => toast.show('Notificação de teste enviada.', 'success'),
                    onError: (err) => setError(err.message),
                  })
                }
                loading={test.isPending}
              >
                Enviar teste
              </Button>
              <Button variant="danger" onClick={() => void disable()} loading={working}>
                Desativar
              </Button>
            </>
          )}
        </span>
      </div>
      {state === 'needs-install' && (
        <p className={s.hintBox}>
          No Safari, toque em <strong>Compartilhar</strong> › <strong>Adicionar à Tela de Início</strong>. Abra o ElderWatch pelo
          ícone novo e volte a esta tela para ativar.
        </p>
      )}
      <p className={cx(s.text, s.muted)}>
        Notificações da web não tocam com o celular no silencioso. Para quem precisa de um aviso que não dependa disso, cadastre
        também o SMS em Contatos de emergência.
      </p>
      {error && <FieldError>{error}</FieldError>}
    </Card>
  );
}

function AlarmCard() {
  const { alarm } = useSession();
  const [testing, setTesting] = useState(false);
  const toast = useToast();

  const testAlarm = () => {
    const ctl = getAlarm();
    ctl.unlock();
    setTesting(true);
    ctl.start();
    window.setTimeout(() => {
      ctl.stop();
      setTesting(false);
    }, 3400);
    toast.show('Tocando o alarme por 3 segundos.');
  };

  return (
    <Card className={s.card} aria-labelledby="ew-alarm">
      <CardHeader title="Alarme no painel" titleId="ew-alarm" />
      <p className={s.lead}>
        Com o painel aberto, um alarme toca enquanto houver alerta que ninguém abriu. A escolha vale só para este navegador.
      </p>
      <div className={s.statusRow}>
        <Switch
          label="Tocar alarme quando chegar um alerta"
          description={alarm.muted ? 'Desligado: o alerta aparece na tela e a aba pisca, sem som.' : 'Ligado.'}
          checked={!alarm.muted}
          onChange={(e) => alarm.setMuted(!e.target.checked)}
          className={s.grow}
        />
        <span className={s.rowEnd}>
          <Button
            icon={<Volume2 size={18} strokeWidth={1.75} />}
            onClick={testAlarm}
            disabled={alarm.muted || alarm.playing || testing}
            title={alarm.playing && !testing ? 'O alarme já está tocando por causa de um alerta.' : undefined}
          >
            {testing ? 'Tocando…' : 'Testar alarme'}
          </Button>
        </span>
      </div>
    </Card>
  );
}
