/**
 * Ações do herói de alerta: ligar para a pessoa, ligar para o SAMU e "Estou a caminho".
 * As ligações abrem o discador (`tel:`) e registram a ação na linha do tempo do alerta.
 */
import { Ambulance, Car, Check, Phone } from 'lucide-react';
import { useNavigate } from 'react-router';
import { DEFAULTS, type AlertDetail } from '@elderwatch/shared';
import { useAlertCall, useAlertOnTheWay } from '../../api/hooks';
import { Button, type ButtonSize } from '../Button/Button';
import { useToast } from '../Toast/Toast';
import { actorName } from './alertText';
import styles from './AlertActions.module.css';

interface AlertActionsProps {
  alert: AlertDetail;
  meId: string;
  /** Mostra o botão "Estou a caminho" (o detalhe já assumido omite). */
  showOnTheWay: boolean;
  /** Para onde ir depois de "Estou a caminho" (padrão: o detalhe do alerta). */
  afterOnTheWay?: string | null;
  size?: ButtonSize;
  layout?: 'row' | 'stack';
  className?: string;
}

export function AlertActions({ alert, meId, showOnTheWay, afterOnTheWay, size = 'lg', layout = 'row', className }: AlertActionsProps) {
  const call = useAlertCall();
  const onTheWay = useAlertOnTheWay();
  const navigate = useNavigate();
  const toast = useToast();
  const iconSize = size === 'xl' ? 22 : 18;
  const stroke = size === 'xl' ? 1.9 : 1.85;
  const name = alert.elder.shortName;

  const logCall = (target: 'elder' | 'samu') => {
    call.mutate({ id: alert.id, body: { target } });
  };

  const assume = () => {
    onTheWay.mutate(alert.id, {
      onSuccess: () => {
        const to = afterOnTheWay === undefined ? `/alertas/${alert.id}` : afterOnTheWay;
        if (to) navigate(to);
      },
      onError: (err) => toast.show(err.message, 'error'),
    });
  };

  const acked = alert.ack;
  return (
    <div className={`${styles.actions} ${layout === 'stack' ? styles.stack : ''} ${size === 'xl' ? styles.xl : ''} ${className ?? ''}`}>
      {alert.elder.phone ? (
        <Button
          variant="heroWhite"
          size={size}
          block={layout === 'stack'}
          href={`tel:${alert.elder.phone}`}
          onClick={() => logCall('elder')}
          icon={<Phone size={iconSize} strokeWidth={stroke} aria-hidden="true" />}
        >
          Ligar para {name}
        </Button>
      ) : (
        <Button variant="heroWhite" size={size} block={layout === 'stack'} disabled icon={<Phone size={iconSize} strokeWidth={stroke} aria-hidden="true" />}>
          Sem telefone {alert.elder.pronoun === 'ela' ? 'dela' : 'dele'}
        </Button>
      )}
      <Button
        variant="heroOutline"
        size={size}
        block={layout === 'stack'}
        href={`tel:${DEFAULTS.samuPhone}`}
        onClick={() => logCall('samu')}
        icon={<Ambulance size={iconSize} strokeWidth={stroke} aria-hidden="true" />}
      >
        Ligar para o SAMU, {DEFAULTS.samuPhone}
      </Button>
      {showOnTheWay &&
        (acked ? (
          <Button
            variant="heroDark"
            size={size}
            block={layout === 'stack'}
            disabled
            className={styles.done}
            icon={<Check size={iconSize} strokeWidth={stroke} aria-hidden="true" />}
          >
            {actorName(acked.by, meId)} está a caminho
          </Button>
        ) : (
          <Button
            variant="heroDark"
            size={size}
            block={layout === 'stack'}
            onClick={assume}
            loading={onTheWay.isPending}
            icon={<Car size={iconSize} strokeWidth={stroke} aria-hidden="true" />}
          >
            Estou a caminho
          </Button>
        ))}
    </div>
  );
}
