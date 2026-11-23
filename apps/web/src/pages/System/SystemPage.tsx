/**
 * Saúde do sistema (administrador): a instância, o banco, a fila de avisos, os tempos do caminho do
 * alerta (p50/p95/p99), as pulseiras online e as tarefas periódicas. Atualiza a cada 5 s.
 */
import { ArrowLeft } from 'lucide-react';
import {
  formatAgo,
  formatDayMonthTime,
  formatDecimal,
  formatDuration,
  LatencyMetric,
  SystemJob,
  type LatencyStats,
  type SystemHealth,
} from '@elderwatch/shared';
import { useSystemHealth } from '../../api/hooks';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { DataTable, type DataColumn } from '../../components/admin/DataTable';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import styles from './SystemPage.module.css';

const REFRESH_MS = 5_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Aviso vencido há mais tempo que isto indica despachante parado. */
const QUEUE_LATE_S = 5;

const LATENCY_ROWS: Record<LatencyMetric, { label: string; period: string }> = {
  [LatencyMetric.DeviceToServer]: { label: 'Pulseira até o servidor', period: '30 dias' },
  [LatencyMetric.ServerToNotice]: { label: 'Servidor até o push ou SMS sair', period: '30 dias' },
  [LatencyMetric.FallToPhone]: { label: 'Queda até o alarme tocar no celular', period: '30 dias' },
  [LatencyMetric.ApiDevice]: { label: 'Requisições das pulseiras', period: '15 min' },
  [LatencyMetric.ApiPanel]: { label: 'Requisições do painel', period: '15 min' },
};

const JOB_LABELS: Record<SystemJob, string> = {
  [SystemJob.Escalation]: 'Escalonamento dos avisos',
  [SystemJob.Offline]: 'Pulseiras sem sinal',
  [SystemJob.Retention]: 'Retenção de dados (LGPD)',
};

const QUEUE_LABELS: Array<{ key: keyof SystemHealth['queue']['last24h']; label: string }> = [
  { key: 'sent', label: 'Enviados' },
  { key: 'delivered', label: 'Entregues' },
  { key: 'opened', label: 'Abertos' },
  { key: 'failed', label: 'Falharam' },
  { key: 'skipped', label: 'Pulados' },
  { key: 'cancelled', label: 'Cancelados' },
];

type LatencyRow = LatencyStats & { metric: LatencyMetric };
type JobRow = SystemHealth['jobs'][number];

function latencyText(ms: number | null): string {
  if (ms === null) return '—';
  return ms < 1000 ? `${ms} ms` : `${formatDecimal(ms / 1000)} s`;
}

/** Tempo no ar compacto: "40 s", "12 min", "3 h 05 min", "2 dias". */
function uptimeText(ms: number): string {
  const days = Math.floor(ms / DAY_MS);
  if (days > 1) return `${days} dias`;
  if (days === 1) return '1 dia';
  if (ms >= HOUR_MS) return formatDuration(ms);
  if (ms >= MINUTE_MS) return `${Math.floor(ms / MINUTE_MS)} min`;
  return `${Math.max(0, Math.floor(ms / 1000))} s`;
}

const count = (n: number) => n.toLocaleString('pt-BR');
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

export default function SystemPage() {
  const { me } = useSession();
  if (me.user.role !== 'admin') {
    return (
      <div className={styles.page}>
        <PageHeader title="Saúde do sistema" />
        <Card className={styles.firstCard}>
          <EmptyState
            title="Acesso da equipe"
            action={
              <Button href="/" icon={<ArrowLeft size={18} strokeWidth={1.75} />}>
                Voltar para a visão geral
              </Button>
            }
          >
            Esta tela mostra o funcionamento do servidor e é só da equipe administradora.
          </EmptyState>
        </Card>
      </div>
    );
  }
  return <SystemHealthView />;
}

function SystemHealthView() {
  const query = useSystemHealth({ refetchInterval: REFRESH_MS });
  const h = query.data;
  return (
    <div className={styles.page}>
      <PageHeader
        title="Saúde do sistema"
        subtitle={h ? `Instância ${h.instance.name} · atualiza a cada 5 s` : 'Atualiza a cada 5 s'}
      />
      {h ? <HealthCards h={h} /> : <LoadingCards failed={query.isError} />}
    </div>
  );
}

function LoadingCards({ failed }: { failed: boolean }) {
  if (failed) {
    return (
      <Card className={styles.firstCard}>
        <EmptyState title="Não deu para ler a saúde do sistema">Confira a conexão; a tela tenta de novo a cada 5 s.</EmptyState>
      </Card>
    );
  }
  return (
    <div className={styles.tiles} aria-busy="true">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className={styles.tileCard}>
          <Skeleton width="60%" />
          <Skeleton width="40%" height={30} />
        </Card>
      ))}
    </div>
  );
}

