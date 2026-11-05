/**
 * Atualização remota (RF09, RF10, RF18, UC04): situação da atualização atual em etapas, envio
 * de uma versão (com a opção de corromper o download para o teste de aceite) e histórico.
 * O envio fica bloqueado com explicação quando há alerta aberto (RN06) ou bateria < 40% (RNF09).
 */
import { useMemo, useState, type FormEvent } from 'react';
import { DEFAULTS, formatDayMonthTime, type AlertSummary, type DeviceDetail, type FirmwareRelease, type OtaJob } from '@elderwatch/shared';
import { useCancelOta, useRequestOta } from '../../api/hooks';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { Checkbox, FieldError, SelectField } from '../../components/Field/Field';
import { useToast } from '../../components/Toast/Toast';
import { DataTable, type DataColumn } from '../../components/admin/DataTable';
import { cx } from '../../lib/cx';
import { compareVersions } from '../Devices/deviceText';
import { isOtaRunning, OTA_CANCELLABLE, otaErrorText, otaResultBadge, otaView } from './otaSteps';
import { StepTracker } from './StepTracker';
import styles from './DeviceDetail.module.css';

interface OtaCardProps {
  device: DeviceDetail;
  /** Alerta aberto desta pulseira (bloqueia a atualização, RN06). */
  openAlert: AlertSummary | null;
  /** Versões de firmware (só administradores). */
  releases?: FirmwareRelease[];
  isAdmin: boolean;
  className?: string;
}

/** Motivo para não enviar agora (ou null se pode enviar). */
export function otaBlockReason(
  device: Pick<DeviceDetail, 'batteryPct' | 'fwVersion' | 'activeOtaJob'>,
  openAlert: AlertSummary | null,
  release: Pick<FirmwareRelease, 'version'> | null,
  faultInjection: boolean,
): string | null {
  if (openAlert) {
    return 'Há um alerta aberto desta pulseira. A atualização só pode começar depois que ele for encerrado (RN06).';
  }
  if (isOtaRunning(device.activeOtaJob)) return 'Já existe uma atualização em andamento para esta pulseira.';
  if (device.batteryPct !== null && device.batteryPct < DEFAULTS.otaMinBatteryPct) {
    return `A bateria está em ${device.batteryPct}%. A atualização só começa com ${DEFAULTS.otaMinBatteryPct}% ou mais (RNF09): coloque a pulseira para carregar.`;
  }
  if (!release) return 'Nenhuma versão disponível. Envie uma em Versões de firmware.';
  if (release.version === device.fwVersion && !faultInjection) return `A pulseira já está na versão ${release.version}.`;
  return null;
}

function jobDetail(job: OtaJob): string {
  if (job.status === 'succeeded') return job.finishedAt ? `Confirmada em ${formatDayMonthTime(job.finishedAt)}.` : 'Confirmada.';
  if (job.status === 'cancelled') return 'Cancelada antes de começar.';
  if (job.error) return otaErrorText(job.error, job);
  return otaView(job).title + '.';
}

