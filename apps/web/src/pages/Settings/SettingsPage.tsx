/**
 * Ajustes (TELAS.md): perfil e senha, notificações neste aparelho, pessoas acompanhadas,
 * contatos de emergência (RF16), usuários (administrador), privacidade (LGPD) e sobre.
 * Uma seção por vez, escolhida pelo endereço (`/ajustes#notificacoes`). No computador, a lista
 * de seções fica à esquerda; no celular, a lista vira a primeira tela e cada seção abre por cima.
 */
import { useEffect, type ComponentType } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Bell, ChevronLeft, ChevronRight, Info, Lock, LogOut, PhoneCall, ShieldCheck, UserRound, Users } from 'lucide-react';
import { useLogout } from '../../api/hooks';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import { cx } from '../../lib/cx';
import { COMPACT_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import { AboutSection } from './sections/AboutSection';
import { ContactsSection } from './sections/ContactsSection';
import { NotificationsSection } from './sections/NotificationsSection';
import { PeopleSection } from './sections/PeopleSection';
import { PrivacySection } from './sections/PrivacySection';
import { ProfileSection } from './sections/ProfileSection';
import { UsersSection } from './sections/UsersSection';
import styles from './SettingsPage.module.css';

export interface SettingsSectionDef {
  id: string;
  label: string;
  description: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  adminOnly?: boolean;
  Component: ComponentType;
}

export const SECTIONS: SettingsSectionDef[] = [
  { id: 'perfil', label: 'Seu perfil', description: 'Nome, telefone e senha', icon: UserRound, Component: ProfileSection },
  { id: 'notificacoes', label: 'Notificações', description: 'Alertas neste aparelho e alarme', icon: Bell, Component: NotificationsSection },
  { id: 'pessoas', label: 'Pessoas acompanhadas', description: 'Endereço, faixa normal e consentimento', icon: Users, Component: PeopleSection },
  { id: 'contatos', label: 'Contatos de emergência', description: 'Quem é avisado e como', icon: PhoneCall, Component: ContactsSection },
  { id: 'usuarios', label: 'Usuários', description: 'Contas de acesso ao painel', icon: ShieldCheck, adminOnly: true, Component: UsersSection },
  { id: 'privacidade', label: 'Privacidade', description: 'Dados coletados e seus direitos', icon: Lock, Component: PrivacySection },
  { id: 'sobre', label: 'Sobre', description: 'Versões e equipe', icon: Info, Component: AboutSection },
];

export function visibleSections(isAdmin: boolean): SettingsSectionDef[] {
  return SECTIONS.filter((s) => !s.adminOnly || isAdmin);
}

export default function SettingsPage() {
  const { me } = useSession();
  const isAdmin = me.user.role === 'admin';
  const compact = useMediaQuery(COMPACT_QUERY);
  const { hash } = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const sections = visibleSections(isAdmin);
  const requested = decodeURIComponent(hash.replace(/^#/, ''));
  const current = sections.find((s) => s.id === requested) ?? (compact ? null : sections[0]!);

  useEffect(() => {
    // ao trocar de seção, volta ao topo do conteúdo (no celular, a seção abre como uma tela)
    if (requested) window.scrollTo({ top: 0 });
  }, [requested]);

  const onLogout = () =>
    logout.mutate(undefined, {
      onSettled: () => navigate('/entrar', { replace: true }),
    });

  const nav = (
    <nav className={styles.nav} aria-label="Seções dos ajustes">
      <ul className={styles.navList}>
        {sections.map((s) => {
          const Icon = s.icon;
          const active = current?.id === s.id;
          return (
            <li key={s.id}>
              <Link to={`#${s.id}`} className={cx(styles.navItem, active && styles.navActive)} aria-current={active ? 'page' : undefined}>
                <Icon size={18} strokeWidth={1.6} className={styles.navIcon} />
                <span className={styles.navText}>
                  <span className={styles.navLabel}>{s.label}</span>
                  {compact && <span className={styles.navDescription}>{s.description}</span>}
                </span>
                {compact && <ChevronRight size={18} strokeWidth={1.75} className={styles.navChevron} />}
              </Link>
            </li>
          );
        })}
      </ul>
      <button type="button" className={styles.logout} onClick={onLogout} disabled={logout.isPending}>
        <LogOut size={18} strokeWidth={1.6} />
        <span>{logout.isPending ? 'Saindo…' : 'Sair do painel'}</span>
      </button>
    </nav>
  );

  // celular: lista de seções → seção
  if (compact) {
    return (
      <div className={styles.page}>
        {current ? (
          <>
            <Link to="/ajustes" className={styles.back}>
              <ChevronLeft size={18} strokeWidth={1.75} />
              Ajustes
            </Link>
            {/* o card da seção já tem o título; repetir em cima mostrava "Seu perfil" duas vezes */}
            <h1 className="sr-only">{current.label}</h1>
            <div className={cx(styles.content, styles.mobileContent)}>
              <current.Component />
            </div>
          </>
        ) : (
          <>
            <PageHeader title="Ajustes" subtitle={`${me.user.name} · ${isAdmin ? 'Administração' : 'Cuidador'}`} />
            <div className={styles.mobileList}>{nav}</div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <PageHeader title="Ajustes" subtitle="Seu perfil, as notificações deste aparelho, as pessoas acompanhadas e quem recebe os alertas." />
      <div className={styles.layout}>
        {nav}
        <div className={styles.content}>{current && <current.Component key={current.id} />}</div>
      </div>
    </div>
  );
}
