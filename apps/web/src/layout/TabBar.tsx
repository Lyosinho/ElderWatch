/** Abas do celular e do tablet: flutuam no rodapé, no alcance do polegar; só a ativa mostra o nome. */
import { Link, useLocation } from 'react-router';
import { cx } from '../lib/cx';
import { NAV } from './Sidebar';
import styles from './TabBar.module.css';

export function TabBar() {
  const { pathname } = useLocation();
  return (
    <nav className={styles.bar} aria-label="Principal">
      {NAV.map(({ to, short, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={to}
            to={to}
            viewTransition
            className={cx(styles.tab, active && styles.active)}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.label}>{short}</span>
          </Link>
        );
      })}
    </nav>
  );
}
