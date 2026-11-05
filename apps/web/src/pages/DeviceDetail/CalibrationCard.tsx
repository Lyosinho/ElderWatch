/**
 * Calibração da detecção (administrador): limiares do detector de quedas, botão e intervalos.
 * Salvar aumenta a versão da configuração; a pulseira recebe na próxima telemetria.
 * Ao lado, as últimas detecções com as medidas, para comparar quedas reais e alarmes falsos.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatDayMonthTime, formatDecimal, outcomeLabel, type DeviceDetail } from '@elderwatch/shared';
import { useUpdateDevice } from '../../api/hooks';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { FieldError, TextField } from '../../components/Field/Field';
import { useToast } from '../../components/Toast/Toast';
import { DataTable, type DataColumn } from '../../components/admin/DataTable';
import { cx } from '../../lib/cx';
import {
  changedFromDefault,
  CONFIG_FIELDS,
  CONFIG_GROUPS,
  configToForm,
  defaultConfigForm,
  formToConfigPatch,
  type ConfigFormErrors,
  type ConfigFormState,
} from './calibrationForm';
import styles from './DeviceDetail.module.css';

export function CalibrationCard({ device, className }: { device: DeviceDetail; className?: string }) {
  const [form, setForm] = useState<ConfigFormState>(() => configToForm(device.config));
  const [errors, setErrors] = useState<ConfigFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const update = useUpdateDevice(device.id);
  const toast = useToast();

  // nova versão da configuração vinda do servidor: recarrega o formulário
  useEffect(() => {
    setForm(configToForm(device.config));
    setErrors({});
  }, [device.config.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => {
    const r = formToConfigPatch(form, device.config);
    return !r.ok || r.patch !== null;
  }, [form, device.config]);
  const offDefault = changedFromDefault(device.config).length;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const r = formToConfigPatch(form, device.config);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    if (!r.patch) return;
    update.mutate(
      { config: r.patch },
      {
        onSuccess: () => toast.show('Calibração salva. A pulseira recebe na próxima comunicação.', 'success'),
        onError: (err) => setFormError(err.message),
      },
    );
  };

  return (
    <Card id="calibracao" className={cx(styles.wideCard, className)} aria-labelledby="ew-device-calibration">
      <CardHeader
        title="Calibração da detecção"
        titleId="ew-device-calibration"
        meta={`Configuração nº ${device.config.version}${offDefault ? ` · ${offDefault === 1 ? '1 valor' : `${offDefault} valores`} fora do padrão` : ' · valores de fábrica'}`}
      />
      <form className={styles.calibration} onSubmit={onSubmit} noValidate>
        {CONFIG_GROUPS.map((g) => (
          <fieldset key={g.id} className={styles.configGroup}>
            <legend className={styles.subTitle}>{g.title}</legend>
            <p className={styles.groupText}>{g.description}</p>
            <div className={styles.configFields}>
              {CONFIG_FIELDS.filter((f) => f.group === g.id).map((f) => (
                <TextField
                  key={f.key}
                  label={`${f.label} (${f.unit})`}
                  inputMode={f.decimals > 0 ? 'decimal' : 'numeric'}
                  value={form[f.key]}
                  onChange={(e) => {
                    setForm((x) => ({ ...x, [f.key]: e.target.value }));
                    setErrors((x) => ({ ...x, [f.key]: undefined }));
                  }}
                  error={errors[f.key]}
                  hint={f.help}
                />
              ))}
            </div>
          </fieldset>
        ))}
        {formError && <FieldError>{formError}</FieldError>}
        <div className={styles.formActions}>
          <Button
            onClick={() => {
              setForm(defaultConfigForm());
              setErrors({});
            }}
            disabled={update.isPending}
          >
            Restaurar padrão
          </Button>
          <Button type="submit" variant="primary" disabled={!dirty} loading={update.isPending}>
            Salvar calibração
          </Button>
        </div>
      </form>
    </Card>
  );
}

type Detection = DeviceDetail['detections'][number];

function detectionResult(d: Detection): { label: string; tone: 'green' | 'purple' | 'orange' | 'neutral' } {
  if (d.status === 'cancelled') return { label: 'Cancelado na pulseira', tone: 'neutral' };
  if (d.status === 'open') return { label: 'Aberto', tone: 'orange' };
  if (d.outcome === 'false_alarm') return { label: outcomeLabel('false_alarm'), tone: 'purple' };
  return { label: d.outcome ? outcomeLabel(d.outcome) : 'Encerrado', tone: 'green' };
}

export function DetectionsTableCard({ device, className }: { device: DeviceDetail; className?: string }) {
  const columns: Array<DataColumn<Detection>> = [
    { key: 'at', header: 'Quando', width: 'minmax(0, 130px)', primary: true, cell: (d) => <span className="tnum">{formatDayMonthTime(d.at)}</span> },
    {
      key: 'impact',
      header: 'Impacto',
      width: 'minmax(0, 110px)',
      mobileLabel: 'Impacto',
      cell: (d) => <span className="tnum">{d.impactG !== null ? `${formatDecimal(d.impactG)} g` : '—'}</span>,
    },
    {
      key: 'freefall',
      header: 'Queda livre',
      width: 'minmax(0, 120px)',
      mobileLabel: 'Queda livre',
      cell: (d) => <span className="tnum">{d.freeFallMs !== null ? `${d.freeFallMs} ms` : 'Não houve'}</span>,
    },
    {
      key: 'orientation',
      header: 'Mudança de posição',
      width: 'minmax(0, 160px)',
      mobileLabel: 'Mudança de posição',
      cell: (d) => <span className="tnum">{d.orientationDeg !== null ? `${Math.round(d.orientationDeg)}°` : '—'}</span>,
    },
    {
      key: 'result',
      header: 'Como terminou',
      width: 'minmax(0, 1fr)',
      mobileLabel: 'Como terminou',
      cell: (d) => {
        const r = detectionResult(d);
        return (
          <span className={styles.resultCell}>
            <Badge tone={r.tone} ring={r.tone !== 'neutral'}>
              {r.label}
            </Badge>
            {d.testMode && (
              <Badge tone="purple" ring={false}>
                Teste
              </Badge>
            )}
          </span>
        );
      },
    },
  ];
  return (
    <Card className={cx(styles.wideCard, className)} aria-labelledby="ew-device-detections-table">
      <CardHeader
        title="Últimas detecções de queda"
        titleId="ew-device-detections-table"
        meta="Compare o impacto das quedas reais com o dos alarmes falsos"
      />
      {device.detections.length === 0 ? (
        <EmptyState title="Nenhuma queda detectada ainda">As medidas de cada detecção aparecem aqui para calibrar os limiares.</EmptyState>
      ) : (
        <DataTable
          ariaLabel="Últimas detecções de queda"
          columns={columns}
          rows={device.detections}
          rowKey={(d) => d.alertId}
          rowHref={(d) => `/alertas/${d.alertId}`}
          rowLabel={(d) => `Abrir o alerta de ${formatDayMonthTime(d.at)}`}
          density="compact"
          listBelow={640}
        />
      )}
    </Card>
  );
}
