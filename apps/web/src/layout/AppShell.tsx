/**
 * Casca do painel: barra lateral fixa no computador; no celular/tablet (< 1024 px), barra
 * superior com menu que abre a mesma barra lateral numa gaveta.
 */
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { Menu, WifiOff, X } from 'lucide-react';
import { alertTitle } from '@elderwatch/shared';
import { usePeople } from '../api/hooks';
import { LogoMark } from '../components/Logo/Logo';
import { cx } from '../lib/cx';
import { COMPACT_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useSession } from './session';
import { Sidebar } from './Sidebar';
import styles from './AppShell.module.css';

export function AppShell() {
  const compact = useMediaQuery(COMPACT_QUERY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setDrawerOpen(false), [location.pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#ew-main">
        Pular para o conteúdo
      </a>
      {!compact && <Sidebar className={styles.sidebar} />}
      {compact && <TopBar onMenu={() => setDrawerOpen(true)} />}
      {compact && (
        <div className={cx(styles.drawerLayer, drawerOpen && styles.drawerOpen)} aria-hidden={!drawerOpen}>
          <div className={styles.drawerBackdrop} onClick={() => setDrawerOpen(false)} />
          <div className={styles.drawer} role="dialog" aria-modal="true" aria-label="Menu">
            <button type="button" className={styles.drawerClose} onClick={() => setDrawerOpen(false)} aria-label="Fechar menu">
              <X size={20} />
            </button>
            {drawerOpen && <Sidebar onNavigate={() => setDrawerOpen(false)} />}
          </div>
        </div>
      )}
      <main id="ew-main" className={styles.main} tabIndex={-1}>
        <ConnectionBanner />
        <Outlet />
      </main>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const people = usePeople();
  const alerting = people.data?.people.find((p) => p.state === 'alert' && p.activeAlert);
  return (
    <header className={styles.topbar}>
      <Link to="/" className={styles.topBrand} aria-label="ElderWatch, visão geral">
        <LogoMark size={24} />
        <span>ElderWatch</span>
      </Link>
      {alerting?.activeAlert && (
        <Link to={`/alertas/${alerting.activeAlert.id}`} className={styles.topAlert}>
          {alertTitle(alerting.elder.shortName, alerting.activeAlert.trigger)}
        </Link>
      )}
      <button type="button" className={styles.menuButton} onClick={onMenu} aria-label="Abrir menu">
        <Menu size={22} />
      </button>
    </header>
  );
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
