/**
 * Detalhe da pulseira (RF09, RF17, RF18, RF20): estado agora, bateria em 24 h, detecções em
 * 30 dias e — para administradores — atualização remota, calibração, últimas detecções e
 * vínculo/acesso. Cuidadores veem só os três primeiros cards, sem ações.
 */
import { useParams } from 'react-router';
import { ArrowLeft, Cpu, KeyRound, Link2Off, Power, Trash2 } from 'lucide-react';
import { formatAgo, type DeviceDetail } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useActiveAlerts, useDevice, useFirmware, usePeople } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { ActionMenu } from '../../components/admin/ActionMenu';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import { AccessCard } from './AccessCard';
import { BatteryCard } from './BatteryCard';
import { CalibrationCard, DetectionsTableCard } from './CalibrationCard';
import { DetectionsCard } from './DetectionsCard';
import { NowCard } from './NowCard';
import { OtaCard } from './OtaCard';
import { useDeviceAdmin } from './useDeviceAdmin';
import styles from './DeviceDetail.module.css';

/** "Da Maria Aparecida · versão 1.0.3 · última comunicação há 12 s". */
export function deviceSubtitle(d: DeviceDetail, now: number): string {
  const parts = [d.elder ? `${d.elder.pronoun === 'ela' ? 'Da' : 'Do'} ${d.elder.name}` : 'Sem vínculo'];
  if (d.label) parts.unshift(d.serial);
  parts.push(d.fwVersion ? `versão ${d.fwVersion}` : 'versão desconhecida');
  parts.push(
    d.lastSeenAt
      ? d.online
        ? `última comunicação ${formatAgo(now - Date.parse(d.lastSeenAt))}`
        : `sem sinal ${formatAgo(now - Date.parse(d.lastSeenAt))}`
      : 'nunca se conectou',
  );
  return parts.join(' · ');
}

export default function DeviceDetailPage() {
  const { id } = useParams();
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  const device = useDevice(id);
  const active = useActiveAlerts();
  const people = usePeople();
  const firmware = useFirmware({ enabled: isAdmin });
  const now = useNow(1000);
  const admin = useDeviceAdmin(device.data);

  if (device.isPending) return <DetailSkeleton />;
  if (device.isError || !device.data) {
    const notFound = device.error instanceof ApiError && (device.error.status === 404 || device.error.status === 403);
    return (
      <div className={styles.page}>
        <PageHeader title="Pulseira" subtitle={notFound ? 'Não encontramos esta pulseira.' : 'Não foi possível carregar esta pulseira.'} />
        <Card className={styles.firstRowCard}>
          <EmptyState
            title={notFound ? 'Pulseira não encontrada' : 'Algo deu errado'}
            action={
              <Button href="/pulseiras" icon={<ArrowLeft size={18} strokeWidth={1.75} />}>
                Voltar para as pulseiras
              </Button>
            }
          >
            {notFound ? 'Ela pode ter sido excluída ou não estar vinculada a quem você acompanha.' : device.error?.message}
          </EmptyState>
        </Card>
      </div>
    );
  }

  const d = device.data;
  const openAlert = (active.data ?? []).find((a) => a.deviceId === d.id && a.status === 'open') ?? null;
  const title = d.label ?? `Pulseira ${d.serial}`;

  return (
    <div className={styles.page}>
      <PageHeader
        title={
          <span className={styles.titleRow}>
            {title}
            {d.testMode && (
              <Badge tone="purple" className={styles.titleBadge}>
                Modo de teste
              </Badge>
            )}
          </span>
        }
        subtitle={deviceSubtitle(d, now)}
        aside={
          isAdmin ? (
            <div className={styles.actions}>
              <Button
                size="lg"
                icon={<Cpu size={18} strokeWidth={1.75} />}
                className={styles.headerButton}
                onClick={() => {
                  document.getElementById('atualizacao')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  window.setTimeout(() => document.getElementById('ew-ota-release')?.focus({ preventScroll: true }), 350);
                }}
              >
                Atualizar firmware
              </Button>
              <ActionMenu
                ariaLabel="Mais ações da pulseira"
                className={styles.headerMenu}
                items={[
                  { label: 'Gerar novo código de acesso', icon: <KeyRound size={17} strokeWidth={1.75} />, onSelect: admin.actions.askRotate },
                  {
                    label: 'Desvincular da pessoa',
                    icon: <Link2Off size={17} strokeWidth={1.75} />,
                    onSelect: admin.actions.askUnlink,
                    disabled: !d.elder,
                    hint: 'A pulseira não está vinculada.',
                  },
                  d.status === 'active'
                    ? { label: 'Desativar', icon: <Power size={17} strokeWidth={1.75} />, onSelect: admin.actions.askDeactivate, danger: true }
                    : {
                        label: 'Ativar',
                        icon: <Power size={17} strokeWidth={1.75} />,
                        onSelect: admin.actions.activate,
                        disabled: !d.elder,
                        hint: 'Vincule a uma pessoa antes de ativar.',
                      },
                  {
                    label: 'Excluir pulseira',
                    icon: <Trash2 size={17} strokeWidth={1.75} />,
                    onSelect: admin.actions.askDelete,
                    danger: true,
                    disabled: d.status === 'active',
                    hint: 'Desative a pulseira antes de excluir.',
                  },
                ]}
              />
            </div>
          ) : undefined
        }
      />

      <div className={styles.row3}>
        <NowCard device={d} now={now} />
        <BatteryCard device={d} now={now} />
        <DetectionsCard device={d} />
      </div>

      {isAdmin && (
        <>
          <OtaCard device={d} openAlert={openAlert} releases={firmware.data} isAdmin />
          <CalibrationCard device={d} />
          <DetectionsTableCard device={d} />
          <AccessCard device={d} people={people.data?.people ?? []} admin={admin} />
          {admin.modals}
        </>
      )}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <div style={{ paddingTop: 36 }}>
        <Skeleton width={260} height={30} />
        <Skeleton width={420} height={16} style={{ marginTop: 14 }} />
      </div>
      <div className={styles.row3}>
        {[0, 1, 2].map((i) => (
          <Card key={i} className={styles.smallCard}>
            <Skeleton width={120} height={20} />
            <Skeleton height={120} style={{ marginTop: 24 }} />
          </Card>
        ))}
      </div>
    </div>
  );
}
