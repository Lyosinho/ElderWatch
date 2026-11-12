/** Página de apresentação (pública): o que é a pulseira, como funciona e a entrada para o painel. */
import { Link } from 'react-router';
import { ArrowRight, BellRing, HeartPulse, History, ShieldCheck } from 'lucide-react';
import { LogoMark } from '../../components/Logo/Logo';
import { HeroArt } from './HeroArt';
import { Mascot } from './Mascot';
import appInicio from './assets/app-inicio.webp';
import styles from './LandingPage.module.css';

const STEPS = [
  { title: 'A pulseira percebe', text: 'Um impacto forte seguido de imobilidade vira um alerta. O botão SOS chama ajuda a qualquer hora.' },
  { title: '15 segundos para cancelar', text: 'Se foi só um susto, um toque na pulseira cancela e ninguém é incomodado.' },
  { title: 'Quem cuida é avisado', text: 'O alarme toca no celular, mesmo no silencioso, até alguém dizer que está a caminho.' },
];

const FEATURES = [
  { icon: HeartPulse, title: 'Batimentos e oxigenação', text: 'Acompanhamento ao longo do dia. É estimativa, não diagnóstico.' },
  { icon: History, title: 'Histórico', text: 'Cada alerta, com quem respondeu e em quanto tempo.' },
  { icon: BellRing, title: 'Alarme de verdade', text: 'No Android, toca como despertador por cima da tela bloqueada.' },
  { icon: ShieldCheck, title: 'Privacidade', text: 'Dados guardados no Brasil, com consentimento e prazo para apagar.' },
];

export default function LandingPage() {
  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <Link to="/conheca" className={styles.brand}>
          <LogoMark size={26} />
          <span>ElderWatch</span>
        </Link>
        <nav className={styles.links} aria-label="Seções">
          <a href="#como-funciona">Como funciona</a>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
        <Link to="/entrar" className={styles.pill}>
          Entrar
        </Link>
      </header>

      <main>
        <section className={styles.hero}>
          <h1 className={styles.title}>
            Se alguém cair em casa, <em>a família fica sabendo</em> na hora.
          </h1>
          <p className={styles.lead}>Uma pulseira que percebe quedas e pedidos de socorro e avisa quem cuida, no celular e no painel.</p>
          <div className={styles.actions}>
            <Link to="/entrar" className={styles.pillLarge}>
              Entrar no painel
            </Link>
            <a href="#como-funciona" className={styles.textLink}>
              Como funciona <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        </section>

        <div className={styles.artFrame}>
          <HeroArt className={styles.art} />
          <div className={styles.alertCard} aria-hidden="true">
            <span className={styles.alertApp}>
              <LogoMark size={14} /> ElderWatch · agora
            </span>
            <strong>Maria Aparecida pode ter caído</strong>
            <span>Alerta às 14:32. Ninguém respondeu ainda.</span>
            <span className={styles.alertButton}>Estou a caminho</span>
          </div>
        </div>

        <section id="como-funciona" className={styles.section}>
          <h2 className={styles.h2}>Como funciona</h2>
          <ol className={styles.steps}>
            {STEPS.map((s, i) => (
              <li key={s.title} className={styles.step}>
                <span className={styles.stepNumber}>{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.split}>
          <div className={styles.phone}>
            <img src={appInicio} alt="O app do ElderWatch no celular, com a visão geral de três pessoas acompanhadas" width={390} height={844} loading="lazy" />
          </div>
          <div>
            <h2 className={styles.h2}>
              Tudo num lugar só, <em>sem complicação</em>.
            </h2>
            <ul className={styles.features}>
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <li key={title}>
                  <span className={styles.featureIcon}>
                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={styles.band}>
          <Mascot className={styles.mascot} />
          <h2 className={styles.bandTitle}>
            Cuidar de perto, <em>mesmo de longe</em>.
          </h2>
          <Link to="/entrar" className={styles.pillLight}>
            Entrar no painel
          </Link>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>ElderWatch · Projeto Integrador V · Sistemas de Informação · UNIPAM</span>
        <Link to="/privacidade">Privacidade</Link>
      </footer>
    </div>
  );
}
