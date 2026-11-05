/**
 * Ações administrativas da pulseira, compartilhadas pelo menu do cabeçalho e pelo card
 * "Vínculo e acesso": gerar novo token, vincular/desvincular, ativar/desativar, modo de teste
 * e excluir. Os modais de confirmação ficam aqui para não duplicar.
 */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { DeviceDetail, DeviceTokenResponse, DeviceUpdate } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useDeleteDevice, useRotateDeviceToken, useUpdateDevice } from '../../api/hooks';
import { Button } from '../../components/Button/Button';
import { Modal } from '../../components/Modal/Modal';
import { useToast } from '../../components/Toast/Toast';
import { ConfirmModal } from '../../components/admin/ConfirmModal';
import { TokenReveal } from '../../components/admin/TokenReveal';
import { deviceOwner } from '../Devices/deviceText';

type Pending = null | 'rotate' | 'unlink' | 'deactivate' | 'delete';

/** Dica de onde resolver cada regra que impede a ativação (mensagens 409 do servidor). */
export function activationHint(code: string): { text: string; href: string } | null {
  switch (code) {
    case 'no_contact':
      return { text: 'Cadastrar contato de emergência', href: '/ajustes#contatos' };
    case 'no_consent':
      return { text: 'Registrar o consentimento', href: '/ajustes#pessoas' };
    case 'no_caregiver':
      return { text: 'Vincular um cuidador', href: '/ajustes#usuarios' };
    default:
      return null;
  }
}

export interface DeviceAdminError {
  message: string;
  code: string;
}

export function useDeviceAdmin(device: DeviceDetail | undefined) {
  const [pending, setPending] = useState<Pending>(null);
  const [token, setToken] = useState<DeviceTokenResponse | null>(null);
  const [error, setError] = useState<DeviceAdminError | null>(null);
  const update = useUpdateDevice(device?.id ?? '');
  const rotate = useRotateDeviceToken(device?.id ?? '');
  const remove = useDeleteDevice();
  const toast = useToast();
  const navigate = useNavigate();

  const fail = (err: Error) => setError({ message: err.message, code: err instanceof ApiError ? err.code : 'error' });

  const patch = (body: DeviceUpdate, success: string, after?: () => void) => {
    setError(null);
    update.mutate(body, {
      onSuccess: () => {
        toast.show(success, 'success');
        after?.();
      },
      onError: (err) => {
        fail(err);
        after?.();
      },
    });
  };

  const actions = {
    askRotate: () => setPending('rotate'),
    askUnlink: () => setPending('unlink'),
    askDeactivate: () => setPending('deactivate'),
    askDelete: () => setPending('delete'),
    activate: () => patch({ status: 'active' }, 'Pulseira ativada.'),
    setTestMode: (on: boolean) => patch({ testMode: on }, on ? 'Modo de teste ligado.' : 'Modo de teste desligado.'),
    link: (elderId: string | null) =>
      patch({ elderId }, elderId ? 'Pulseira vinculada.' : 'Pulseira desvinculada.'),
    clearError: () => setError(null),
  };

  const close = () => setPending(null);
  let modals: ReactNode = null;
  if (device) {
    const owner = device.elder ? ` ${deviceOwner(device)}` : '';
    modals = (
      <>
        <ConfirmModal
          open={pending === 'rotate'}
          title="Gerar novo código de acesso?"
          description={`O código atual da pulseira ${device.serial} para de funcionar na hora. Você vai precisar gravar o novo pelo console serial.`}
          confirmLabel="Gerar novo código"
          busy={rotate.isPending}
          onClose={close}
          onConfirm={() =>
            rotate.mutate(undefined, {
              onSuccess: (res) => {
                setPending(null);
                setToken(res);
              },
              onError: (err) => {
                setPending(null);
                fail(err);
              },
            })
          }
        />
        <ConfirmModal
          open={pending === 'unlink'}
          title={`Desvincular a pulseira${owner}?`}
          description="Ela deixa de ser acompanhada no painel e os alertas param de chegar. O histórico da pessoa continua guardado."
          confirmLabel="Desvincular"
          tone="danger"
          busy={update.isPending}
          onClose={close}
          onConfirm={() => patch({ elderId: null }, 'Pulseira desvinculada.', close)}
        />
        <ConfirmModal
          open={pending === 'deactivate'}
          title={`Desativar a pulseira${owner}?`}
          description="Enquanto estiver desativada, quedas e pedidos de socorro desta pulseira não avisam ninguém."
          confirmLabel="Desativar"
          tone="danger"
          busy={update.isPending}
          onClose={close}
          onConfirm={() => patch({ status: 'inactive' }, 'Pulseira desativada.', close)}
        />
        <ConfirmModal
          open={pending === 'delete'}
          title={`Excluir a pulseira ${device.serial}?`}
          description="O cadastro e o código de acesso são apagados. Os alertas já registrados continuam no histórico."
          confirmLabel="Excluir pulseira"
          tone="danger"
          requireText={device.serial}
          busy={remove.isPending}
          onClose={close}
          onConfirm={() =>
            remove.mutate(device.id, {
              onSuccess: () => {
                toast.show(`Pulseira ${device.serial} excluída.`, 'success');
                navigate('/pulseiras', { replace: true });
              },
              onError: (err) => {
                setPending(null);
                fail(err);
              },
            })
          }
        />
        <Modal
          open={token !== null}
          onClose={() => setToken(null)}
          title={`Novo código da pulseira ${device.serial}`}
          description="Grave este código na pulseira agora. O anterior já não funciona."
          width={600}
          footer={
            <Button variant="primary" onClick={() => setToken(null)}>
              Concluir
            </Button>
          }
        >
          {token && <TokenReveal token={token.token} serial={device.serial} apiBaseUrl={device.apiBaseUrl} />}
        </Modal>
      </>
    );
  }

  return { actions, modals, error, busy: update.isPending || rotate.isPending || remove.isPending };
}

export type DeviceAdmin = ReturnType<typeof useDeviceAdmin>;
