/**
 * Card "Quem recebe os alertas" (RF16): os contatos de emergência de todas as pessoas
 * acompanhadas, agrupados por contato. "Adicionar" e clique na linha abrem o formulário.
 */
import { useState } from 'react';
import { Lock, UserPlus } from 'lucide-react';
import { describeContact, initials, type OverviewPerson, type Recipient } from '@elderwatch/shared';
import { Avatar } from '../../components/Avatar/Avatar';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { cx } from '../../lib/cx';
import { RecipientModal } from './RecipientModal';
import { ADMIN_ONLY_CONTACT } from './recipientForm';
import styles from './RecipientsCard.module.css';

interface RecipientsCardProps {
  recipients: Recipient[];
  people: OverviewPerson[];
  className?: string;
}

export function RecipientsCard({ recipients, people, className }: RecipientsCardProps) {
  const [editing, setEditing] = useState<Recipient | 'new' | null>(null);
  return (
    <Card className={cx(styles.card, className)} aria-labelledby="ew-recipients-title">
      <header className={styles.header}>
        <h2 id="ew-recipients-title" className={styles.title}>
          Quem recebe os alertas
        </h2>
        <Button icon={<UserPlus size={18} strokeWidth={1.75} />} onClick={() => setEditing('new')} className={styles.add}>
          Adicionar
        </Button>
      </header>
      {recipients.length === 0 ? (
        <EmptyState title="Ninguém recebe os alertas ainda">Cadastre pelo menos um contato para ativar a pulseira.</EmptyState>
      ) : (
        <ul className={styles.list}>
          {recipients.map((r) => (
            <li key={r.key}>
              {r.readOnly ? (
                <div className={cx(styles.row, styles.rowStatic)} title={ADMIN_ONLY_CONTACT}>
                  <RecipientRowContent recipient={r} />
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => setEditing(r)}
                  aria-label={`Editar ${r.name}`}
                >
                  <RecipientRowContent recipient={r} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RecipientModal
          open
          recipient={editing === 'new' ? null : editing}
          people={people}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function RecipientRowContent({ recipient: r }: { recipient: Recipient }) {
  return (
    <>
      <Avatar initials={initials(r.name)} size={36} className={styles.avatar} />
      <span className={styles.text}>
        <span className={styles.name}>
          {r.name}
          {r.isMe && <span className={styles.me}>, você</span>}
          {r.readOnly && (
            <>
              <Lock size={14} strokeWidth={2} className={styles.lock} aria-hidden="true" />
              <span className="sr-only">, administração</span>
            </>
          )}
        </span>
        <span className={styles.sub}>{describeContact(r)}</span>
      </span>
      <Badge tone={r.active ? 'green' : 'neutral'} className={styles.badge}>
        {r.active ? 'Ativo' : 'Pausado'}
      </Badge>
    </>
  );
}
