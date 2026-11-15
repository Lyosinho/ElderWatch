/** Página de apresentação (pública): o que é a pulseira, como funciona e a entrada para o painel. */
import { Link } from 'react-router';
import { BellRing, HeartPulse, History, ShieldCheck } from 'lucide-react';
import { LogoMark } from '../../components/Logo/Logo';
import { Mascot } from './Mascot';
import heroAltoAvif from '../../assets/casa/hero-alto-1152.avif';
import heroAltoWebp from '../../assets/casa/hero-alto-1152.webp';
import heroLargo1600Avif from '../../assets/casa/hero-largo-1600.avif';
import heroLargo1600Webp from '../../assets/casa/hero-largo-1600.webp';
import heroLargo2400Avif from '../../assets/casa/hero-largo-2400.avif';
import heroLargo2400Webp from '../../assets/casa/hero-largo-2400.webp';
import noite1600Avif from '../../assets/casa/noite-1600.avif';
import noite1600Webp from '../../assets/casa/noite-1600.webp';
import pulseiraAvif from './assets/pulseira-1200.avif';
import pulseiraWebp from './assets/pulseira-1200.webp';
import explodidaAvif from './assets/pulseira-explodida-840.avif';
import explodidaWebp from './assets/pulseira-explodida-840.webp';
import telaHistoricoAvif from './assets/tela-historico-780.avif';
import telaHistoricoWebp from './assets/tela-historico-780.webp';
import telaInicioAvif from './assets/tela-inicio-780.avif';
import telaInicioWebp from './assets/tela-inicio-780.webp';
import telaSocorroAvif from './assets/tela-socorro-780.avif';
import telaSocorroWebp from './assets/tela-socorro-780.webp';
import styles from './LandingPage.module.css';

/** Peças da vista explodida; x e y (%) apontam cada peça na imagem (anchors do render no Blender). */
const PARTS = [
  { title: 'Botão SOS', text: 'Um toque chama ajuda a qualquer hora.', x: 52.6, y: 24.7 },
  { title: 'Wi-Fi', text: 'Manda o alerta pela internet de casa.', x: 45.5, y: 33.7 },
  { title: 'Sensor de movimento', text: 'Percebe o impacto e a imobilidade de uma queda.', x: 64.5, y: 38.3 },
  { title: 'Bateria com USB-C', text: 'Carrega com o mesmo cabo do celular.', x: 62.7, y: 50.2 },
  {
    title: 'Batimentos e oxigenação',
    text: 'Leituras ao longo do dia. É estimativa, não diagnóstico.',
    x: 50.2,
    y: 62,
  },
  { title: 'Motor de vibração', text: 'Avisa no pulso antes de o alerta sair.', x: 30, y: 64.1 },
];

const FEATURES = [
  {
    icon: HeartPulse,
    title: 'Batimentos e oxigenação',
    text: 'Acompanhamento ao longo do dia, para cada pessoa.',
  },
  { icon: History, title: 'Histórico', text: 'Cada alerta, com quem respondeu e em quanto tempo.' },
  {
    icon: BellRing,
    title: 'Alarme de verdade',
    text: 'No Android, toca como despertador por cima da tela bloqueada.',
  },
  {
    icon: ShieldCheck,
    title: 'Privacidade',
    text: 'Dados guardados no Brasil, com consentimento e prazo para apagar.',
  },
];

interface PhoneShotProps {
  avif: string;
  webp: string;
  alt: string;
}

