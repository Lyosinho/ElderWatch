/**
 * Pessoas, contas, contatos e pulseiras do cenário dos slides (docs/CENARIO_SLIDES.md).
 * Dados fictícios.
 */
import { createHash } from 'node:crypto';
import type { Channel, Pronoun, Role, TriggerFilter } from '@elderwatch/shared';

export const DEMO_PASSWORD = 'elderwatch';

export const SEED_USERS = {
  ana: { name: 'Ana Souza', email: 'ana@elderwatch.app', phone: '+5534999011122', role: 'caregiver' as Role },
  pedro: { name: 'Pedro Souza', email: 'pedro@elderwatch.app', phone: '+5534999023344', role: 'caregiver' as Role },
  equipe: { name: 'Equipe ElderWatch', email: 'equipe@elderwatch.app', phone: null, role: 'admin' as Role },
} as const;
export type SeedUserKey = keyof typeof SEED_USERS;

export interface SeedElder {
  key: 'maria' | 'jose' | 'helena';
  name: string;
  shortName: string;
  pronoun: Pronoun;
  birthDate: string;
  livingSituation: string;
  phone: string;
  addressLine: string;
  district: string;
  city: string;
  accessNotes: string;
  accessNotesShort: string;
  homeWifiSsid: string;
  serial: string;
  /** Segundo do minuto em que a pulseira manda telemetria (dá "há 12 s", "há 9 s", "há 21 s" às 14:30). */
  phaseS: number;
  hrBase: number;
  spo2Base: number;
}

export const SEED_ELDERS: SeedElder[] = [
  {
    key: 'maria',
    name: 'Maria Aparecida',
    shortName: 'Maria',
    pronoun: 'ela',
    birthDate: '1948-03-10',
    livingSituation: 'mora sozinha',
    phone: '+5534998112040',
    addressLine: 'Rua Olegário Maciel, 412',
    district: 'Centro',
    city: 'Patos de Minas',
    accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418',
    accessNotesShort: 'Chave com a Dona Célia, casa 418',
    homeWifiSsid: 'Souza_Casa',
    serial: 'EW-0001',
    phaseS: 48,
    hrBase: 74,
    spo2Base: 97,
  },
  {
    key: 'jose',
    name: 'José Carlos',
    shortName: 'José',
    pronoun: 'ele',
    birthDate: '1944-05-02',
    livingSituation: 'mora com a esposa',
    phone: '+5534997335120',
    addressLine: 'Rua Major Gote, 1080',
    district: 'Centro',
    city: 'Patos de Minas',
    accessNotes: 'A esposa, Dona Lurdes, costuma estar em casa; chave reserva com a filha',
    accessNotesShort: 'Esposa em casa, Dona Lurdes',
    homeWifiSsid: 'Carlos_2G',
    serial: 'EW-0002',
    phaseS: 51,
    hrBase: 69,
    spo2Base: 96,
  },
  {
    key: 'helena',
    name: 'Helena Ferreira',
    shortName: 'Helena',
    pronoun: 'ela',
    birthDate: '1952-07-18',
    livingSituation: 'mora com o neto',
    phone: '+5534996527781',
    addressLine: 'Avenida Getúlio Vargas, 255',
    district: 'Brasil',
    city: 'Patos de Minas',
    accessNotes: 'O neto, Lucas, tem a chave; portaria no térreo',
    accessNotesShort: 'Chave com o neto, Lucas',
    homeWifiSsid: 'Ferreira_Net',
    serial: 'EW-0003',
    phaseS: 39,
    hrBase: 72,
    spo2Base: 98,
  },
];

export interface SeedContact {
  user: SeedUserKey | null;
  name: string;
  phone: string;
  relationship: string;
  channels: Channel[];
  delaySeconds: number;
  triggerFilter: TriggerFilter;
}

export const SEED_CONTACTS: SeedContact[] = [
  { user: 'ana', name: 'Ana Souza', phone: '+5534999011122', relationship: 'família', channels: ['panel', 'push'], delaySeconds: 0, triggerFilter: 'all' },
  { user: 'pedro', name: 'Pedro Souza', phone: '+5534999023344', relationship: 'família', channels: ['push'], delaySeconds: 60, triggerFilter: 'all' },
  { user: null, name: 'Dra. Lúcia Mendes', phone: '+5534999035566', relationship: 'médica', channels: ['sms'], delaySeconds: 0, triggerFilter: 'falls_only' },
];

/**
 * Segredo determinístico do token das pulseiras de DEMONSTRAÇÃO (para o simulador funcionar sem
 * configuração). Pulseiras reais recebem um segredo aleatório gerado no cadastro.
 */
export function demoDeviceSecret(serial: string): string {
  return createHash('sha256').update(`elderwatch-demo:${serial}`).digest('base64url');
}

export function demoDeviceToken(serial: string): string {
  return `ewd.${serial}.${demoDeviceSecret(serial)}`;
}

/** Id de evento (32 hex) determinístico. */
export function eventId(name: string): string {
  return createHash('sha256').update(`event:${name}`).digest('hex').slice(0, 32);
}

/**
 * Binário de firmware de DEMONSTRAÇÃO: passa na validação do servidor (cabeçalho ESP32-C3 e
 * marca de versão), mas não é uma imagem gravável. Serve para listar versões no painel.
 */
export function demoFirmwareBinary(version: string, size = 16_384): Buffer {
  const b = Buffer.alloc(size, 0xff);
  b[0] = 0xe9; // magic
  b[1] = 3; // segmentos
  b[2] = 2; // modo SPI
  b[3] = 0x1f; // velocidade/tamanho
  b.writeUInt32LE(0x40380080, 4); // endereço de entrada
  b[8] = 0xee; // pino WP
  b.writeUInt16LE(0x0005, 12); // chip id: ESP32-C3
  Buffer.from(`ELDERWATCH_FW_VERSION=${version}\0`, 'latin1').copy(b, 256);
  Buffer.from('ElderWatch firmware de demonstração (não gravável)', 'utf8').copy(b, 320);
  return b;
}
