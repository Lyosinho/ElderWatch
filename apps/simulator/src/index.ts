/**
 * Biblioteca do simulador de pulseira do ElderWatch. Use em testes ponta a ponta:
 *
 *   import { VirtualBracelet } from '@elderwatch/simulator';
 *   const b = new VirtualBracelet({ api: 'http://localhost:3000', token, dataDir: null, speed: 60, fastWindow: true });
 *   await b.start();
 *   b.triggerFall();
 *   const { alertId } = await b.waitFor<{ alertId: string | null }>('alert-registered');
 */
export { VirtualBracelet, serialFromToken, newEventId, validateImage, phaseLabel } from './bracelet.js';
export type { BraceletOptions, BraceletSnapshot, BufferedReading, OtaFailMode, Partition } from './bracelet.js';
export { AlertStateMachine, realTimers } from './alert-machine.js';
export type { AlertPhase, AlertWindow, AlertMachineCallbacks, AlertMachineOptions, Timers } from './alert-machine.js';
export { DeviceApiClient, DeviceApiError, sha256Hex } from './api-client.js';
export type { FetchLike } from './api-client.js';
export { DeviceClock } from './clock.js';
export { EventQueue, BACKOFF_SECONDS, backoffDelayMs, MAX_BATCH } from './event-queue.js';
export { VIBRATION_PATTERNS, describeVibration } from './haptics.js';
export type { VibrationPattern } from './haptics.js';
export { formatEntry, formatJson, memorySink, silentSink } from './log.js';
export type { LogEntry, LogSink, LogKind, LogLevel } from './log.js';
export { BatteryModel, PhysiologyModel, WifiModel, pctToMv } from './models.js';
export { createRng, seedFrom } from './random.js';
export { loadDevicesFile, upsertDevicesFile, devicesFileSchema, deviceEntrySchema } from './devices-file.js';
export type { DevicesFile, DeviceEntry } from './devices-file.js';
export { parseScript, loadScript, runScript, applyStep, describeStep, SCRIPT_ACTIONS } from './script.js';
export type { Script, ScriptStep } from './script.js';
export { provisionDevice, PanelSession, ProvisionError } from './provision.js';
export type { ProvisionOptions, ProvisionResult } from './provision.js';
export {
  createPresentationBracelets,
  presentationAction,
  schedulePresentationBeats,
  PRESENTATION_CAST,
  MARIA_FALL,
} from './scenario.js';
export { formatStatus, TerminalUi } from './terminal.js';