function PhoneShot({ avif, webp, alt }: PhoneShotProps) {
  return (
    <div className={styles.phone}>
      <picture>
        <source type="image/avif" srcSet={avif} />
        <img src={webp} alt={alt} width={390} height={844} loading="lazy" decoding="async" />
      </picture>
    </div>
  );
}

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
          <a href="#pulseira">A pulseira</a>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
        <Link to="/entrar" className={styles.pill}>
          Entrar
        </Link>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.heroFrame}>
            <picture className={styles.heroArt}>
              <source media="(max-width: 760px)" type="image/avif" srcSet={heroAltoAvif} />
              <source media="(max-width: 760px)" type="image/webp" srcSet={heroAltoWebp} />
              <source
                type="image/avif"
                srcSet={`${heroLargo1600Avif} 1600w, ${heroLargo2400Avif} 2400w`}
                sizes="(min-width: 1360px) 1328px, 100vw"
              />
              <img
                src={heroLargo1600Webp}
                srcSet={`${heroLargo1600Webp} 1600w, ${heroLargo2400Webp} 2400w`}
                sizes="(min-width: 1360px) 1328px, 100vw"
                alt="Uma casa pequena no alto de um morro verde, sob um céu azul, com uma janela acesa"
                fetchPriority="high"
              />
            </picture>
            <div className={styles.heroText}>
              <h1 className={styles.title}>
                Se alguém precisar de ajuda, <br className={styles.titleBreak} />a família fica sabendo na hora.
              </h1>
              <p className={styles.lead}>
                Uma pulseira que percebe quedas sozinha, tem um botão de socorro e avisa quem cuida, no celular e
                no painel.
              </p>
              <div className={styles.actions}>
                <Link to="/entrar" className={styles.pillLight}>
                  Entrar no painel
                </Link>
                <a href="#como-funciona" className={styles.pillGlass}>
                  Como funciona
                </a>
              </div>
            </div>
          </div>
          <div className={styles.alertCard} aria-hidden="true">
            <span className={styles.alertApp}>
              <LogoMark size={14} /> ElderWatch · agora
            </span>
            <strong>Maria Aparecida pode ter caído</strong>
            <span>Alerta às 14:32. Ninguém respondeu ainda.</span>
            <span className={styles.alertButton}>Estou a caminho</span>
          </div>
        </section>

        <section id="como-funciona" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.h2}>Uma queda, minuto a minuto</h2>
            <p className={styles.sectionLead}>
              O que acontece no pulso e nos celulares da família, do impacto até alguém chegar.
            </p>
          </div>
          <ol className={styles.timeline}>
            <li className={styles.moment}>
              <div className={styles.momentText}>
                <time className={styles.time}>14:32:05</time>
                <h3>A pulseira detecta a queda</h3>
                <p>
                  Um impacto forte seguido de imobilidade dispara o alerta. A pulseira vibra e dá 15 segundos
                  para cancelar, se foi só um susto.
                </p>
              </div>
              <div className={`${styles.momentArt} ${styles.momentArtCobalt}`}>
                <div className={styles.countdown}>
                  <svg className={styles.ring} viewBox="0 0 120 120" aria-hidden="true">
                    <circle className={styles.ringTrack} cx="60" cy="60" r="54" />
                    <circle className={styles.ringValue} cx="60" cy="60" r="54" pathLength="100" />
                  </svg>
                  <picture>
                    <source type="image/avif" srcSet={pulseiraAvif} />
                    <img
                      src={pulseiraWebp}
                      alt="A pulseira ElderWatch: uma caixa pequena com o botão SOS laranja, presa a uma alça de silicone"
                      width={1200}
                      height={1200}
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <span className={styles.countdownLabel}>15 s para cancelar</span>
              </div>
            </li>
            <li className={styles.moment}>
              <div className={styles.momentText}>
                <time className={styles.time}>14:32:20</time>
                <h3>O celular de quem cuida toca</h3>
                <p>
                  Ninguém cancelou, então o aviso sai. No Android, ele toca como despertador, mesmo no
                  silencioso e com a tela bloqueada. Se ninguém responder, segue para o próximo da lista.
                </p>
              </div>
              <div className={styles.momentArt}>
                <PhoneShot
                  avif={telaSocorroAvif}
                  webp={telaSocorroWebp}
                  alt="Tela de socorro no celular: Maria Aparecida pode ter caído, com os botões de ligar e Estou a caminho"
                />
              </div>
            </li>
            <li className={styles.moment}>
              <div className={styles.momentText}>
                <time className={styles.time}>14:33:05</time>
                <h3>Alguém responde</h3>
                <p>
                  Quem pode ir toca em “Estou a caminho”. O alarme para nos outros celulares, todos veem quem
                  está indo e ninguém mais é chamado.
                </p>
              </div>
              <div className={styles.momentArt}>
                <div className={styles.statusCard} aria-hidden="true">
                  <span className={styles.alertApp}>Maria Aparecida · alerta das 14:32</span>
                  <strong>Ana está a caminho</strong>
                  <span>Ela avisou às 14:33:05, então o Pedro não precisou ser chamado.</span>
                  <span className={styles.statusDone}>O alarme parou nos outros celulares</span>
                </div>
              </div>
            </li>
            <li className={styles.moment}>
              <div className={styles.momentText}>
                <time className={styles.time}>14:51</time>
                <h3>Fica no histórico</h3>
                <p>
                  Cada alerta fica guardado com quem respondeu, em quanto tempo e como terminou. Dá para
                  baixar o relatório do mês em PDF.
                </p>
              </div>
              <div className={styles.momentArt}>
                <PhoneShot
                  avif={telaHistoricoAvif}
                  webp={telaHistoricoWebp}
                  alt="Histórico de alertas no celular, com o resumo do mês e a lista de alertas"
                />
              </div>
            </li>
          </ol>
        </section>

        <section id="pulseira" className={styles.product}>
          <div className={styles.productArt}>
            <div className={styles.exploded}>
              <picture>
                <source type="image/avif" srcSet={explodidaAvif} />
                <img
                  src={explodidaWebp}
                  alt="A pulseira aberta, com as peças separadas da tampa até a caixa"
                  width={840}
                  height={1480}
                  loading="lazy"
                  decoding="async"
                />
              </picture>
              {PARTS.map((p, i) => (
                <span
                  key={p.title}
                  className={styles.hotspot}
                  style={{ left: `${p.x}%`, top: `${p.y}%` }}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
              ))}
            </div>
          </div>
          <div className={styles.productText}>
            <h2 className={styles.h2}>Uma pulseira simples, sem tela</h2>
            <p className={styles.sectionLead}>
              Nada para configurar no pulso. Quem usa só precisa lembrar de carregar.
            </p>
            <ol className={styles.parts}>
              {PARTS.map(({ title, text }, i) => (
                <li key={title}>
                  <span className={styles.partNumber} aria-hidden="true">
                    {i + 1}
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={styles.split}>
          <PhoneShot
            avif={telaInicioAvif}
            webp={telaInicioWebp}
            alt="O app do ElderWatch no celular, com a visão geral de quem é acompanhado"
          />
          <div>
            <h2 className={styles.h2}>Um painel para a família toda</h2>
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
          <picture className={styles.bandArt}>
            <source type="image/avif" srcSet={noite1600Avif} />
            <img src={noite1600Webp} alt="" loading="lazy" decoding="async" />
          </picture>
          <Mascot className={styles.mascot} />
          <h2 className={styles.bandTitle}>Cuidar de perto, mesmo de longe.</h2>
          <Link to="/entrar" className={styles.pillLight}>
            Entrar no painel
          </Link>
        </section>
      </main>

      <footer className={styles.footer}>
        <div>
          <strong>ElderWatch</strong>
          <span>Projeto Integrador V</span>
          <span>Sistemas de Informação, UNIPAM</span>
        </div>
        <nav aria-label="Rodapé">
          <Link to="/privacidade">Privacidade</Link>
          <Link to="/entrar">Entrar</Link>
        </nav>
      </footer>
    </div>
  );
}
