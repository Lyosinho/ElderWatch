/**
 * Casca do painel: barra lateral fixa no computador; no celular e no tablet (< 1024 px), barra de
 * cima clara que some ao rolar e abas flutuantes no rodapé.
 */
import { useEffect, useState } from 'react';
import { Link, Outlet, ScrollRestoration } from 'react-router';
import { WifiOff } from 'lucide-react';
import { alertTitle } from '@elderwatch/shared';
import { usePeople } from '../api/hooks';
import { Avatar } from '../components/Avatar/Avatar';
import { LogoMark } from '../components/Logo/Logo';
import { cx } from '../lib/cx';
import { COMPACT_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useSession } from './session';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';
import styles from './AppShell.module.css';

export function AppShell() {
  const compact = useMediaQuery(COMPACT_QUERY);
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#ew-main">
        Pular para o conteúdo
      </a>
      {!compact && <Sidebar className={styles.sidebar} />}
      {compact && <TopBar />}
      <main id="ew-main" className={styles.main} tabIndex={-1}>
        <ConnectionBanner />
        <Outlet />
      </main>
      {compact && <TabBar />}
      {/* trocar de aba começa do topo; voltar devolve a posição de antes */}
      <ScrollRestoration />
    </div>
  );
}

function TopBar() {
  const people = usePeople();
  const { me, connection } = useSession();
  const { hidden, scrolled } = useScrollState();
  const alerting = people.data?.people.find((p) => p.state === 'alert' && p.activeAlert);
  return (
    <header className={cx(styles.topbar, scrolled && styles.topbarScrolled, hidden && styles.topbarHidden)}>
      <Link to="/" className={styles.topBrand} aria-label="ElderWatch, visão geral">
        <LogoMark size={24} />
        <span>ElderWatch</span>
      </Link>
      {alerting?.activeAlert && (
        <Link to={`/alertas/${alerting.activeAlert.id}`} className={styles.topAlert}>
          {alertTitle(alerting.elder.shortName, alerting.activeAlert.trigger)}
        </Link>
      )}
      <Link to="/ajustes" className={styles.me} aria-label={`${me.user.name}, abrir ajustes`}>
        <Avatar initials={me.user.initials} size={36} tone="dark" />
        <span className={cx(styles.dot, connection === 'open' && styles.dotOnline)} aria-hidden="true" />
      </Link>
    </header>
  );
}

/**
 * A barra de cima some assim que a rolagem para baixo começa (não fica opaca por cima do conteúdo) e
 * volta ao rolar para cima; fora do topo, volta com fundo de vidro.
 */
function useScrollState(): { hidden: boolean; scrolled: boolean } {
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        setScrolled(y > 0);
        // ignora tremidas pequenas do dedo
        if (Math.abs(y - last) < 4) return;
        setHidden(y > last && y > 0);
        last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return { hidden, scrolled };
}

/** Aviso discreto quando a conexão em tempo real cai por mais de 10 s. */
function ConnectionBanner() {
  const { connection, disconnectedSince } = useSession();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (connection === 'open' || connection === 'closed' || disconnectedSince === null) {
      setVisible(false);
      return;
    }
    const wait = Math.max(0, 10_000 - (Date.now() - disconnectedSince));
    const id = window.setTimeout(() => setVisible(true), wait);
    return () => window.clearTimeout(id);
  }, [connection, disconnectedSince]);
  if (!visible) return null;
  return (
    <div className={styles.banner} role="status">
      <WifiOff size={16} aria-hidden="true" />
      <span>Sem conexão com o servidor. Tentando de novo… Os alertas podem atrasar.</span>
    </div>
  );
}
