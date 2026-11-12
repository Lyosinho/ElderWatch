/** Aviso de privacidade público (LGPD, art. 9): abre sem login, para quem consente e para os contatos. */
import { Link } from 'react-router';
import { DEFAULTS } from '@elderwatch/shared';
import { LogoMark } from '../../components/Logo/Logo';
import styles from './PrivacyPage.module.css';

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <article className={styles.content}>
        <Link to="/" className={styles.brand}>
          <LogoMark size={28} color="var(--ew-text)" />
          <span>ElderWatch</span>
        </Link>
        <h1 className={styles.title}>Privacidade no ElderWatch</h1>
        <p className={styles.updated}>Atualizado em 12 de novembro de 2026.</p>
        <p>
          O ElderWatch é uma pulseira que percebe quedas e pedidos de socorro e avisa a família. É um projeto acadêmico do Projeto
          Integrador V de Sistemas de Informação do UNIPAM, e a equipe do projeto decide como os dados são usados.
        </p>

        <section>
          <h2>O que guardamos e para quê</h2>
          <ul>
            <li>
              <strong>Alertas:</strong> quedas e pedidos de socorro, com horário, medidas do sensor, batimentos e oxigenação no momento, quem
              foi avisado e como terminou. Servem para avisar quem cuida e mostrar o que aconteceu.
            </li>
            <li>
              <strong>Batimentos e oxigenação:</strong> uma média a cada 10 minutos (a cada 20 s durante um alerta), para acompanhar a
              pessoa. São estimativas de um sensor de baixo custo, não resultado clínico.
            </li>
            <li>
              <strong>Estado da pulseira:</strong> bateria, nome da rede Wi-Fi da casa, se está no pulso e a versão do programa. A pulseira
              não tem GPS.
            </li>
            <li>
              <strong>Cadastro da pessoa:</strong> nome, data de nascimento, endereço, como entrar na casa e os contatos de emergência.
            </li>
            <li>
              <strong>Contas de quem cuida:</strong> nome, e-mail, telefone e, a cada login, o endereço de internet (IP) e o navegador.
            </li>
          </ul>
        </section>

        <section>
          <h2>Por que podemos usar esses dados</h2>
          <ul>
            <li>
              O acompanhamento depende do consentimento da pessoa ou do responsável legal (LGPD, art. 11, I). Batimentos, oxigenação e
              alertas só são gravados depois que o consentimento é registrado e a pulseira é ativada.
            </li>
            <li>O aviso de emergência a quem cuida serve para proteger a vida da pessoa (LGPD, art. 11, II, &quot;e&quot;).</li>
          </ul>
        </section>

        <section>
          <h2>Quem recebe os dados</h2>
          <ul>
            <li>Os cuidadores vinculados à pessoa e a equipe do ElderWatch.</li>
            <li>
              Empresas que operam o serviço: a Oracle, onde fica o servidor, em São Paulo, e os serviços de notificação dos navegadores
              (Google, Apple, Mozilla e Microsoft), que recebem só um código do alerta, sem o conteúdo.
            </li>
            <li>Os dados não são vendidos nem usados para publicidade.</li>
          </ul>
        </section>

        <section>
          <h2>Por quanto tempo</h2>
          <ul>
            <li>Batimentos e oxigenação: {DEFAULTS.readingsRetentionDays} dias.</li>
            <li>
              Estado técnico da pulseira: {DEFAULTS.heartbeatsRetentionDays} dias. Registros brutos da pulseira: 90 dias.
            </li>
            <li>Alertas encerrados, avisos e o registro de acessos: 12 meses.</li>
            <li>Registros de acesso ao servidor e cópias de segurança: 14 dias.</li>
            <li>O cadastro da pessoa fica até alguém pedir a exclusão.</li>
          </ul>
        </section>

        <section>
          <h2>Seus direitos</h2>
          <p>
            Você pode saber se usamos seus dados, ver e corrigir esses dados, receber uma cópia, pedir a exclusão, saber com quem
            compartilhamos e revogar o consentimento a qualquer momento. Com a revogação, a pulseira para de monitorar na hora; o que já
            foi guardado fica até você pedir a exclusão. Para isso, fale com quem cuida da pessoa no ElderWatch ou com a equipe do projeto.
          </p>
        </section>

        <section>
          <h2>Segurança e cookies</h2>
          <p>
            O acesso é por senha e conexão cifrada (HTTPS), e as senhas são guardadas de um jeito que nem a equipe consegue ler. Cada
            cuidador vê só as pessoas vinculadas a ele. O painel usa um único cookie, para manter a sessão aberta, sem publicidade nem
            rastreamento.
          </p>
        </section>

        <section>
          <h2>Não é diagnóstico</h2>
          <p>
            O ElderWatch avisa a família numa emergência, mas não substitui avaliação médica. Em caso de emergência, ligue para o SAMU, 192.
          </p>
        </section>
      </article>
    </main>
  );
}
