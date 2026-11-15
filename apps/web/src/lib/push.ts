/**
 * Notificações push (Web Push / PWA). O service worker fica em `/sw.js`.
 * No iPhone, o push só funciona com o painel instalado na tela de início (iOS 16.4+).
 */
import type { PushSubscriptionInput } from '@elderwatch/shared';
import { isAndroidApp } from './androidBridge';

export type PushSupport = 'supported' | 'unsupported' | 'needs-install' | 'android-app';

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported';
  // no app Android (apps/android) o painel roda num WebView e os alertas tocam pelo alarme nativo
  if (isAndroidApp()) return 'android-app';
  const hasApis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (hasApis) return 'supported';
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
  return isIos && !standalone ? 'needs-install' : 'unsupported';
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

/** Converte a chave pública VAPID (base64url) para o formato do PushManager. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Pede permissão e assina o push. Devolve o corpo para `POST /api/push/subscriptions`
 * ou lança um erro com mensagem em português.
 */
export async function subscribeToPush(vapidPublicKey: string): Promise<PushSubscriptionInput> {
  if (pushSupport() !== 'supported') throw new Error('Este navegador não recebe notificações.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('As notificações foram bloqueadas neste navegador.');
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await registerServiceWorker());
  if (!reg) throw new Error('Não foi possível preparar as notificações.');
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) }));
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('Assinatura de notificação inválida.');
  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent.slice(0, 300),
  };
}

export async function unsubscribeFromPush(): Promise<string | null> {
  const sub = await getCurrentSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}

// Conta que ativou o push neste navegador. Só ela tem a assinatura reenviada automaticamente.
const OWNER_KEY = 'ew-push-owner';

export function rememberPushOwner(userId: string): void {
  try {
    window.localStorage.setItem(OWNER_KEY, userId);
  } catch {
    /* armazenamento indisponível */
  }
}

export function forgetPushOwner(): void {
  try {
    window.localStorage.removeItem(OWNER_KEY);
  } catch {
    /* armazenamento indisponível */
  }
}

export function pushOwner(): string | null {
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

interface SubscriptionLike {
  endpoint: string;
  unsubscribe(): Promise<boolean>;
  toJSON(): PushSubscriptionJSON;
}

/**
 * Ao sair do painel: apaga a assinatura no servidor (ainda com a sessão válida) e no navegador,
 * para que este aparelho deixe de receber alertas — com nomes e dados de saúde — de uma conta
 * que não está mais nele (LGPD). Erros não impedem a saída.
 */
export async function dropPushSubscription(
  deleteOnServer: (endpoint: string) => Promise<unknown>,
  current: () => Promise<SubscriptionLike | null> = getCurrentSubscription,
): Promise<void> {
  try {
    const sub = await current();
    if (sub) {
      await deleteOnServer(sub.endpoint).catch(() => undefined);
      await sub.unsubscribe().catch(() => false);
    }
  } catch {
    /* navegador sem push */
  } finally {
    forgetPushOwner();
  }
}

/**
 * Reenvia ao servidor a assinatura que este navegador já tem (o servidor atualiza pelo endpoint).
 * Mantém o push funcionando se o banco for recriado — comum nas demonstrações — sem a pessoa
 * precisar desativar e ativar de novo. Só vale para a conta que ativou o push aqui.
 */
export async function resyncPushSubscription(
  userId: string,
  post: (body: PushSubscriptionInput) => Promise<unknown>,
  deps: {
    support?: () => PushSupport;
    permission?: () => NotificationPermission;
    current?: () => Promise<SubscriptionLike | null>;
    owner?: () => string | null;
  } = {},
): Promise<boolean> {
  const support = deps.support ?? pushSupport;
  if (support() !== 'supported') return false;
  const permission = deps.permission ?? (() => Notification.permission);
  if (permission() !== 'granted' || (deps.owner ?? pushOwner)() !== userId) return false;
  const sub = await (deps.current ?? getCurrentSubscription)();
  const json = sub?.toJSON();
  if (!json?.endpoint || !json.keys?.p256dh || !json.keys.auth) return false;
  await post({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent.slice(0, 300),
  });
  return true;
}
