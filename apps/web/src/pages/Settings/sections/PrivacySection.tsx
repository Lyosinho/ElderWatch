/** Privacidade (LGPD, D14): o que é coletado, para quê, por quanto tempo, quem acessa e direitos. */
import { Link } from 'react-router';
import { DEFAULTS } from '@elderwatch/shared';
import { Card, CardHeader } from '../../../components/Card/Card';
import { useSession } from '../../../layout/session';
import s from '../settings.module.css';

export function PrivacySection() {
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  return (
    <>
      <Card className={s.card} aria-labelledby="ew-privacy-data">
        <CardHeader title="O que o ElderWatch guarda" titleId="ew-privacy-data" />
        <dl className={s.dl}>
          <dt>Alertas</dt>
          <dd>Quedas e pedidos de socorro, com horários, quem foi avisado e como terminou. Ficam no histórico até a pessoa ser excluída.</dd>
          <dt>Batimentos e oxigenação</dt>
          <dd>
            Uma média a cada 10 minutos (a cada 20 s durante um alerta). São apagados automaticamente depois de {DEFAULTS.readingsRetentionDays} dias
            (RN07).
          </dd>
          <dt>Estado da pulseira</dt>
          <dd>Bateria, rede Wi-Fi, se está no pulso e a versão do firmware. O histórico técnico é apagado depois de {DEFAULTS.heartbeatsRetentionDays} dias.</dd>
          <dt>Localização</dt>
          <dd>A pulseira não tem GPS. O painel só sabe se ela está na rede Wi-Fi da casa cadastrada.</dd>
        </dl>
      </Card>
      <Card className={s.card} aria-labelledby="ew-privacy-access">
        <CardHeader title="Quem acessa e seus direitos" titleId="ew-privacy-access" />
        <ul className={s.bullets}>
          <li>Cuidadores veem só as pessoas vinculadas a eles (RN08). A equipe do ElderWatch vê tudo, e cada acesso a dados de saúde fica registrado.</li>
          <li>A coleta começa só depois do consentimento da pessoa ou do responsável, registrado em Pessoas acompanhadas.</li>
          <li>
            A pessoa pode pedir uma cópia de todos os dados (portabilidade) ou a exclusão definitiva.{' '}
            {isAdmin ? (
              <>
                Faça isso em{' '}
                <Link to="#pessoas" className={s.inlineLink}>
                  Pessoas acompanhadas
                </Link>
                .
              </>
            ) : (
              'Peça à equipe do ElderWatch.'
            )}
          </li>
          <li>Os dados não são vendidos nem usados para publicidade.</li>
        </ul>
      </Card>
      <Card className={s.card} aria-labelledby="ew-privacy-clinical">
        <CardHeader title="Não é diagnóstico" titleId="ew-privacy-clinical" />
        <p className={s.text}>
          O ElderWatch é um recurso de apoio para avisar a família numa emergência. Batimentos e oxigenação são estimativas de
          acompanhamento de um sensor de baixo custo: não são resultado clínico e não substituem avaliação médica (RN09). Em caso de
          emergência, ligue para o SAMU, 192.
        </p>
      </Card>
    </>
  );
}
