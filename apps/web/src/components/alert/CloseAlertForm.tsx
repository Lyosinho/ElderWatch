/**
 * "Encerrar o alerta" (slide 6, RF15): como a pessoa está, observação opcional e o botão,
 * que só libera depois da escolha. O desfecho "Alarme falso" alimenta a calibração (UC03 4a).
 */
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { g, type AlertDetail, type AlertOutcome } from '@elderwatch/shared';
import { useAlertClose } from '../../api/hooks';
import { Button } from '../Button/Button';
import { Card, CardHeader } from '../Card/Card';
import { useToast } from '../Toast/Toast';
import cardStyles from './alertCard.module.css';
import styles from './CloseAlertForm.module.css';

const OPTIONS: Array<{ value: AlertOutcome; label: string }> = [
  { value: 'ok', label: 'Está bem' },
  { value: 'helped', label: 'Recebeu ajuda' },
  { value: 'false_alarm', label: 'Alarme falso' },
];

export function CloseAlertForm({ alert, className }: { alert: AlertDetail; className?: string }) {
  const [outcome, setOutcome] = useState<AlertOutcome | null>(null);
  const [note, setNote] = useState('');
  const close = useAlertClose();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();
  const p = alert.elder.pronoun;
  const theElder = `${g(p, 'a', 'o')} ${alert.elder.shortName}`;

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!outcome) return;
    const trimmed = note.trim();
    close.mutate(
      { id: alert.id, body: trimmed ? { outcome, note: trimmed } : { outcome } },
      {
        onSuccess: () => {
          toast.show('Alerta encerrado.', 'success');
          navigate(`/pessoas/${alert.elder.id}`);
        },
      },
    );
  };

  return (
    <Card className={`${cardStyles.card} ${className ?? ''}`} aria-labelledby={`${id}-title`}>
      <CardHeader title="Encerrar o alerta" titleId={`${id}-title`} meta={`Quando ${theElder} estiver ${g(p, 'segura', 'seguro')}`} />
      <form className={styles.form} onSubmit={submit} noValidate>
        <fieldset className={styles.options}>
          <legend className="sr-only">Como {p} está</legend>
          {OPTIONS.map((o) => (
            <label key={o.value} className={`${styles.option} ${outcome === o.value ? styles.checked : ''}`}>
              <input
                type="radio"
                name={`${id}-outcome`}
                value={o.value}
                checked={outcome === o.value}
                onChange={() => setOutcome(o.value)}
                className={styles.radio}
              />
              <span className={styles.circle} aria-hidden="true" />
              <span className={styles.optionLabel}>{o.label}</span>
            </label>
          ))}
        </fieldset>
        <label className="sr-only" htmlFor={`${id}-note`}>
          O que aconteceu (opcional)
        </label>
        <textarea
          id={`${id}-note`}
          className={styles.note}
          placeholder="O que aconteceu? Ex.: escorregou no banheiro."
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className={styles.footer}>
          <Button type="submit" variant="primary" size="lg" disabled={!outcome} loading={close.isPending}>
            Encerrar alerta
          </Button>
          {close.isError ? (
            <p className={styles.error} role="alert">
              {close.error.message}
            </p>
          ) : (
            !outcome && <p className={styles.hint}>Escolha como {p} está para encerrar.</p>
          )}
        </div>
      </form>
    </Card>
  );
}
