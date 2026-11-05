/**
 * Gera um par de chaves VAPID para o Web Push:
 *   pnpm --filter @elderwatch/api vapid
 * Copie as linhas impressas para o arquivo .env do servidor.
 */
import webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();
console.log('# Chaves do Web Push (guarde a privada em segredo)');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:equipe@elderwatch.app');
