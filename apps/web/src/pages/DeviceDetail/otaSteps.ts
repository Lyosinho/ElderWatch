/**
 * Trilha de etapas da atualização remota (UC04) em linguagem simples:
 * Pedida → Oferecida → Baixando → Instalada → Confirmada.
 * Falhas e reversões ficam em roxo (algo com a pulseira, DESIGN.md); laranja é só para alertas.
 */
import type { OtaJob } from '@elderwatch/shared';
import type { BadgeTone } from '../../components/Badge/Badge';

export type StepState = 'done' | 'current' | 'failed' | 'todo';
export type OtaStepKey = 'requested' | 'offered' | 'downloading' | 'installed' | 'confirmed';

export interface OtaStepView {
  key: OtaStepKey;
  label: string;
  state: StepState;
}

export interface OtaView {
  steps: OtaStepView[];
  title: string;
  detail: string;
  tone: 'progress' | 'success' | 'failure' | 'waiting' | 'neutral';
  finished: boolean;
}

const STEP_LABELS: Array<[OtaStepKey, string]> = [
  ['requested', 'Pedida'],
  ['offered', 'Oferecida'],
  ['downloading', 'Baixando'],
  ['installed', 'Instalada'],
  ['confirmed', 'Confirmada'],
];

/** Situações em que a pulseira ainda vai trabalhar no job. */
export const OTA_RUNNING = ['pending', 'offered', 'downloading', 'installing', 'rebooting', 'postponed'] as const;
/** Situações em que o administrador ainda pode cancelar (a pulseira não começou a gravar). */
export const OTA_CANCELLABLE = ['pending', 'offered', 'postponed'] as const;

export function isOtaRunning(job: OtaJob | null | undefined): boolean {
  return !!job && (OTA_RUNNING as readonly string[]).includes(job.status);
}

/** Motivo da falha/adiamento em português, sem jargão. */
export function otaErrorText(error: string | null, job: Pick<OtaJob, 'fromVersion' | 'release'>): string {
  const from = job.fromVersion ? `na versão ${job.fromVersion}` : 'na versão anterior';
  switch (error) {
    case 'sha256_mismatch':
      return `O arquivo chegou corrompido e foi descartado. A pulseira continua ${from}.`;
    case 'download_failed':
      return `O download não terminou. A pulseira continua ${from}.`;
    case 'image_invalid':
      return `A pulseira recusou o arquivo na verificação e continua ${from}.`;
    case 'write_failed':
      return `Não foi possível gravar a versão nova. A pulseira continua ${from}.`;
    case 'self_test_failed':
      return `A versão nova não confirmou a inicialização e a pulseira voltou para a ${job.fromVersion ?? 'versão anterior'}.`;
    case 'low_battery':
      return 'Adiada: a bateria está abaixo de 40%. A pulseira tenta de novo depois de carregar.';
    case 'alert_pending':
      return 'Adiada: há um alerta aberto. A atualização espera o alerta ser encerrado.';
    case 'timeout':
      return `A pulseira parou de responder durante a atualização. Ela continua ${from}.`;
    case 'release_retired':
      return 'A versão foi retirada antes de chegar à pulseira.';
    case null:
    case undefined:
    case '':
      return '';
    default:
      return `A atualização não foi concluída (${error}).`;
  }
}

/** Selo do resultado no histórico. */
export function otaResultBadge(job: Pick<OtaJob, 'status' | 'error'>): { label: string; tone: BadgeTone } {
  switch (job.status) {
    case 'succeeded':
      return { label: 'Confirmada', tone: 'green' };
    case 'rolled_back':
      return { label: 'Revertida', tone: 'purple' };
    case 'failed':
      return job.error === 'sha256_mismatch' || job.error === 'image_invalid'
        ? { label: 'Descartada', tone: 'purple' }
        : { label: 'Falhou', tone: 'purple' };
    case 'postponed':
      return { label: 'Adiada', tone: 'purple' };
    case 'cancelled':
      return { label: 'Cancelada', tone: 'neutral' };
    default:
      return { label: 'Em andamento', tone: 'neutral' };
  }
}

