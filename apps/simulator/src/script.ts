/**
 * Roteiros (`--script roteiro.json`): ações em horários relativos ao início, em segundos.
 *
 * {
 *   "description": "Queda sem cancelamento e pulseira sem rede depois",
 *   "steps": [
 *     { "at": 30, "action": "fall", "impactG": 3.8 },
 *     { "at": 120, "action": "move" },
 *     { "at": 180, "action": "offline" },
 *     { "at": 240, "action": "online" },
 *     { "at": 300, "action": "exit" }
 *   ]
 * }
 *
 * `device` escolhe a pulseira pelo número de série (padrão: a primeira; `*` = todas).
 */
import fs from 'node:fs';
import { z } from 'zod';
import type { VirtualBracelet } from './bracelet.js';

export const SCRIPT_ACTIONS = [
  'fall',
  'sos',
  'tap',
  'cancel',
  'move',
  'still',
  'wrist',
  'offline',
  'online',
  'battery',
  'charging',
  'telemetry',
  'exercise',
  'log',
  'exit',
] as const;
export type ScriptAction = (typeof SCRIPT_ACTIONS)[number];

export const scriptStepSchema = z.object({
  at: z.number().min(0),
  action: z.enum(SCRIPT_ACTIONS),
  device: z.string().optional(),
  value: z.union([z.number(), z.boolean(), z.string()]).optional(),
  impactG: z.number().min(0).max(16).optional(),
  holdMs: z.number().min(0).max(10_000).optional(),
  minutes: z.number().min(1).max(240).optional(),
  message: z.string().max(200).optional(),
});
export type ScriptStep = z.infer<typeof scriptStepSchema>;

export const scriptSchema = z.union([
  z.object({ description: z.string().optional(), steps: z.array(scriptStepSchema) }),
  z.array(scriptStepSchema).transform((steps) => ({ description: undefined as string | undefined, steps })),
]);
export type Script = { description?: string; steps: ScriptStep[] };

export function parseScript(raw: unknown): Script {
  const parsed = scriptSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`).join('; ');
    throw new Error(`Roteiro inválido: ${msg}`);
  }
  return { description: parsed.data.description, steps: [...parsed.data.steps].sort((a, b) => a.at - b.at) };
}

export function loadScript(file: string): Script {
  try {
    return parseScript(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(`Roteiro ${file} não é um JSON válido: ${err.message}`);
    throw err;
  }
}

/** Descrição curta de um passo, para o registro. */
export function describeStep(s: ScriptStep): string {
  switch (s.action) {
    case 'fall':
      return `queda${s.impactG ? ` (${s.impactG} g)` : ''}`;
    case 'sos':
      return `SOS${s.holdMs !== undefined ? ` segurando ${s.holdMs} ms` : ''}`;
    case 'tap':
    case 'cancel':
      return 'toque para cancelar';
    case 'move':
      return 'pessoa se mexe';
    case 'still':
      return 'pessoa fica parada';
    case 'wrist':
      return s.value === false ? 'tira a pulseira' : 'coloca a pulseira';
    case 'offline':
      return 'Wi-Fi desligado';
    case 'online':
      return 'Wi-Fi ligado';
    case 'battery':
      return `bateria em ${s.value}%`;
    case 'charging':
      return s.value === false ? 'tira do carregador' : 'coloca no carregador';
    case 'telemetry':
      return 'telemetria agora';
    case 'exercise':
      return `caminhada de ${s.minutes ?? s.value ?? 25} min`;
    case 'log':
      return `nota: ${s.message ?? s.value ?? ''}`;
    case 'exit':
      return 'fim do roteiro';
  }
}

/** Executa um passo nas pulseiras indicadas. */
export function applyStep(step: ScriptStep, targets: VirtualBracelet[]): void {
  for (const b of targets) {
    switch (step.action) {
      case 'fall':
        b.triggerFall({ impactG: step.impactG ?? (typeof step.value === 'number' ? step.value : undefined) });
        break;
      case 'sos':
        b.holdSos(step.holdMs);
        break;
      case 'tap':
      case 'cancel':
        b.tap();
        break;
      case 'move':
        b.setMoving(true);
        break;
      case 'still':
        b.setMoving(false);
        break;
      case 'wrist':
        b.setOnWrist(step.value !== false);
        break;
      case 'offline':
        b.setNetwork(step.value === false);
        break;
      case 'online':
        b.setNetwork(true);
        break;
      case 'battery':
        if (typeof step.value === 'number') b.setBattery(step.value);
        break;
      case 'charging':
        b.setCharging(step.value !== false);
        break;
      case 'telemetry':
        void b.sendTelemetryNow();
        break;
      case 'exercise':
        b.startExercise(step.minutes ?? (typeof step.value === 'number' ? step.value : 25));
        break;
      case 'log':
      case 'exit':
        break;
    }
  }
}

export interface ScriptRun {
  /** Resolve quando o último passo (ou `exit`) é executado. */
  done: Promise<'completed' | 'exit'>;
  cancel(): void;
}

/**
 * Agenda os passos do roteiro. `onStep` recebe cada passo executado (para o registro).
 * Os horários são em segundos reais desde o início.
 */
export function runScript(
  script: Script,
  bracelets: VirtualBracelet[],
  onStep: (step: ScriptStep, targets: VirtualBracelet[]) => void = () => {},
): ScriptRun {
  const timers: NodeJS.Timeout[] = [];
  let resolveDone!: (v: 'completed' | 'exit') => void;
  const done = new Promise<'completed' | 'exit'>((r) => (resolveDone = r));
  const bySerial = new Map(bracelets.map((b) => [b.serial, b]));
  let remaining = script.steps.length;
  if (remaining === 0) resolveDone('completed');
  for (const step of script.steps) {
    const targets =
      step.device === '*'
        ? bracelets
        : step.device
          ? [bySerial.get(step.device)].filter((b): b is VirtualBracelet => !!b)
          : bracelets.slice(0, 1);
    if (step.device && step.device !== '*' && targets.length === 0) {
      throw new Error(`Roteiro: pulseira ${step.device} não está em execução`);
    }
    timers.push(
      setTimeout(() => {
        onStep(step, targets);
        if (step.action === 'exit') {
          for (const t of timers) clearTimeout(t);
          resolveDone('exit');
          return;
        }
        applyStep(step, targets);
        remaining -= 1;
        if (remaining === 0) resolveDone('completed');
      }, step.at * 1000),
    );
  }
  return {
    done,
    cancel: () => {
      for (const t of timers) clearTimeout(t);
    },
  };
}
