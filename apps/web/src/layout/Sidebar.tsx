/**
 * Barra lateral (280 px): marca, pessoas acompanhadas com o estado de cada uma, navegação e
 * usuário. Reproduz as medidas da tela de referência; só no computador (no celular, as abas).
 */
import { NavLink, useLocation } from 'react-router';
import { History, LayoutDashboard, Settings, Watch } from 'lucide-react';
import type { PersonSummary } from '@elderwatch/shared';
import { usePeople } from '../api/hooks';
import { useNow } from '../api/clock';
import { Avatar } from '../components/Avatar/Avatar';
import { LogoMark } from '../components/Logo/Logo';
import { StatusRing } from '../components/StatusRing/StatusRing';
import { Skeleton } from '../components/Skeleton/Skeleton';
import { cx } from '../lib/cx';
import { personHref, personStatus } from '../lib/personStatus';
import { useSession } from './session';
import styles from './Sidebar.module.css';

/** Destinos do painel: a barra lateral usa `label`; as abas do celular, `short`. */
export const NAV = [
  { to: '/', label: 'Visão geral', short: 'Início', icon: LayoutDashboard, match: (p: string) => p === '/' },
  { to: '/historico', label: 'Histórico de alertas', short: 'Histórico', icon: History, match: (p: string) => p.startsWith('/historico') },
  { to: '/pulseiras', label: 'Pulseiras', short: 'Pulseiras', icon: Watch, match: (p: string) => p.startsWith('/pulseiras') },
  { to: '/ajustes', label: 'Ajustes', short: 'Ajustes', icon: Settings, match: (p: string) => p.startsWith('/ajustes') },
];

interface SidebarProps {
  className?: string;
}

export function Sidebar({ className }: SidebarProps) {
  const { me } = useSession();
  const people = usePeople();
  const now = useNow(1000);
  const { pathname } = useLocation();

  return (
    <aside className={cx(styles.sidebar, className)} aria-label="Barra lateral">
      <NavLink to="/" className={styles.brand} aria-label="ElderWatch, visão geral">
        <span className={styles.brandMark}>
          <LogoMark size={29} />
        </span>
        <span className={styles.brandName}>ElderWatch</span>
      </NavLink>

      <nav className={styles.people} aria-labelledby="ew-people-label">
        <p id="ew-people-label" className={styles.section}>
          Pessoas
        </p>
        <ul className={styles.peopleList}>
          {people.isPending &&
            [0, 1, 2].map((i) => (
              <li key={i} className={styles.personSkeleton}>
                <Skeleton width={20} height={20} radius={10} />
                <span>
                  <Skeleton width={130} height={14} />
                  <Skeleton width={100} height={12} style={{ marginTop: 8 }} />
                </span>
              </li>
            ))}
          {people.data?.people.map((p) => (
            <PersonItem key={p.elder.id} person={p} now={now} meId={me.user.id} pathname={pathname} />
          ))}
          {people.data && people.data.people.length === 0 && <li className={styles.noPeople}>Ninguém acompanhado ainda.</li>}
        </ul>
      </nav>

      <div className={styles.bottom}>
        <hr className={styles.divider} />
        <nav aria-label="Menu principal">
          <ul className={styles.nav}>
            {NAV.map(({ to, label, icon: Icon, match }) => {
              const active = match(pathname);
              return (
                <li key={to}>
                  <NavLink
                    to={to}
                    className={cx(styles.navItem, active && styles.navActive)}
                    aria-current={active ? 'page' : undefined}
                   
                  >
                    <Icon size={18} strokeWidth={1.6} className={styles.navIcon} aria-hidden="true" />
                    <span>{label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <hr className={styles.divider} />
        <NavLink to="/ajustes" className={styles.user} aria-label={`${me.user.name}, abrir ajustes`}>
          <Avatar initials={me.user.initials} size={36} tone="dark" />
          <span className={styles.userText}>
            <span className={styles.userName}>{me.user.name}</span>
            <span className={styles.userSub}>{me.user.role === 'admin' ? 'Administração' : 'Recebendo alertas'}</span>
          </span>
        </NavLink>
      </div>
    </aside>
  );
}

interface PersonItemProps {
  person: PersonSummary;
  now: number;
  meId: string;
  pathname: string;
}

function PersonItem({ person, now, meId, pathname }: PersonItemProps) {
  const status = personStatus(person, { now, meId });
  const href = personHref(person);
  const selected =
    pathname === `/pessoas/${person.elder.id}` ||
    pathname.startsWith(`/pessoas/${person.elder.id}/`) ||
    (person.activeAlert ? pathname === `/alertas/${person.activeAlert.id}` : false);
  return (
    <li>
      <NavLink
        to={href}
       
        className={cx(styles.person, status.tone === 'alert' ? styles.personAlert : selected && styles.personSelected)}
        aria-current={selected ? 'page' : undefined}
      >
        <span className={styles.ring}>
          <StatusRing tone={status.tone} />
        </span>
        <span className={styles.personText}>
          <span className={styles.personName}>{person.elder.name}</span>
          <span className={styles.personStatus}>{status.text}</span>
        </span>
      </NavLink>
    </li>
  );
}
