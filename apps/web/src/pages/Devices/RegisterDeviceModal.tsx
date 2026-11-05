/**
 * Cadastrar pulseira: número de série e apelido. Ao salvar, mostra o código de acesso uma única
 * vez (o servidor guarda só o hash) com os comandos para gravá-lo pelo console serial.
 */
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { deviceCreateSchema, type DeviceTokenResponse } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { useCreateDevice } from '../../api/hooks';
import { Button } from '../../components/Button/Button';
import { FieldError, TextField } from '../../components/Field/Field';
import { Modal } from '../../components/Modal/Modal';
import { TokenReveal } from '../../components/admin/TokenReveal';
import { useToast } from '../../components/Toast/Toast';
import styles from './RegisterDeviceModal.module.css';

interface RegisterDeviceModalProps {
  open: boolean;
  onClose: () => void;
}

export function RegisterDeviceModal({ open, onClose }: RegisterDeviceModalProps) {
  const [serial, setSerial] = useState('');
  const [label, setLabel] = useState('');
  const [errors, setErrors] = useState<{ serial?: string; label?: string; form?: string }>({});
  const [created, setCreated] = useState<DeviceTokenResponse | null>(null);
  const create = useCreateDevice();
  const toast = useToast();
  const navigate = useNavigate();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = deviceCreateSchema.safeParse({ serial, label: label.trim() || null });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === 'label' ? 'label' : 'serial';
        next[key] ??=
          key === 'serial'
            ? serial.trim()
              ? 'Use letras maiúsculas, números e hífen (ex.: EW-0004).'
              : 'Informe o número de série da etiqueta.'
            : 'Use no máximo 60 caracteres.';
      }
      setErrors(next);
      return;
    }
    create.mutate(parsed.data, {
      onSuccess: (res) => {
        setCreated(res);
        toast.show(`Pulseira ${res.device.serial} cadastrada.`, 'success');
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'serial_exists') setErrors({ serial: err.message });
        else setErrors({ form: err.message });
      },
    });
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={`Pulseira ${created.device.serial} cadastrada`}
        description="Falta pouco: grave o código de acesso na pulseira e depois vincule-a a uma pessoa."
        width={600}
        footer={
          <>
            <Button onClick={onClose}>Concluir</Button>
            <Button variant="primary" onClick={() => navigate(`/pulseiras/${created.device.id}`)}>
              Abrir a pulseira
            </Button>
          </>
        }
      >
        <TokenReveal token={created.token} serial={created.device.serial} />
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!create.isPending}
      title="Cadastrar pulseira"
      description="O número de série está na etiqueta da pulseira. O código de acesso é gerado na hora."
      width={520}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="ew-register-device" loading={create.isPending}>
            Cadastrar
          </Button>
        </>
      }
    >
      <form id="ew-register-device" className={styles.form} onSubmit={onSubmit} noValidate>
        <TextField
          label="Número de série"
          placeholder="EW-0004"
          value={serial}
          onChange={(e) => {
            setSerial(e.target.value.toUpperCase());
            setErrors((x) => ({ ...x, serial: undefined, form: undefined }));
          }}
          error={errors.serial}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          data-autofocus
        />
        <TextField
          label="Apelido (opcional)"
          placeholder="Ex.: Pulseira reserva"
          hint="Ajuda a reconhecer a pulseira na lista."
          value={label}
          onChange={(e) => {
            setLabel(e.target.value);
            setErrors((x) => ({ ...x, label: undefined }));
          }}
          error={errors.label}
          maxLength={60}
        />
        {errors.form && <FieldError>{errors.form}</FieldError>}
      </form>
    </Modal>
  );
}
