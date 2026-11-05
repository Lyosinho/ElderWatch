/**
 * Vínculo e acesso (administrador): pessoa vinculada, ativar/desativar (com as regras RN04,
 * RN05 e o consentimento explicadas quando o servidor recusa), modo de teste, código de acesso
 * e exclusão.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatDayMonth, type DeviceDetail, type PersonSummary } from '@elderwatch/shared';
import { Badge } from '../../components/Badge/Badge';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { FieldError, SelectField, Switch } from '../../components/Field/Field';
import { cx } from '../../lib/cx';
import { deviceStatusBadge } from '../Devices/deviceText';
import { activationHint, type DeviceAdmin } from './useDeviceAdmin';
import styles from './DeviceDetail.module.css';

interface AccessCardProps {
  device: DeviceDetail;
  people: PersonSummary[];
  admin: DeviceAdmin;
  className?: string;
}

export function AccessCard({ device, people, admin, className }: AccessCardProps) {
  const [elderId, setElderId] = useState<string>(device.elder?.id ?? '');
  useEffect(() => setElderId(device.elder?.id ?? ''), [device.elder?.id]);
  const status = deviceStatusBadge(device);
  const error = admin.error;
  const hint = error ? activationHint(error.code) : null;

  const elderOptions = [
    { value: '', label: 'Sem vínculo' },
    ...[...people]
      .sort((a, b) => a.elder.name.localeCompare(b.elder.name, 'pt-BR'))
      .map((p) => {
        const other = p.device && p.device.id !== device.id ? p.device : null;
        return {
          value: p.elder.id,
          label: other ? `${p.elder.name} (já usa a ${other.serial})` : p.elder.name,
          disabled: !!other,
        };
      }),
  ];
  const linkChanged = elderId !== (device.elder?.id ?? '');

  return (
    <Card id="vinculo" className={cx(styles.wideCard, className)} aria-labelledby="ew-device-access">
      <CardHeader title="Vínculo e acesso" titleId="ew-device-access" meta={<Badge tone={status.tone}>{status.label}</Badge>} />
      <div className={styles.accessRows}>
        <section className={styles.accessRow} aria-labelledby="ew-access-person">
          <div className={styles.accessText}>
            <p id="ew-access-person" className={styles.accessTitle}>
              Pessoa vinculada
            </p>
            <p className={styles.accessHelp}>Cada pulseira acompanha exatamente uma pessoa (RN04).</p>
          </div>
          <div className={styles.accessControl}>
            <SelectField
              aria-labelledby="ew-access-person"
              value={elderId}
              onChange={(e) => {
                setElderId(e.target.value);
                admin.actions.clearError();
              }}
              options={elderOptions}
            />
            <Button
              variant="primary"
              disabled={!linkChanged || admin.busy}
              onClick={() => (elderId ? admin.actions.link(elderId) : admin.actions.askUnlink())}
            >
              Salvar vínculo
            </Button>
          </div>
        </section>

        <section className={styles.accessRow} aria-labelledby="ew-access-status">
          <div className={styles.accessText}>
            <p id="ew-access-status" className={styles.accessTitle}>
              {device.status === 'active' ? 'Pulseira ativa' : 'Pulseira desativada'}
            </p>
            <p className={styles.accessHelp}>
              {device.status === 'active'
                ? `Avisando quem cuida${device.activatedAt ? ` desde ${formatDayMonth(device.activatedAt)}` : ''}.`
                : 'Para ativar, a pessoa precisa de um cuidador, de um contato de emergência (RN05) e do consentimento registrado.'}
            </p>
          </div>
          <div className={styles.accessControl}>
            {device.status === 'active' ? (
              <Button variant="danger" onClick={admin.actions.askDeactivate} disabled={admin.busy}>
                Desativar
              </Button>
            ) : (
              <Button variant="primary" onClick={admin.actions.activate} disabled={admin.busy || !device.elder}>
                Ativar pulseira
              </Button>
            )}
          </div>
        </section>

        <section className={styles.accessRow} aria-labelledby="ew-access-test">
          <div className={styles.accessText}>
            <p id="ew-access-test" className={styles.accessTitle}>
              Modo de teste
            </p>
            <p className={styles.accessHelp}>
              Para os testes de aceite: os alertas aparecem no painel marcados como teste e não enviam SMS nem notificações aos
              contatos.
            </p>
          </div>
          <div className={styles.accessControl}>
            <Switch
              label={device.testMode ? 'Ligado' : 'Desligado'}
              checked={device.testMode}
              disabled={admin.busy}
              onChange={(e) => admin.actions.setTestMode(e.target.checked)}
              className={styles.accessSwitch}
            />
          </div>
        </section>

        <section className={styles.accessRow} aria-labelledby="ew-access-token">
          <div className={styles.accessText}>
            <p id="ew-access-token" className={styles.accessTitle}>
              Código de acesso
            </p>
            <p className={styles.accessHelp}>
              Termina em <span className={styles.mono}>…{device.tokenHint}</span>. Gerar outro invalida o atual na hora.
            </p>
          </div>
          <div className={styles.accessControl}>
            <Button onClick={admin.actions.askRotate} disabled={admin.busy}>
              Gerar novo código
            </Button>
          </div>
        </section>

        <section className={styles.accessRow} aria-labelledby="ew-access-delete">
          <div className={styles.accessText}>
            <p id="ew-access-delete" className={styles.accessTitle}>
              Excluir pulseira
            </p>
            <p className={styles.accessHelp}>
              {device.status === 'active' ? 'Desative a pulseira antes de excluir.' : 'Apaga o cadastro; os alertas registrados continuam no histórico.'}
            </p>
          </div>
          <div className={styles.accessControl}>
            <Button variant="danger" onClick={admin.actions.askDelete} disabled={admin.busy || device.status === 'active'}>
              Excluir
            </Button>
          </div>
        </section>
      </div>
      {error && (
        <div className={styles.accessError}>
          <FieldError>{error.message}</FieldError>
          {hint && (
            <Link to={hint.href} className={styles.inlineLink}>
              {hint.text}
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
