/**
 * Versões de firmware (RF18, administrador): enviar uma versão nova (o arquivo é conferido no
 * navegador e no servidor), publicar para que as pulseiras se atualizem sozinhas, retirar e
 * acompanhar o resultado em cada pulseira.
 */
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileUp, ShieldCheck, Upload } from 'lucide-react';
import { formatDayMonthTime, type FirmwareRelease } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useDeleteFirmware, useFirmware, usePublishFirmware, useRetireFirmware } from '../../api/hooks';
import { qk } from '../../api/keys';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { FieldError, TextArea, TextField } from '../../components/Field/Field';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { useToast } from '../../components/Toast/Toast';
import { ConfirmModal } from '../../components/admin/ConfirmModal';
import { DataTable, type DataColumn } from '../../components/admin/DataTable';
import { CopyButton } from '../../components/admin/TokenReveal';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import { cx } from '../../lib/cx';
import { compareVersions } from '../Devices/deviceText';
import {
  formatBytes,
  inspectFirmwareFile,
  uploadFirmwareXhr,
  versionFromFileName,
  versionMismatch,
  type FirmwareInspection,
} from './firmwareFile';
import styles from './FirmwarePage.module.css';

/** Mensagens do servidor para erros de validação do binário, em linguagem simples. */
const UPLOAD_ERRORS: Record<string, string> = {
  invalid_image: 'Este arquivo não é um firmware de ESP32-C3.',
  wrong_chip: 'Este firmware foi compilado para outro chip, não para o ESP32-C3.',
  file_too_large: 'O arquivo passa do tamanho da partição da pulseira.',
  missing_version_marker: 'O arquivo não tem a marca de versão do ElderWatch.',
  empty_file: 'O arquivo está vazio.',
};

export default function FirmwarePage() {
  const { me } = useSession();
  if (me.user.role !== 'admin') {
    return (
      <div className={styles.page}>
        <PageHeader title="Versões de firmware" subtitle="Só a equipe do ElderWatch envia e publica versões de firmware." />
        <Card className={styles.firstCard}>
          <EmptyState
            title="Acesso da equipe"
            action={
              <Button href="/pulseiras" icon={<ArrowLeft size={18} strokeWidth={1.75} />}>
                Voltar para as pulseiras
              </Button>
            }
          >
            As pulseiras se atualizam sozinhas quando a equipe publica uma versão nova.
          </EmptyState>
        </Card>
      </div>
    );
  }
  return <FirmwareAdmin />;
}