function HealthCards({ h }: { h: SystemHealth }) {
  const now = new Date(h.at).getTime();
  const queueLate = h.queue.oldestDueS !== null && h.queue.oldestDueS > QUEUE_LATE_S;
  const latencyRows: LatencyRow[] = Object.values(LatencyMetric).map((metric) => ({ metric, ...h.latency[metric] }));
  return (
    <>
      <dl className={styles.tiles}>
        <Card as="div" className={styles.tileCard}>
          <dt className={styles.tileLabel}>No ar há</dt>
          <dd className={styles.tileValue}>{uptimeText(now - new Date(h.instance.startedAt).getTime())}</dd>
          <dd className={styles.tileMeta}>
            desde {formatDayMonthTime(h.instance.startedAt)} · {h.instance.rssMb} MB de memória
          </dd>
        </Card>
        <Card as="div" className={styles.tileCard}>
          <dt className={styles.tileLabel}>Banco de dados</dt>
          <dd className={styles.tileValue}>{h.database.pingMs === null ? '—' : `${formatDecimal(h.database.pingMs)} ms`}</dd>
          <dd className={styles.tileMeta}>
            {h.database.version ? `PostgreSQL ${h.database.version.split(' ')[0]}` : 'PostgreSQL'}
            {h.database.sizeMb !== null && ` · ${formatDecimal(h.database.sizeMb)} MB`}
          </dd>
          <dd className={styles.tileStatus}>
            <Badge tone={h.database.ok ? 'green' : 'orange'}>{h.database.ok ? 'No ar' : 'Fora do ar'}</Badge>
          </dd>
        </Card>
        <Card as="div" className={styles.tileCard}>
          <dt className={styles.tileLabel}>Pulseiras online</dt>
          <dd className={styles.tileValue}>
            {h.devices.online} de {h.devices.active}
          </dd>
          <dd className={styles.tileMeta}>
            {plural(h.devices.duplicatesIgnored, 'reenvio descartado', 'reenvios descartados')} pela chave de idempotência
          </dd>
        </Card>
        <Card as="div" className={styles.tileCard}>
          <dt className={styles.tileLabel}>Fila de avisos</dt>
          <dd className={styles.tileValue}>{count(h.queue.due)}</dd>
          <dd className={styles.tileMeta}>
            esperando envio · {plural(h.queue.upcoming, 'escalonamento agendado', 'escalonamentos agendados')}
            {h.queue.oldestDueS !== null && ` · mais antigo há ${h.queue.oldestDueS} s`}
          </dd>
          <dd className={styles.tileStatus}>
            <Badge tone={queueLate ? 'orange' : 'green'}>{queueLate ? 'Atrasada' : 'Em dia'}</Badge>
          </dd>
        </Card>
      </dl>

      <Card className={styles.card} aria-labelledby="ew-system-latency">
        <CardHeader title="Tempos de resposta" titleId="ew-system-latency" meta={`${count(h.http.requests15m)} requisições em 15 min`} />
        <DataTable<LatencyRow>
          ariaLabel="Tempos de resposta"
          columns={latencyColumns}
          rows={latencyRows}
          rowKey={(r) => r.metric}
          density="compact"
        />
        <p className={styles.note}>
          p50 é a mediana. p95 é o tempo em que 95% das medidas ficam abaixo, e o p99 mostra os piores casos.
        </p>
      </Card>

      <Card className={styles.card} aria-labelledby="ew-system-queue">
        <CardHeader
          title="Avisos nas últimas 24 h"
          titleId="ew-system-queue"
          meta={h.http.errors15m > 0 ? `${count(h.http.errors15m)} erros do servidor em 15 min` : 'Nenhum erro do servidor em 15 min'}
        />
        <dl className={styles.queue}>
          {QUEUE_LABELS.map((q) => (
            <div key={q.key} className={styles.queueItem}>
              <dt className={styles.queueLabel}>{q.label}</dt>
              <dd className={styles.queueValue}>{count(h.queue.last24h[q.key])}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <BackupCard backup={h.backup} />

      <Card className={styles.card} aria-labelledby="ew-system-jobs">
        <CardHeader
          title="Tarefas periódicas"
          titleId="ew-system-jobs"
          action={
            <Badge tone={h.instance.leader ? 'green' : 'neutral'}>
              {h.instance.leader ? 'Esta instância roda as tarefas' : 'Em espera: outra instância lidera'}
            </Badge>
          }
        />
        {h.jobs.length === 0 ? (
          <p className={styles.note}>Tarefas desligadas nesta instância.</p>
        ) : (
          <DataTable<JobRow>
            ariaLabel="Tarefas periódicas"
            columns={jobColumns(now)}
            rows={h.jobs}
            rowKey={(j) => j.name}
            density="compact"
          />
        )}
        <p className={styles.note}>
          Versão {h.instance.version}
          {h.instance.revision && ` · commit ${h.instance.revision.slice(0, 7)}`} · Node {h.instance.node.replace(/^v/, '')} ·{' '}
          {plural(h.instance.streams, 'conexão', 'conexões')} de tempo real
        </p>
      </Card>
    </>
  );
}

function offsiteText(offsite: boolean | null) {
  if (offsite === null) return 'sem registro';
  return offsite ? <Badge tone="green">Object Storage da Oracle</Badge> : <Badge tone="neutral">Só no disco do servidor</Badge>;
}

function restoreText(at: string | null, ok: boolean | null) {
  if (at === null || ok === null) return 'ainda não rodou';
  return ok ? <Badge tone="green">OK em {formatDayMonthTime(at)}</Badge> : <Badge tone="orange">Falhou em {formatDayMonthTime(at)}</Badge>;
}

function BackupCard({ backup }: { backup: SystemHealth['backup'] }) {
  return (
    <Card className={styles.card} aria-labelledby="ew-system-backup">
      <CardHeader title="Backup do banco" titleId="ew-system-backup" />
      <dl className={styles.backup}>
        <div className={styles.backupItem}>
          <dt className={styles.queueLabel}>Último backup</dt>
          <dd className={styles.backupValue}>
            {backup.lastAt ? formatDayMonthTime(backup.lastAt) : 'sem registro'}
            {backup.sizeMb !== null && ` · ${formatDecimal(backup.sizeMb)} MB`}
          </dd>
        </div>
        <div className={styles.backupItem}>
          <dt className={styles.queueLabel}>Cópia fora do servidor</dt>
          <dd className={styles.backupValue}>{offsiteText(backup.offsite)}</dd>
        </div>
        <div className={styles.backupItem}>
          <dt className={styles.queueLabel}>Teste de restauração</dt>
          <dd className={styles.backupValue}>{restoreText(backup.restoreTestAt, backup.restoreOk)}</dd>
        </div>
      </dl>
      <p className={styles.note}>
        Todo dia às 00:30 o banco é copiado e guardado por 14 dias. Uma vez por semana o último backup volta num banco
        temporário, para provar que ele restaura.
      </p>
    </Card>
  );
}

const latencyColumns: Array<DataColumn<LatencyRow>> = [
  {
    key: 'label',
    header: 'Caminho',
    width: 'minmax(0, 2.4fr)',
    primary: true,
    cell: (r) => (
      <span className={styles.latencyLabel}>
        {LATENCY_ROWS[r.metric].label}
        <span className={styles.period}>{LATENCY_ROWS[r.metric].period}</span>
      </span>
    ),
  },
  { key: 'n', header: 'Medidas', width: 'minmax(0, 0.8fr)', align: 'right', mobileLabel: 'Medidas', cell: (r) => <span className="tnum">{count(r.n)}</span> },
  { key: 'p50', header: 'p50', width: 'minmax(0, 0.8fr)', align: 'right', mobileLabel: 'p50', cell: (r) => <span className="tnum">{latencyText(r.p50Ms)}</span> },
  { key: 'p95', header: 'p95', width: 'minmax(0, 0.8fr)', align: 'right', mobileLabel: 'p95', cell: (r) => <strong className="tnum">{latencyText(r.p95Ms)}</strong> },
  { key: 'p99', header: 'p99', width: 'minmax(0, 0.8fr)', align: 'right', mobileLabel: 'p99', cell: (r) => <span className="tnum">{latencyText(r.p99Ms)}</span> },
];

function jobColumns(now: number): Array<DataColumn<JobRow>> {
  return [
    { key: 'name', header: 'Tarefa', width: 'minmax(0, 2fr)', primary: true, cell: (j) => JOB_LABELS[j.name] },
    { key: 'every', header: 'A cada', width: 'minmax(0, 0.8fr)', mobileLabel: 'A cada', cell: (j) => formatDuration(j.everyS * 1000) },
    { key: 'runs', header: 'Execuções', width: 'minmax(0, 0.8fr)', align: 'right', mobileLabel: 'Execuções', cell: (j) => <span className="tnum">{count(j.runs)}</span> },
    {
      key: 'last',
      header: 'Última',
      width: 'minmax(0, 1fr)',
      mobileLabel: 'Última',
      cell: (j) => (j.lastRunAt ? formatAgo(now - new Date(j.lastRunAt).getTime()) : 'ainda não rodou'),
    },
    {
      key: 'ms',
      header: 'Duração',
      width: 'minmax(0, 0.8fr)',
      align: 'right',
      mobileLabel: 'Duração',
      cell: (j) => <span className="tnum">{latencyText(j.lastMs)}</span>,
    },
    {
      key: 'status',
      header: 'Situação',
      width: 'minmax(0, 1.4fr)',
      mobileLabel: 'Situação',
      cell: (j) => (j.lastError ? <Badge tone="orange">Falhou: {j.lastError}</Badge> : <Badge tone="green">OK</Badge>),
    },
  ];
}
