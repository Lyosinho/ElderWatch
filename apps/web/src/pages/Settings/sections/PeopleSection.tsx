/**
 * Pessoas acompanhadas: dados de cuidado (telefone, endereço, como entrar, Wi-Fi da casa, faixa
 * normal), consentimento (LGPD, exigido para ativar a pulseira) e — para administradores —
 * cadastro, exportação dos dados (portabilidade) e exclusão definitiva.
 */
import { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { formatDayMonth, type PersonSummary } from '@elderwatch/shared';
import { elderExportUrl, useDeleteElder, useElder, usePeople, useRevokeConsent } from '../../../api/hooks';
import { Avatar } from '../../../components/Avatar/Avatar';
import { Badge } from '../../../components/Badge/Badge';
import { Button } from '../../../components/Button/Button';
import { Card, CardHeader } from '../../../components/Card/Card';
import { EmptyState } from '../../../components/EmptyState/EmptyState';
import { Skeleton } from '../../../components/Skeleton/Skeleton';
import { useToast } from '../../../components/Toast/Toast';
import { ActionMenu } from '../../../components/admin/ActionMenu';
import { ConfirmModal } from '../../../components/admin/ConfirmModal';
import { useSession } from '../../../layout/session';
import { ConsentModal, ElderModal } from './ElderModal';
import s from '../settings.module.css';

export function PeopleSection() {
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  const people = usePeople();
  const [creating, setCreating] = useState(false);
  const list = people.data?.people ?? [];
  return (
    <Card className={s.card} aria-labelledby="ew-people">
      <CardHeader
        title="Pessoas acompanhadas"
        titleId="ew-people"
        meta={isAdmin ? undefined : list.length === 1 ? '1 pessoa' : `${list.length} pessoas`}
        action={
          isAdmin ? (
            <Button icon={<Plus size={18} strokeWidth={1.75} />} onClick={() => setCreating(true)}>
              Adicionar pessoa
            </Button>
          ) : undefined
        }
      />
      <p className={s.lead}>Os dados de cuidado aparecem na tela de socorro: endereço, como entrar na casa e o telefone para ligar.</p>
      {people.isPending && (
        <div className={s.skeletonList}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={40} />
          ))}
        </div>
      )}
      {people.data && list.length === 0 && (
        <EmptyState title="Ninguém acompanhado ainda">
          {isAdmin ? 'Adicione a primeira pessoa para vincular a pulseira e os contatos.' : 'Quando a equipe vincular você a uma pessoa, ela aparece aqui.'}
        </EmptyState>
      )}
      {list.length > 0 && (
        <ul className={s.list}>
          {list.map((p) => (
            <li key={p.elder.id}>
              <PersonRow person={p} isAdmin={isAdmin} />
            </li>
          ))}
        </ul>
      )}
      {creating && <ElderModal open mode="create" onClose={() => setCreating(false)} />}
    </Card>
  );
}

function PersonRow({ person, isAdmin }: { person: PersonSummary; isAdmin: boolean }) {
  const detail = useElder(person.elder.id);
  const [editing, setEditing] = useState(false);
  const [consenting, setConsenting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const remove = useDeleteElder();
  const revoke = useRevokeConsent(person.elder.id);
  const toast = useToast();
  const e = detail.data?.elder;
  const sub = e
    ? [`${e.age} anos`, e.addressLine ? [e.addressLine, e.district].filter(Boolean).join(', ') : 'sem endereço cadastrado'].join(' · ')
    : [`${person.elder.age} anos`, person.elder.livingSituation].filter(Boolean).join(', ');

  return (
    <div className={s.row}>
      <Avatar initials={person.elder.initials} size={40} />
      <span className={s.rowText}>
        <span className={s.rowName}>{person.elder.name}</span>
        <span className={s.rowSub}>{sub}</span>
      </span>
      <span className={s.rowEnd}>
        {detail.isPending ? (
          <Skeleton width={120} height={27} radius={14} />
        ) : e?.consentAt ? (
          <Badge tone="green">Consentimento em {formatDayMonth(e.consentAt)}</Badge>
        ) : (
          <Button size="sm" onClick={() => setConsenting(true)}>
            Registrar consentimento
          </Button>
        )}
        <Button size="sm" onClick={() => setEditing(true)} disabled={!e}>
          Editar
        </Button>
        {isAdmin && (
          <ActionMenu
            ariaLabel={`Mais ações de ${person.elder.name}`}
            items={[
              {
                label: 'Exportar dados (JSON)',
                icon: <Download size={17} strokeWidth={1.75} />,
                onSelect: () => {
                  window.location.href = elderExportUrl(person.elder.id);
                },
              },
              {
                label: 'Excluir dados da pessoa',
                icon: <Trash2 size={17} strokeWidth={1.75} />,
                danger: true,
                onSelect: () => {
                  setDeleteError(null);
                  setDeleting(true);
                },
              },
            ]}
          />
        )}
      </span>
      {editing && e && (
        <ElderModal
          open
          mode="edit"
          elder={e}
          isAdmin={isAdmin}
          onClose={() => setEditing(false)}
          onConsent={() => setConsenting(true)}
          onRevokeConsent={() => {
            setRevokeError(null);
            setRevoking(true);
          }}
        />
      )}
      {consenting && <ConsentModal open elderId={person.elder.id} elderName={person.elder.name} onClose={() => setConsenting(false)} />}
      <ConfirmModal
        open={revoking}
        title={`Revogar o consentimento de ${person.elder.name}?`}
        description="A pulseira para de monitorar na hora: quedas, pedidos de socorro e batimentos deixam de ser registrados até um novo consentimento. O que já foi guardado fica até a exclusão."
        confirmLabel="Revogar"
        tone="danger"
        busy={revoke.isPending}
        error={revokeError}
        onClose={() => setRevoking(false)}
        onConfirm={() =>
          revoke.mutate(undefined, {
            onSuccess: () => {
              setRevoking(false);
              toast.show(`Consentimento de ${person.elder.name} revogado.`, 'success');
            },
            onError: (err) => setRevokeError(err.message),
          })
        }
      />
      <ConfirmModal
        open={deleting}
        title={`Excluir todos os dados de ${person.elder.name}?`}
        description="Apaga leituras, alertas, contatos e o consentimento. Não dá para desfazer. Antes, desvincule a pulseira. Se quiser guardar uma cópia, exporte os dados primeiro."
        confirmLabel="Excluir definitivamente"
        tone="danger"
        requireText={person.elder.name}
        busy={remove.isPending}
        error={deleteError}
        onClose={() => setDeleting(false)}
        onConfirm={() =>
          remove.mutate(person.elder.id, {
            onSuccess: () => {
              setDeleting(false);
              toast.show(`Dados de ${person.elder.name} excluídos.`, 'success');
            },
            onError: (err) => setDeleteError(err.message),
          })
        }
      />
    </div>
  );
}