function FirmwareAdmin() {
  const releases = useFirmware();
  const list = [...(releases.data ?? [])].sort((a, b) => compareVersions(b.version, a.version));
  return (
    <div className={styles.page}>
      <PageHeader
        title="Versões de firmware"
        subtitle="Publique uma versão para que as pulseiras se atualizem pela rede, sem cabo."
        aside={
          <div className={styles.actions}>
            <Button size="lg" href="/pulseiras" icon={<ArrowLeft size={18} strokeWidth={1.75} />} className={styles.headerButton}>
              Pulseiras
            </Button>
          </div>
        }
      />
      <UploadCard existing={list} />
      <ReleasesCard releases={list} loading={releases.isPending} error={releases.isError ? releases.error.message : null} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enviar nova versão
// ---------------------------------------------------------------------------

function UploadCard({ existing }: { existing: FirmwareRelease[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<FirmwareInspection | null>(null);
  const [version, setVersion] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ file?: string; version?: string; form?: string }>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const toast = useToast();

  const upload = useMutation({
    mutationFn: (input: { version: string; notes: string; file: File }) => uploadFirmwareXhr(input, setProgress),
    onSuccess: (rel) => {
      void qc.invalidateQueries({ queryKey: qk.firmware });
      toast.show(`Versão ${rel.version} enviada como rascunho. Publique quando quiser liberar.`, 'success');
      setFile(null);
      setInspection(null);
      setVersion('');
      setNotes('');
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    },
    onError: (err) => {
      setProgress(null);
      const code = err instanceof ApiError ? err.code : '';
      if (code === 'version_mismatch' || code === 'invalid_version' || code === 'version_exists') setErrors({ version: err.message });
      else if (UPLOAD_ERRORS[code]) setErrors({ file: UPLOAD_ERRORS[code] });
      else setErrors({ form: err.message });
    },
  });

  const choose = async (f: File | null) => {
    setErrors({});
    setFile(f);
    setInspection(null);
    if (!f) return;
    const r = await inspectFirmwareFile(f);
    setInspection(r);
    if (!r.ok) setErrors({ file: r.error ?? 'Arquivo inválido.' });
    const guess = r.markerVersion ?? versionFromFileName(f.name);
    if (guess && !version.trim()) setVersion(guess);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void choose(e.dataTransfer.files?.[0] ?? null);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!file) next.file = 'Escolha o arquivo .bin da versão.';
    else if (inspection && !inspection.ok) next.file = inspection.error ?? 'Arquivo inválido.';
    const v = version.trim();
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)) next.version = 'Use uma versão no formato 1.2.3.';
    else if (existing.some((r) => r.version === v)) next.version = `A versão ${v} já foi enviada.`;
    else {
      const mismatch = versionMismatch(v, inspection?.markerVersion ?? null);
      if (mismatch) next.version = mismatch;
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || !file) return;
    setProgress(0);
    upload.mutate({ version: v, notes, file });
  };

  return (
    <Card className={styles.firstCard} aria-labelledby="ew-fw-upload">
      <CardHeader title="Enviar nova versão" titleId="ew-fw-upload" meta="A versão fica em rascunho até você publicar" />
      <form className={styles.uploadGrid} onSubmit={onSubmit} noValidate>
        <div className={styles.dropColumn}>
          <label
            className={cx(styles.drop, dragging && styles.dropActive, errors.file && styles.dropInvalid, file && inspection?.ok && styles.dropReady)}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".bin,application/octet-stream"
              className={styles.fileInput}
              onChange={(e) => void choose(e.target.files?.[0] ?? null)}
              aria-describedby={errors.file ? 'ew-fw-file-error' : 'ew-fw-file-help'}
            />
            <span className={styles.dropIcon} aria-hidden="true">
              {file && inspection?.ok ? <ShieldCheck size={22} strokeWidth={1.75} /> : <FileUp size={22} strokeWidth={1.75} />}
            </span>
            {file ? (
              <>
                <span className={styles.dropTitle}>{file.name}</span>
                <span className={styles.dropText}>
                  {formatBytes(file.size)}
                  {inspection?.ok && inspection.markerVersion ? ` · versão ${inspection.markerVersion} gravada no arquivo` : ''}
                </span>
                <span className={styles.dropLink}>Trocar arquivo</span>
              </>
            ) : (
              <>
                <span className={styles.dropTitle}>Arraste o arquivo .bin para cá</span>
                <span id="ew-fw-file-help" className={styles.dropText}>
                  ou clique para escolher (firmware.bin gerado pelo PlatformIO, até 1,75 MB)
                </span>
              </>
            )}
          </label>
          {errors.file && <FieldError id="ew-fw-file-error">{errors.file}</FieldError>}
        </div>
        <div className={styles.fields}>
          <TextField
            label="Versão"
            placeholder="1.0.4"
            value={version}
            onChange={(e) => {
              setVersion(e.target.value);
              setErrors((x) => ({ ...x, version: undefined }));
            }}
            error={errors.version}
            hint="Precisa ser igual à versão gravada no arquivo."
            inputMode="decimal"
            autoComplete="off"
          />
          <TextArea
            label="O que mudou (opcional)"
            placeholder="Ex.: ajuste no limiar de impacto depois das quedas simuladas."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={500}
          />
          {progress !== null && (
            <div className={styles.progress} role="status" aria-live="polite">
              <ProgressBar value={progress * 100} tone="ink" height={6} label="Envio do firmware" />
              <span className={styles.progressText}>{progress < 1 ? `Enviando… ${Math.round(progress * 100)}%` : 'Conferindo o arquivo no servidor…'}</span>
            </div>
          )}
          {errors.form && <FieldError>{errors.form}</FieldError>}
          <Button type="submit" variant="primary" icon={<Upload size={18} strokeWidth={1.75} />} loading={upload.isPending} className={styles.submit}>
            Enviar
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Versões
// ---------------------------------------------------------------------------

type Pending = { kind: 'publish' | 'retire' | 'delete'; release: FirmwareRelease } | null;

const STATUS_BADGE: Record<FirmwareRelease['status'], { label: string; tone: 'green' | 'neutral' }> = {
  draft: { label: 'Rascunho', tone: 'neutral' },
  published: { label: 'Publicada', tone: 'green' },
  retired: { label: 'Retirada', tone: 'neutral' },
};

/** "3 atualizadas · 1 revertida · 1 em andamento" (só o que aconteceu). */
export function releaseResultText(s: FirmwareRelease['stats']): string {
  const parts = [
    s.succeeded ? (s.succeeded === 1 ? '1 atualizada' : `${s.succeeded} atualizadas`) : null,
    s.failed ? (s.failed === 1 ? '1 falhou' : `${s.failed} falharam`) : null,
    s.rolledBack ? (s.rolledBack === 1 ? '1 revertida' : `${s.rolledBack} revertidas`) : null,
    s.inProgress ? `${s.inProgress} em andamento` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Ainda não instalada';
}

function ReleasesCard({ releases, loading, error }: { releases: FirmwareRelease[]; loading: boolean; error: string | null }) {
  const [pending, setPending] = useState<Pending>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const publish = usePublishFirmware();
  const retire = useRetireFirmware();
  const remove = useDeleteFirmware();
  const toast = useToast();
  const busy = publish.isPending || retire.isPending || remove.isPending;

  const run = () => {
    if (!pending) return;
    const { kind, release } = pending;
    const done = (text: string) => {
      toast.show(text, 'success');
      setPending(null);
    };
    const onError = (err: Error) => setActionError(err.message);
    setActionError(null);
    if (kind === 'publish') publish.mutate(release.id, { onSuccess: () => done(`Versão ${release.version} publicada.`), onError });
    if (kind === 'retire') retire.mutate(release.id, { onSuccess: () => done(`Versão ${release.version} retirada.`), onError });
    if (kind === 'delete') remove.mutate(release.id, { onSuccess: () => done(`Rascunho ${release.version} excluído.`), onError });
  };

  const columns: Array<DataColumn<FirmwareRelease>> = [
    {
      key: 'version',
      header: 'Versão',
      width: 'minmax(0, 210fr)',
      primary: true,
      cell: (r) => (
        <span className={styles.stack}>
          <span className={styles.version}>{r.version}</span>
          <span className={styles.sub} title={r.notes ?? undefined}>
            {r.notes ?? 'Sem notas'}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      width: 'minmax(0, 116fr)',
      mobileLabel: 'Situação',
      cell: (r) => (
        <Badge tone={STATUS_BADGE[r.status].tone} ring={r.status !== 'retired'}>
          {STATUS_BADGE[r.status].label}
        </Badge>
      ),
    },
    { key: 'size', header: 'Tamanho', width: 'minmax(0, 86fr)', mobileLabel: 'Tamanho', cell: (r) => <span className="tnum">{formatBytes(r.sizeBytes)}</span> },
    {
      key: 'sha',
      header: 'SHA-256',
      width: 'minmax(0, 128fr)',
      mobileLabel: 'SHA-256',
      interactive: true,
      cell: (r) => (
        <span className={styles.sha}>
          <code title={r.sha256}>{r.sha256.slice(0, 8)}…</code>
          <CopyButton text={r.sha256} label="Copiar o SHA-256" iconOnly />
        </span>
      ),
    },
    {
      key: 'sent',
      header: 'Enviada',
      width: 'minmax(0, 150fr)',
      mobileLabel: 'Enviada',
      cell: (r) => (
        <span className={styles.stack}>
          <span className="tnum">{formatDayMonthTime(r.createdAt)}</span>
          <span className={styles.sub}>{r.uploadedBy?.name ?? 'Equipe'}</span>
        </span>
      ),
    },
    {
      key: 'result',
      header: 'Resultado',
      width: 'minmax(0, 210fr)',
      mobileLabel: 'Resultado',
      cell: (r) => (
        <span className={styles.stack}>
          <span>{releaseResultText(r.stats)}</span>
          <span className={styles.sub}>
            {r.stats.devicesOnVersion === 1 ? '1 pulseira nesta versão' : `${r.stats.devicesOnVersion} pulseiras nesta versão`}
          </span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Ações</span>,
      width: 'minmax(0, 150fr)',
      align: 'right',
      interactive: true,
      cell: (r) => (
        <span className={styles.rowActions}>
          {r.status === 'draft' && (
            <>
              <Button size="sm" variant="primary" onClick={() => setPending({ kind: 'publish', release: r })}>
                Publicar
              </Button>
              <Button size="sm" variant="danger" onClick={() => setPending({ kind: 'delete', release: r })}>
                Excluir
              </Button>
            </>
          )}
          {r.status === 'published' && (
            <Button size="sm" variant="danger" onClick={() => setPending({ kind: 'retire', release: r })}>
              Retirar
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <Card className={styles.card} aria-labelledby="ew-fw-list">
      <CardHeader
        title="Versões"
        titleId="ew-fw-list"
        meta={releases.length ? `${releases.length} ${releases.length === 1 ? 'versão' : 'versões'} · a mais nova publicada é oferecida às pulseiras` : undefined}
      />
      {loading && (
        <div className={styles.skeleton}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={36} />
          ))}
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          Não foi possível carregar as versões. {error}
        </p>
      )}
      {!loading && !error && releases.length === 0 && (
        <EmptyState title="Nenhuma versão enviada">Envie o firmware.bin compilado no projeto firmware/ para começar.</EmptyState>
      )}
      {releases.length > 0 && (
        <DataTable
          ariaLabel="Versões de firmware"
          columns={columns}
          rows={releases}
          rowKey={(r) => r.id}
          muted={(r) => r.status === 'retired'}
          density="comfortable"
          listBelow={900}
        />
      )}
      <ConfirmModal
        open={pending?.kind === 'publish'}
        title={`Publicar a versão ${pending?.release.version ?? ''}?`}
        description="As pulseiras com versão mais antiga vão se atualizar sozinhas na próxima comunicação, quando estiverem com bateria acima de 40% e sem alerta aberto."
        confirmLabel="Publicar"
        busy={busy}
        error={actionError}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
      <ConfirmModal
        open={pending?.kind === 'retire'}
        title={`Retirar a versão ${pending?.release.version ?? ''}?`}
        description="Ela deixa de ser oferecida às pulseiras e atualizações pendentes com ela são canceladas. Quem já atualizou continua nela até receber outra versão."
        confirmLabel="Retirar"
        tone="danger"
        busy={busy}
        error={actionError}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
      <ConfirmModal
        open={pending?.kind === 'delete'}
        title={`Excluir o rascunho ${pending?.release.version ?? ''}?`}
        description="O arquivo é apagado do servidor. Só dá para excluir versões que nunca foram enviadas a uma pulseira."
        confirmLabel="Excluir"
        tone="danger"
        busy={busy}
        error={actionError}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
    </Card>
  );
}
