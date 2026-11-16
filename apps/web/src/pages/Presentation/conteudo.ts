/** Textos da apresentação técnica (/apresentacao), os mesmos do PDF da aula. */

export interface Item {
  titulo: string;
  texto: string;
}

export const ARQ_SERVIDOR: Item[] = [
  { titulo: "nginx + Let's Encrypt", texto: 'HTTPS e HSTS na porta de entrada' },
  { titulo: 'API em Node.js 22 + Fastify 5', texto: 'regras, alertas, escalonamento e OTA' },
  { titulo: 'PostgreSQL 17', texto: 'pessoas, alertas, leituras e auditoria' },
];

export const ARQ_CLIENTES: Item[] = [
  { titulo: 'Painel web', texto: 'React em PWA, atualizado em tempo real por SSE' },
  { titulo: 'App Android', texto: 'alarme nativo que toca no modo silencioso' },
  { titulo: 'Navegadores e iPhone', texto: 'Web Push com chaves VAPID' },
];

export const STACK: (Item & { camada: string })[] = [
  {
    camada: 'Pulseira',
    titulo: 'Firmware em C++',
    texto: 'Arduino-ESP32 e PlatformIO, com tarefas no FreeRTOS',
  },
  { camada: 'Servidor', titulo: 'Node.js 22 + TypeScript', texto: 'Fastify 5, com validação Zod nas rotas' },
  { camada: 'Banco de dados', titulo: 'PostgreSQL 17', texto: 'Drizzle ORM e migrações versionadas' },
  {
    camada: 'Contrato',
    titulo: 'Pacote compartilhado',
    texto: 'Esquemas Zod do protocolo da pulseira e da API',
  },
  { camada: 'Painel', titulo: 'React 19 + Vite', texto: 'PWA instalável, atualizado em tempo real por SSE' },
  {
    camada: 'Celular',
    titulo: 'App Android em Kotlin',
    texto: 'Painel num WebView e serviço de alarme nativo',
  },
  {
    camada: 'Infraestrutura',
    titulo: 'Oracle Cloud, São Paulo',
    texto: "Ubuntu, nginx, Let's Encrypt e systemd",
  },
  {
    camada: 'Qualidade',
    titulo: '763 testes automatizados',
    texto: 'Vitest, Playwright e testes nativos do firmware',
  },
];

export const FASES_QUEDA: Item[] = [
  { titulo: 'Queda livre', texto: 'abaixo de 0,5 g por pelo menos 60 ms' },
  { titulo: 'Impacto', texto: 'acima de 2,5 g em até 1 s (3,5 g se não houve queda livre)' },
  { titulo: 'Imobilidade', texto: 'variação abaixo de 0,15 g por 4 s' },
];

export const CONTRA_ALARME_FALSO = [
  'A vibração do próprio motor não conta como movimento.',
  'Com o botão virado para baixo, o firmware ignora o toque do chão.',
  'Fora do pulso, a pulseira ignora o padrão de queda.',
];

export const ETAPAS_PPG = [
  'Tira a linha de base com médias móveis de 1,5 s',
  'Acha o período por autocorrelação, de 40 a 180 bpm',
  'A cada 5 s, junta as janelas dos últimos 30 s e mede a periodicidade',
  'Publica o batimento com qualidade ≥ 0,5; a oxigenação, com ≥ 0,8',
];

export const SEGURANCA: Item[] = [
  { titulo: 'Senhas', texto: 'scrypt com sal aleatório de 16 bytes. O banco guarda só o hash.' },
  {
    titulo: 'Sessão',
    texto: 'Token em cookie HttpOnly, Secure e SameSite; no banco, só o SHA-256. Cai após 7 dias sem uso.',
  },
  { titulo: 'Login', texto: 'Limite de tentativas por e-mail e por IP, contra força bruta.' },
  {
    titulo: 'Navegador',
    texto: 'Proteção contra CSRF, CSP restrita ao próprio domínio, HSTS e bloqueio de iframe.',
  },
  { titulo: 'Entrada de dados', texto: 'Esquemas Zod validam tipos e limites de cada pedido.' },
  {
    titulo: 'Pulseira e firmware',
    texto:
      'Token guardado como hash. O firmware confere o SHA-256 e volta à versão anterior se a nova falhar.',
  },
];

export const CRIPTO_CAMINHO = [
  "HTTPS com TLS, certificado Let's Encrypt e HSTS de 180 dias",
  'A pulseira confere o certificado do servidor com as autoridades gravadas no firmware',
  'Notificações push com conteúdo criptografado (Web Push, chaves VAPID)',
];

export const CRIPTO_GUARDADO = [
  'Senhas com scrypt; tokens de sessão e das pulseiras com SHA-256',
  'Disco do servidor criptografado pela Oracle Cloud (AES-256)',
  'Backup diário do banco, mantido por 14 dias',
];

export const LGPD: Item[] = [
  {
    titulo: 'Consentimento',
    texto:
      'A pulseira só ativa com o consentimento registrado: quem consentiu e quando. Revogar pausa a pulseira.',
  },
  {
    titulo: 'Mínimo necessário',
    texto: 'O sistema só grava batimentos, oxigenação e alertas com a pulseira ativa.',
  },
  {
    titulo: 'Direitos do titular',
    texto: 'Exportação dos dados (portabilidade) e exclusão definitiva, pelo próprio painel.',
  },
  {
    titulo: 'Prazos',
    texto:
      'Leituras: 90 dias. Telemetria: 30 dias. Alertas e auditoria: 12 meses. Uma rotina apaga o que vence a cada 6 h.',
  },
  {
    titulo: 'Transparência',
    texto:
      'Aviso público em /privacidade: o que guardamos, para quê, quem recebe, por quanto tempo e os direitos.',
  },
  {
    titulo: 'Auditoria',
    texto: 'Registra login, exportação, exclusão e acesso administrativo a dados de saúde, guardando só ids.',
  },
];
