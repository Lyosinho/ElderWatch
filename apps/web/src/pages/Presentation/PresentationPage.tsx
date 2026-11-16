/**
 * Apresentação técnica da aula (/apresentacao): slides de tela cheia sobre o papel da landing. As setas,
 * o espaço e Home/End trocam de slide; F liga a tela cheia.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { LogoMark } from '../../components/Logo/Logo';
import { cx } from '../../lib/cx';
import heroAvif from '../../assets/casa/hero-largo-2400.avif';
import heroWebp from '../../assets/casa/hero-largo-2400.webp';
import noiteAvif from '../../assets/casa/noite-1600.avif';
import noiteWebp from '../../assets/casa/noite-1600.webp';
import landing from '../Landing/LandingPage.module.css';
import arquiteturaAvif from './assets/arquitetura-1024.avif';
import arquiteturaWebp from './assets/arquitetura-1024.webp';
import stackAvif from './assets/stack-1024.avif';
import stackWebp from './assets/stack-1024.webp';
import movimentoAvif from './assets/movimento-1024.avif';
import movimentoWebp from './assets/movimento-1024.webp';
import opticoAvif from './assets/optico-1024.avif';
import opticoWebp from './assets/optico-1024.webp';
import segurancaAvif from './assets/seguranca-1024.avif';
import segurancaWebp from './assets/seguranca-1024.webp';
import lgpdAvif from './assets/lgpd-1024.avif';
import lgpdWebp from './assets/lgpd-1024.webp';
import {
  ARQ_CLIENTES,
  ARQ_SERVIDOR,
  CONTRA_ALARME_FALSO,
  CRIPTO_CAMINHO,
  CRIPTO_GUARDADO,
  ETAPAS_PPG,
  FASES_QUEDA,
  LGPD,
  SEGURANCA,
  STACK,
} from './conteudo';
import { GraficoQueda, GraficoSinal } from './graficos';
import { slideDaTecla } from './navegacao';
import { PPG_MEXENDO, PPG_PARADO } from './ppgSinais';
import s from './PresentationPage.module.css';

const TOTAL = 8;

function telaCheia() {
  const pedido = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  pedido.catch(() => undefined);
}

/** Forma da ilustração de cada seção. */
enum Forma {
  Arco = 'arco',
  Circulo = 'circulo',
  Pilula = 'pilula',
  Lente = 'lente',
  Porta = 'porta',
  Carta = 'carta',
}

enum Lado {
  Esquerda = 'esquerda',
  Direita = 'direita',
}

/** Arco, porta, pílula e carta ocupam uma coluna ao lado do conteúdo; círculo e lente ficam no topo. */
const LATERAL: Record<Forma, Lado | null> = {
  [Forma.Arco]: Lado.Esquerda,
  [Forma.Porta]: Lado.Esquerda,
  [Forma.Pilula]: Lado.Direita,
  [Forma.Carta]: Lado.Direita,
  [Forma.Circulo]: null,
  [Forma.Lente]: null,
};

interface ArteProps {
  avif: string;
  webp: string;
  alt: string;
  /** Ponto da imagem que fica à vista no recorte (object-position). */
  foco?: string;
}

function Arte({ avif, webp, alt, foco = '50% 50%', className }: ArteProps & { className?: string }) {
  return (
    <picture className={cx(s.arte, className)}>
      <source type="image/avif" srcSet={avif} />
      <img
        src={webp}
        alt={alt}
        width={1024}
        height={1024}
        loading="lazy"
        decoding="async"
        style={{ objectPosition: foco }}
      />
    </picture>
  );
}

interface SlideProps {
  id: string;
  chamada: string;
  titulo: string;
  lead?: string;
  arte: ArteProps;
  forma: Forma;
  children: ReactNode;
}

