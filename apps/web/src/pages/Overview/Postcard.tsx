/** Topo da visão geral no celular: a casa da marca na luz da hora do dia, com a saudação e o resumo. */
import { dayPeriod, formatLongDate, formatTime, type DayPeriod } from '@elderwatch/shared';
import manhaAvif from '../../assets/casa/postal-manha-1200.avif';
import manhaWebp from '../../assets/casa/postal-manha-1200.webp';
import noiteAvif from '../../assets/casa/postal-noite-1200.avif';
import noiteWebp from '../../assets/casa/postal-noite-1200.webp';
import tardeAvif from '../../assets/casa/postal-tarde-1200.avif';
import tardeWebp from '../../assets/casa/postal-tarde-1200.webp';
import styles from './Postcard.module.css';

const ART: Record<DayPeriod, { avif: string; webp: string }> = {
  morning: { avif: manhaAvif, webp: manhaWebp },
  afternoon: { avif: tardeAvif, webp: tardeWebp },
  night: { avif: noiteAvif, webp: noiteWebp },
};

interface PostcardProps {
  title: string;
  subtitle: string;
  now: number;
}

export function Postcard({ title, subtitle, now }: PostcardProps) {
  const art = ART[dayPeriod(now)];
  return (
    <header className={styles.header}>
      <div className={styles.postcard}>
        <picture className={styles.art}>
          <source type="image/avif" srcSet={art.avif} />
          <img src={art.webp} alt="" />
        </picture>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.when}>
          {formatLongDate(now)}, <time dateTime={new Date(now).toISOString()}>{formatTime(now)}</time>
        </p>
      </div>
      <p className={styles.subtitle}>{subtitle}</p>
    </header>
  );
}
