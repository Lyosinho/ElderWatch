/**
 * Pulseiras (RF17, RF20): situação de cada pulseira — pessoa, bateria, último sinal, versão do
 * firmware e atualização em andamento. Administradores cadastram pulseiras e vão às versões de
 * firmware; cuidadores veem só as pulseiras das pessoas vinculadas. Dentro do app Android, todos
 * podem trocar o Wi-Fi de uma pulseira por perto.
 */
import { useMemo, useState } from 'react';
import { Cpu, Plus, Watch, Wifi } from 'lucide-react';
import { formatDayMonth, type DeviceSummary } from '@elderwatch/shared';
import { useDevices } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Avatar } from '../../components/Avatar/Avatar';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { DataTable, type DataColumn } from '../../components/admin/DataTable';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import { androidBridge } from '../../lib/androidBridge';
import { cx } from '../../lib/cx';
import { COMPACT_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import { batteryLabel, deviceStatusBadge, devicesSubtitle, isLowBattery, lastSignal } from './deviceText';
import { RegisterDeviceModal } from './RegisterDeviceModal';
import styles from './DevicesPage.module.css';

/** Texto curto da atualização em andamento, embaixo da versão atual. */
export function otaShortText(job: NonNullable<DeviceSummary['activeOtaJob']>): string {
  const v = job.release.version;
  switch (job.status) {
    case 'pending':
      return `Vai para ${v}`;
    case 'offered':
      return `Oferecida ${v}`;
    case 'downloading':
      return `Baixando ${v}`;
    case 'installing':
      return `Instalando ${v}`;
    case 'rebooting':
      return 'Reiniciando';
    case 'postponed':
      return `Adiada (${v})`;
    default:
      return `Atualizando ${v}`;
  }
}

export default function DevicesPage() {
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  const devices = useDevices();
  const now = useNow(1000);
  const [registering, setRegistering] = useState(false);
  // no celular os dois botões cabem numa linha só com nomes curtos (o nome inteiro fica para leitores de tela)
  const compact = useMediaQuery(COMPACT_QUERY);
  const bridge = androidBridge();

  const list = useMemo(() => sortDevices(devices.data ?? []), [devices.data]);

  const columns: Array<DataColumn<DeviceSummary>> = [
    {
      key: 'serial',
      header: 'Pulseira',
      width: 'minmax(0, 150fr)',
      primary: true,
      cell: (d) => (
        <span className={styles.stack}>
          <span className={styles.serial}>{d.serial}</span>
          <span className={styles.sub}>{d.label ?? `Cadastrada em ${formatDayMonth(d.createdAt)}`}</span>
        </span>
      ),
    },
    {
      key: 'person',
      header: 'Pessoa',
      width: 'minmax(0, 222fr)',
      mobileLabel: 'Pessoa',
      cell: (d) =>
        d.elder ? (
          <span className={styles.person}>
            <Avatar initials={d.elder.initials} size={40} className={styles.avatar} />
            <span className={styles.stack}>
              <span className={styles.name}>{d.elder.name}</span>
              <span className={cx(styles.sub, d.onWrist === false && !d.charging && styles.attention)}>{wristText(d)}</span>
            </span>
          </span>
        ) : (
          <span className={cx(styles.sub, styles.none)}>Sem vínculo</span>
        ),
    },
    {
      key: 'battery',
      header: 'Bateria',
      width: 'minmax(0, 212fr)',
      cell: (d) =>
        d.batteryPct === null ? (
          <span className={cx(styles.sub, styles.none)}>Sem leitura</span>
        ) : (
          <span className={styles.battery}>
            <span className={styles.batteryLine}>
              <span className={cx(styles.batteryLabel, isLowBattery(d) && styles.batteryLow)}>{batteryLabel(d)}</span>
              <span className={styles.batteryPct}>{d.batteryPct}%</span>
            </span>
            <span aria-hidden="true">
              <ProgressBar value={d.batteryPct} tone={isLowBattery(d) ? 'purple' : 'green'} width={194} className={styles.batteryBar} />
            </span>
          </span>
        ),
    },
    {
      key: 'signal',
      header: 'Último sinal',
      width: 'minmax(0, 150fr)',
      mobileLabel: 'Último sinal',
      cell: (d) => {
        const s = lastSignal(d, now);
        return <span className={cx(styles.signal, s.attention && styles.attention)}>{s.text}</span>;
      },
    },
    {
      key: 'version',
      header: 'Versão',
      width: 'minmax(0, 118fr)',
      mobileLabel: 'Versão',
      cell: (d) => (
        <span className={styles.stack}>
          <span className={styles.version}>{d.fwVersion ?? '—'}</span>
          {d.activeOtaJob && (
            <span className={cx(styles.sub, d.activeOtaJob.status === 'postponed' && styles.attention)}>{otaShortText(d.activeOtaJob)}</span>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      // o selo ("Sem vínculo") não encolhe: as outras colunas cedem espaço (elas têm reticências)
      width: 'minmax(max-content, 128fr)',
      mobileLabel: 'Situação',
      cell: (d) => {
        const b = deviceStatusBadge(d);
        return <Badge tone={b.tone}>{b.label}</Badge>;
      },
    },
  ];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Pulseiras"
        subtitle={devices.data ? devicesSubtitle(list, now) : ' '}
        aside={
          isAdmin ? (
            <div className={styles.actions}>
              <Button
                size="lg"
                href="/pulseiras/firmware"
                icon={<Cpu size={18} strokeWidth={1.75} />}
                className={styles.headerButton}
                aria-label={compact ? 'Versões de firmware' : undefined}
              >
                {compact ? 'Firmware' : 'Versões de firmware'}
              </Button>
              <Button
                size="lg"
                variant={compact ? 'primary' : 'secondary'}
                icon={<Plus size={18} strokeWidth={1.75} />}
                onClick={() => setRegistering(true)}
                className={styles.headerButton}
                aria-label={compact ? 'Cadastrar pulseira' : undefined}
              >
                {compact ? 'Cadastrar' : 'Cadastrar pulseira'}
              </Button>
            </div>
          ) : undefined
        }
      />

      {bridge && (
        <Button
          size="lg"
          variant="secondary"
          block
          icon={<Wifi size={18} strokeWidth={1.75} />}
          onClick={() => bridge.trocarWifi()}
          className={styles.wifiButton}
        >
          Trocar o Wi-Fi de uma pulseira
        </Button>
      )}

      <Card className={styles.card} aria-labelledby="ew-devices-title">
        <CardHeader title="Agora" titleId="ew-devices-title" />
        {devices.isPending && <DevicesSkeleton />}
        {devices.isError && (
          <p className={styles.error} role="alert">
            Não foi possível carregar as pulseiras. {devices.error.message}
          </p>
        )}
        {devices.data && list.length === 0 && (
          <EmptyState
            icon={<Watch size={22} strokeWidth={1.75} />}
            title={isAdmin ? 'Nenhuma pulseira cadastrada' : 'Nenhuma pulseira por aqui'}
            action={
              isAdmin ? (
                <Button icon={<Plus size={18} strokeWidth={1.75} />} onClick={() => setRegistering(true)}>
                  Cadastrar pulseira
                </Button>
              ) : undefined
            }
          >
            {isAdmin && 'Cadastre a pulseira com o número de série da etiqueta. Depois, vincule-a a uma pessoa e grave o código de acesso nela.'}
          </EmptyState>
        )}
        {list.length > 0 && (
          <DataTable
            ariaLabel="Pulseiras"
            columns={columns}
            rows={list}
            rowKey={(d) => d.id}
            rowHref={(d) => `/pulseiras/${d.id}`}
            rowLabel={(d) => `Abrir a pulseira ${d.serial}${d.elder ? `, de ${d.elder.name}` : ''}`}
            muted={(d) => d.status === 'inactive'}
            listBelow={800}
          />
        )}
      </Card>

      {isAdmin && registering && <RegisterDeviceModal open onClose={() => setRegistering(false)} />}
    </div>
  );
}

function wristText(d: DeviceSummary): string {
  if (d.charging) return 'Carregando';
  if (d.onWrist === false) return 'Fora do pulso';
  if (d.onWrist === true) return 'No pulso';
  return 'Sem leitura do pulso';
}

/** Ativas primeiro, depois sem vínculo e inativas; dentro de cada grupo, pelo número de série. */
function sortDevices(list: DeviceSummary[]): DeviceSummary[] {
  const rank = (d: DeviceSummary) => (d.status === 'active' ? 0 : d.status === 'unassigned' || !d.elder ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.serial.localeCompare(b.serial, 'pt-BR', { numeric: true }));
}

function DevicesSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={40} />
      ))}
    </div>
  );
}