function Slide({ id, chamada, titulo, lead, arte, forma, children }: SlideProps) {
  const lado = LATERAL[forma];
  const figura = <Arte {...arte} className={s[forma]} />;
  return (
    <section
      id={id}
      className={cx(s.slide, forma === Forma.Circulo && s.comCirculo)}
      aria-labelledby={`${id}-titulo`}
    >
      {forma === Forma.Circulo && figura}
      <div className={cx(s.miolo, lado && s.lateral, lado === Lado.Direita && s.lateralDireita)}>
        {lado && figura}
        <div className={s.conteudo}>
          <header className={cx(s.cabeca, forma === Forma.Lente && s.cabecaComLente)}>
            <div>
              <p className={s.chamada}>{chamada}</p>
              <h2 id={`${id}-titulo`} className={landing.h2}>
                {titulo}
              </h2>
              {lead && <p className={s.lead}>{lead}</p>}
            </div>
            {forma === Forma.Lente && figura}
          </header>
          {children}
        </div>
      </div>
    </section>
  );
}

function Cartao({ titulo, texto, rotulo }: { titulo: string; texto: string; rotulo?: string }) {
  return (
    <div className={s.cartao}>
      {rotulo && <p className={s.rotulo}>{rotulo}</p>}
      <h3>{titulo}</h3>
      <p>{texto}</p>
    </div>
  );
}