function build(reached: number, current: OtaStepKey | null, failedAt: OtaStepKey | null): OtaStepView[] {
  return STEP_LABELS.map(([key, label], i) => {
    let state: StepState = i < reached ? 'done' : 'todo';
    if (key === current) state = 'current';
    if (key === failedAt) state = 'failed';
    return { key, label, state };
  });
}

/** Etapa em que uma falha aconteceu, pelo motivo informado pela pulseira. */
function failedStep(error: string | null): OtaStepKey {
  if (error === 'write_failed') return 'installed';
  if (error === 'self_test_failed') return 'confirmed';
  return 'downloading';
}

const FAULT_NOTE = ' (teste com download corrompido)';

export function otaView(job: OtaJob): OtaView {
  const to = job.release.version;
  const fault = job.faultInjection === 'corrupt_download' ? FAULT_NOTE : '';
  switch (job.status) {
    case 'pending':
      return {
        steps: build(1, 'offered', null),
        title: `Aguardando a pulseira${fault}`,
        detail: `A versão ${to} vai ser oferecida na próxima comunicação, se a bateria estiver acima de 40% e não houver alerta aberto.`,
        tone: 'waiting',
        finished: false,
      };
    case 'offered':
      return {
        steps: build(2, 'downloading', null),
        title: `Oferecida à pulseira${fault}`,
        detail: `A pulseira recebeu a oferta da versão ${to} e deve começar o download em instantes.`,
        tone: 'progress',
        finished: false,
      };
    case 'downloading':
      return {
        steps: build(2, 'downloading', null),
        title: `Baixando a versão ${to}${fault}`,
        detail: 'A pulseira confere o arquivo enquanto baixa. Se ele chegar corrompido, é descartado.',
        tone: 'progress',
        finished: false,
      };
    case 'installing':
      return {
        steps: build(3, 'installed', null),
        title: `Instalando a versão ${to}`,
        detail: 'O arquivo foi verificado e está sendo gravado na outra área de memória.',
        tone: 'progress',
        finished: false,
      };
    case 'rebooting':
      return {
        steps: build(4, 'confirmed', null),
        title: 'Reiniciando na versão nova',
        detail: 'A versão nova precisa confirmar a inicialização em até 2 minutos; se não confirmar, a pulseira volta sozinha para a anterior.',
        tone: 'progress',
        finished: false,
      };
    case 'succeeded':
      return {
        steps: build(5, null, null),
        title: `Atualizada para a versão ${to}`,
        detail: 'A pulseira reiniciou, passou no autoteste e confirmou a versão nova.',
        tone: 'success',
        finished: true,
      };
    case 'rolled_back':
      return {
        steps: build(4, null, 'confirmed'),
        title: 'Voltou para a versão anterior',
        detail: otaErrorText(job.error ?? 'self_test_failed', job),
        tone: 'failure',
        finished: true,
      };
    case 'failed': {
      const at = failedStep(job.error);
      const reached = STEP_LABELS.findIndex(([k]) => k === at);
      return {
        steps: build(reached, null, at),
        title: job.error === 'sha256_mismatch' ? `Arquivo descartado${fault}` : `A atualização falhou${fault}`,
        detail: otaErrorText(job.error ?? 'download_failed', job),
        tone: 'failure',
        finished: true,
      };
    }
    case 'postponed':
      return {
        steps: build(2, 'downloading', null),
        title: 'Atualização adiada',
        detail: otaErrorText(job.error ?? 'low_battery', job),
        tone: 'waiting',
        finished: false,
      };
    case 'cancelled':
    default:
      return {
        steps: build(1, null, null),
        title: 'Atualização cancelada',
        detail: 'Ela foi cancelada antes de a pulseira começar a gravar a versão nova.',
        tone: 'neutral',
        finished: true,
      };
  }
}
