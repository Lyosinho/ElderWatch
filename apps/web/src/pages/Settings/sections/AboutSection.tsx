/** Sobre: versões do painel e do firmware, o projeto e a equipe (TAP). */
import { useDevices, useFirmware } from '../../../api/hooks';
import { Card, CardHeader } from '../../../components/Card/Card';
import { useSession } from '../../../layout/session';
import { compareVersions } from '../../Devices/deviceText';
import pkg from '../../../../package.json';
import s from '../settings.module.css';

export function AboutSection() {
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  const firmware = useFirmware({ enabled: isAdmin });
  const devices = useDevices({ enabled: !isAdmin });
  const published = (firmware.data ?? []).filter((r) => r.status === 'published').map((r) => r.version);
  const inUse = (devices.data ?? []).map((d) => d.fwVersion).filter((v): v is string => !!v);
  const latest = [...(isAdmin ? published : inUse)].sort(compareVersions).pop() ?? '—';
  return (
    <>
      <Card className={s.card} aria-labelledby="ew-about">
        <CardHeader title="ElderWatch" titleId="ew-about" meta="Uma pulseira que detecta quedas e avisa o cuidador" />
        <dl className={s.dl}>
          <dt>Versão do painel</dt>
          <dd className="tnum">{pkg.version}</dd>
          <dt>{isAdmin ? 'Firmware publicado mais recente' : 'Firmware das pulseiras'}</dt>
          <dd className="tnum">{latest}</dd>
          <dt>Projeto</dt>
          <dd>Projeto Integrador V · Sistemas de Informação · Centro Universitário de Patos de Minas (UNIPAM), 2026</dd>
          <dt>Equipe</dt>
          <dd>Alex Barros, Lucas Pereira Silva e Rafael Mariano de Paula Dias</dd>
          <dt>Orientação</dt>
          <dd>Prof. Ms. Eder Manoel de Santana</dd>
        </dl>
      </Card>
      <Card className={s.card} aria-labelledby="ew-about-how">
        <CardHeader title="Como funciona" titleId="ew-about-how" />
        <ul className={s.bullets}>
          <li>A pulseira detecta a queda (impacto seguido de imobilidade) ou o pedido de SOS, com o botão segurado por 1 segundo.</li>
          <li>Ela vibra e dá 15 segundos para a pessoa cancelar se foi engano.</li>
          <li>Sem cancelamento, a pulseira envia o alerta pelo Wi-Fi, e o cuidador recebe no celular e no painel, com o horário e os batimentos.</li>
          <li>O cuidador avisa que está a caminho e, depois, encerra o alerta dizendo como a pessoa está.</li>
        </ul>
      </Card>
    </>
  );
}