function Lista({ itens }: { itens: string[] }) {
  return (
    <ul className={s.lista}>
      {itens.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

export default function PresentationPage() {
  const deck = useRef<HTMLDivElement>(null);
  const atualRef = useRef(0);
  const [atual, setAtual] = useState(0);

  const irPara = (i: number) => {
    const alvo = deck.current?.querySelectorAll<HTMLElement>('section[id]')[i];
    alvo?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    document.title = 'ElderWatch · Apresentação técnica';
    const el = deck.current;
    if (!el) return;
    const secoes = [...el.querySelectorAll<HTMLElement>('section[id]')];
    const io = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (!e.isIntersecting) continue;
          const i = secoes.findIndex((sec) => sec === e.target);
          atualRef.current = i;
          setAtual(i);
        }
      },
      { root: el, threshold: 0.55 },
    );
    secoes.forEach((sec) => io.observe(sec));
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'f' || e.key === 'F') {
        telaCheia();
        return;
      }
      const destino = slideDaTecla(e.key, e.shiftKey, atualRef.current, TOTAL);
      if (destino === null) return;
      e.preventDefault();
      secoes[destino]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener('keydown', tecla);
    return () => {
      io.disconnect();
      window.removeEventListener('keydown', tecla);
    };
  }, []);

  return (
    <div className={landing.page}>
      <div ref={deck} className={s.deck}>
        <section id="capa" className={cx(s.slide, s.capa)} aria-labelledby="capa-titulo">
          <picture className={s.fundo}>
            <source type="image/avif" srcSet={heroAvif} />
            <img src={heroWebp} alt="" />
          </picture>
          <div className={s.miolo}>
            <p className={s.chamadaClara}>Projeto Integrador V · Sistemas de Informação · UNIPAM</p>
            <h1 id="capa-titulo" className={s.capaTitulo}>
              ElderWatch
            </h1>
            <p className={s.capaSub}>
              Como a pulseira funciona por dentro: arquitetura, sensores, segurança e LGPD
            </p>
          </div>
          <div className={s.rodape}>
            <span>Alex Barros · Lucas Pereira Silva · Rafael Mariano de Paula Dias</span>
            <span>Orientação: Prof. Me. Eder Manoel de Santana</span>
          </div>
        </section>

        <Slide
          id="arquitetura"
          forma={Forma.Arco}
          chamada="Arquitetura"
          titulo="Pulseira, servidor e celulares conversam por HTTPS"
          arte={{
            avif: arquiteturaAvif,
            webp: arquiteturaWebp,
            alt: 'Estrada de terra iluminada ligando a casa no morro a uma cidade distante',
            foco: '16% 50%',
          }}
        >
          <div className={s.arq}>
            <div className={s.cartao}>
              <h3>Pulseira</h3>
              <Lista itens={['ESP32-C3 com firmware em C++', 'Guarda o alerta numa fila se a rede cair']} />
            </div>
            <div className={s.seta}>
              <span>HTTPS · token próprio</span>
            </div>
            <div className={s.servidor}>
              <p className={s.rotulo}>Servidor · Oracle Cloud, São Paulo</p>
              {ARQ_SERVIDOR.map((i) => (
                <div key={i.titulo} className={s.cartaoMini}>
                  <h3>{i.titulo}</h3>
                  <p>{i.texto}</p>
                </div>
              ))}
              <p className={s.nota}>
                Rotinas: escalonamento a cada 1 s, retenção a cada 6 h e backup diário do banco
              </p>
            </div>
            <div className={s.seta}>
              <span>SSE e push</span>
            </div>
            <div className={s.clientes}>
              {ARQ_CLIENTES.map((i) => (
                <div key={i.titulo} className={s.cartaoMini}>
                  <h3>{i.titulo}</h3>
                  <p>{i.texto}</p>
                </div>
              ))}
            </div>
          </div>
        </Slide>

        <Slide
          id="stack"
          forma={Forma.Circulo}
          chamada="Stack"
          titulo="O que usamos em cada parte"
          lead="Fora da pulseira, tudo é TypeScript. O mesmo pacote de esquemas Zod valida o protocolo no servidor e os dados no painel."
          arte={{
            avif: stackAvif,
            webp: stackWebp,
            alt: 'Pilha de livros coloridos sobre uma mesa',
            foco: '50% 62%',
          }}
        >
          <div className={s.grade4}>
            {STACK.map((i) => (
              <Cartao key={i.camada} rotulo={i.camada} titulo={i.titulo} texto={i.texto} />
            ))}
          </div>
        </Slide>

        <Slide
          id="movimento"
          forma={Forma.Pilula}
          chamada="Sensor de movimento"
          titulo="Como a pulseira reconhece uma queda"
          lead="O ADXL345 mede a aceleração nos três eixos, 50 vezes por segundo, até ±16 g. Parado, ele marca 1 g: a gravidade."
          arte={{
            avif: movimentoAvif,
            webp: movimentoWebp,
            alt: 'Flor de ipê-amarelo caindo no céu azul',
            foco: '56% 45%',
          }}
        >
          <div className={s.duas}>
            <div>
              <ol className={s.passos}>
                {FASES_QUEDA.map((f, i) => (
                  <li key={f.titulo}>
                    <span className={cx(s.num, i === 1 && s.numLaranja, i === 2 && s.numVerde)}>{i + 1}</span>
                    <div>
                      <h3>{f.titulo}</h3>
                      <p>{f.texto}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className={s.destaque}>
                Com as três fases em sequência, a pulseira vibra e abre os 15 s para cancelar.
              </p>
            </div>
            <div className={s.coluna}>
              <GraficoQueda />
              <div className={s.cartao}>
                <h3>Contra alarme falso</h3>
                <Lista itens={CONTRA_ALARME_FALSO} />
              </div>
            </div>
          </div>
        </Slide>

        <Slide
          id="optico"
          forma={Forma.Lente}
          chamada="Sensor óptico"
          titulo="Batimentos e oxigenação pela luz que volta da pele"
          lead="Dois LEDs, infravermelho e vermelho, iluminam a pele. A cada batimento, o volume de sangue muda e a luz refletida oscila: é a fotopletismografia."
          arte={{
            avif: opticoAvif,
            webp: opticoWebp,
            alt: 'Mão contra o céu noturno com uma luz vermelha atravessando os dedos',
          }}
        >
          <div className={s.duas}>
            <div>
              <ol className={s.passos}>
                {ETAPAS_PPG.map((e, i) => (
                  <li key={e}>
                    <span className={s.num}>{i + 1}</span>
                    <p>{e}</p>
                  </li>
                ))}
              </ol>
              <p className={s.nota}>
                A oxigenação sai da razão entre as oscilações do vermelho e do infravermelho. O LED ajusta a
                própria corrente, de 7,2 a 15,4 mA. Estimativa de acompanhamento, sem valor de diagnóstico.
              </p>
            </div>
            <div className={s.coluna}>
              <div className={s.cartao}>
                <p className={s.sinalTopo}>
                  <strong className={s.rotulo}>Parado</strong>
                  <span>
                    {PPG_PARADO.bpm} bpm · periodicidade {String(PPG_PARADO.periodicidade).replace('.', ',')}{' '}
                    · publicado
                  </span>
                </p>
                <GraficoSinal
                  y={PPG_PARADO.y}
                  rotulo={`Sinal real com o braço parado: ${PPG_PARADO.bpm} batimentos por minuto, publicado`}
                />
              </div>
              <div className={s.cartao}>
                <p className={s.sinalTopo}>
                  <strong className={cx(s.rotulo, s.rotuloLaranja)}>Mexendo o braço</strong>
                  <span>
                    periodicidade {String(PPG_MEXENDO.periodicidade).replace('.', ',')} · descartado
                  </span>
                </p>
                <GraficoSinal
                  y={PPG_MEXENDO.y}
                  alerta
                  rotulo="Sinal real com o braço mexendo: sem pulso claro, descartado"
                />
              </div>
              <p className={s.nota}>Sinal real do infravermelho no pulso, 10 s a 50 amostras por segundo</p>
            </div>
          </div>
        </Slide>

        <Slide
          id="seguranca"
          forma={Forma.Porta}
          chamada="Segurança e criptografia"
          titulo="Proteções em cada camada"
          arte={{
            avif: segurancaAvif,
            webp: segurancaWebp,
            alt: 'Cadeado de latão numa porta colonial azul',
            foco: '44% 50%',
          }}
        >
          <div className={s.grade3}>
            {SEGURANCA.map((i) => (
              <Cartao key={i.titulo} titulo={i.titulo} texto={i.texto} />
            ))}
          </div>
          <div className={s.cripto}>
            <div className={s.cartao}>
              <h3>Criptografia no caminho</h3>
              <Lista itens={CRIPTO_CAMINHO} />
            </div>
            <div className={s.cartao}>
              <h3>Criptografia nos dados guardados</h3>
              <Lista itens={CRIPTO_GUARDADO} />
            </div>
          </div>
        </Slide>

        <Slide
          id="lgpd"
          forma={Forma.Carta}
          chamada="LGPD"
          titulo="Dados de saúde com consentimento, prazo e controle"
          lead="Batimentos e oxigenação são dados sensíveis (art. 11). O servidor fica no Brasil, na Oracle Cloud em São Paulo."
          arte={{ avif: lgpdAvif, webp: lgpdWebp, alt: 'Envelope fechado com um selo de cera laranja' }}
        >
          <div className={s.grade3}>
            {LGPD.map((i) => (
              <Cartao key={i.titulo} titulo={i.titulo} texto={i.texto} />
            ))}
          </div>
        </Slide>

        <section id="fim" className={cx(s.slide, s.fim)} aria-labelledby="fim-titulo">
          <picture className={s.fundo}>
            <source type="image/avif" srcSet={noiteAvif} />
            <img src={noiteWebp} alt="" />
          </picture>
          <div className={cx(s.miolo, s.fimMiolo)}>
            <div className={s.fimTexto}>
              <h2 id="fim-titulo" className={s.fimTitulo}>
                Cuide de perto, mesmo estando longe.
              </h2>
              <p className={s.fimLink}>elderwatch.codag.site/conheca</p>
              <p className={s.fimNomes}>Obrigado.</p>
            </div>
          </div>
        </section>
      </div>

      <nav className={s.controles} aria-label="Slides">
        <LogoMark size={18} />
        <button
          type="button"
          onClick={() => irPara(Math.max(0, atual - 1))}
          aria-label="Slide anterior"
          disabled={atual === 0}
        >
          <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <span className={s.contador} aria-live="polite">
          {atual + 1} / {TOTAL}
        </span>
        <button
          type="button"
          onClick={() => irPara(Math.min(TOTAL - 1, atual + 1))}
          aria-label="Próximo slide"
          disabled={atual === TOTAL - 1}
        >
          <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <button type="button" onClick={telaCheia} aria-label="Tela cheia (F)">
          <Maximize2 size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