export function OtaCard({ device, openAlert, releases, isAdmin, className }: OtaCardProps) {
  const jobs = useMemo(() => [...device.otaJobs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [device.otaJobs]);
  const current = device.activeOtaJob ?? jobs[0] ?? null;
  const view = current ? otaView(current) : null;

  const options = useMemo(
    () => (releases ?? []).filter((r) => r.status !== 'retired').sort((a, b) => compareVersions(b.version, a.version)),
    [releases],
  );
  const suggested =
    options.find((r) => r.status === 'published' && device.fwVersion && compareVersions(r.version, device.fwVersion) > 0) ?? options[0] ?? null;
  const [releaseId, setReleaseId] = useState<string>('');
  const [fault, setFault] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = options.find((r) => r.id === releaseId) ?? suggested;
  const request = useRequestOta(device.id);
  const cancel = useCancelOta(device.id);
  const toast = useToast();
  const blocked = otaBlockReason(device, openAlert, selected, fault);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selected || blocked) return;
    setError(null);
    request.mutate(
      { releaseId: selected.id, faultInjection: fault ? 'corrupt_download' : null },
      {
        onSuccess: () => {
          toast.show(`Versão ${selected.version} enviada. A pulseira recebe na próxima comunicação.`, 'success');
          setFault(false);
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  const historyColumns: Array<DataColumn<OtaJob>> = [
    {
      key: 'when',
      header: 'Quando',
      width: 'minmax(0, 120px)',
      cell: (j) => <span className="tnum">{formatDayMonthTime(j.createdAt)}</span>,
      primary: true,
    },
    {
      key: 'versions',
      header: 'De → para',
      width: 'minmax(0, 130px)',
      mobileLabel: 'Versões',
      cell: (j) => (
        <span className="tnum">
          {j.fromVersion ?? '—'} → {j.release.version}
        </span>
      ),
    },
    {
      key: 'result',
      header: 'Resultado',
      width: 'minmax(0, 140px)',
      mobileLabel: 'Resultado',
      cell: (j) => {
        const b = otaResultBadge(j);
        return <Badge tone={b.tone}>{b.label}</Badge>;
      },
    },
    {
      key: 'detail',
      header: 'Detalhe',
      width: 'minmax(0, 1fr)',
      mobileLabel: 'Detalhe',
      mobileStack: true,
      cell: (j) => (
        <span className={styles.historyDetail}>
          {jobDetail(j)}
          {j.faultInjection === 'corrupt_download' && <span className={styles.testNote}> Teste: download corrompido de propósito.</span>}
          {j.requestedBy && <span className={styles.byNote}> Pedida por {j.requestedBy.name}.</span>}
        </span>
      ),
    },
  ];

  return (
    <Card id="atualizacao" className={cx(styles.wideCard, className)} aria-labelledby="ew-device-ota">
      <CardHeader
        title="Atualização remota"
        titleId="ew-device-ota"
        meta={device.fwVersion ? `Versão atual: ${device.fwVersion}` : 'Versão atual desconhecida'}
      />
      <div className={cx(styles.otaGrid, !isAdmin && styles.otaGridSingle)}>
        <div className={styles.otaStatus}>
          {current && view ? (
            <>
              <StepTracker steps={view.steps} label={`Etapas da atualização para a versão ${current.release.version}`} />
              <p className={cx(styles.otaTitle, view.tone === 'failure' && styles.otaTitleAttention)}>{view.title}</p>
              <p className={styles.otaDetail}>{view.detail}</p>
              <p className={styles.otaMeta}>
                {current.fromVersion ?? '—'} → {current.release.version} · pedida em {formatDayMonthTime(current.createdAt)}
                {current.requestedBy ? ` por ${current.requestedBy.name}` : ''}
              </p>
              {isAdmin && (OTA_CANCELLABLE as readonly string[]).includes(current.status) && (
                <Button
                  size="sm"
                  className={styles.otaCancel}
                  loading={cancel.isPending}
                  onClick={() =>
                    cancel.mutate(undefined, {
                      onSuccess: () => toast.show('Atualização cancelada.', 'success'),
                      onError: (err) => setError(err.message),
                    })
                  }
                >
                  Cancelar atualização
                </Button>
              )}
            </>
          ) : (
            <p className={styles.otaDetail}>Nenhuma atualização foi enviada para esta pulseira ainda.</p>
          )}
        </div>

        {isAdmin && (
          <form className={styles.otaForm} onSubmit={onSubmit} noValidate aria-labelledby="ew-ota-form-title">
            <p id="ew-ota-form-title" className={styles.subTitle}>
              Enviar uma versão
            </p>
            <SelectField
              id="ew-ota-release"
              label="Versão"
              value={selected?.id ?? ''}
              onChange={(e) => {
                setReleaseId(e.target.value);
                setError(null);
              }}
              disabled={options.length === 0}
              options={
                options.length === 0
                  ? [{ value: '', label: 'Nenhuma versão enviada' }]
                  : options.map((r) => ({
                      value: r.id,
                      label: `${r.version}${r.status === 'draft' ? ' (rascunho)' : ''}${r.version === device.fwVersion ? ' — atual' : ''}`,
                    }))
              }
            />
            <Checkbox
              label="Corromper o download (teste)"
              description="Para o teste de aceite: o servidor altera alguns bytes e a pulseira deve descartar o arquivo e continuar na versão atual."
              checked={fault}
              onChange={(e) => setFault(e.target.checked)}
            />
            {blocked && (
              <p className={styles.blocked} role="status">
                {blocked}
              </p>
            )}
            {error && <FieldError>{error}</FieldError>}
            <Button type="submit" variant="primary" disabled={!!blocked} loading={request.isPending} className={styles.otaSubmit}>
              Enviar atualização
            </Button>
          </form>
        )}
      </div>

      {jobs.length > 0 && (
        <div className={styles.history}>
          <p className={styles.subTitle}>Histórico</p>
          <DataTable ariaLabel="Histórico de atualizações" columns={historyColumns} rows={jobs} rowKey={(j) => j.id} density="compact" listBelow={640} />
        </div>
      )}
    </Card>
  );
}
