/**
 * Histórico de alertas (slide 8, RF13): resumo do período, filtros (mês ou últimos 7 dias,
 * pessoa, tipo), gráfico dia a dia e tabela. Os filtros ficam na URL
 * (`?periodo=2026-09&pessoa=<id>&tipo=fall`) e vão para a API e para o relatório em PDF.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { Calendar, Download, FileSpreadsheet, ListFilter, Users } from 'lucide-react';
import { formatMonthYear, periodOf, type HistoryQuery, type HistoryResponse } from '@elderwatch/shared';
import { historyCsvUrl, historyReportUrl, useHistory } from '../../api/hooks';
import { useNow } from '../../api/clock';
import { ActionMenu } from '../../components/admin/ActionMenu';
import { Button } from '../../components/Button/Button';
import { Card, CardHeader } from '../../components/Card/Card';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { Skeleton } from '../../components/Skeleton/Skeleton';
import { DayGrid, DayGridLegend } from '../../components/history/DayGrid';
import { FilterMenu, type FilterOption } from '../../components/history/FilterMenu';
import { HistoryTable } from '../../components/history/HistoryTable';
import { dayGridTitle, historySummary } from '../../components/history/summary';
import { COMPACT_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import { PageHeader } from '../../layout/PageHeader';
import { useSession } from '../../layout/session';
import styles from './HistoryPage.module.css';

/** Linhas da tabela por vez; o mês inteiro já vem do servidor porque o "dia a dia" precisa dele. */
const TABLE_PAGE = 50;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LAST7 = 'last7';

/** Lê os filtros da URL e monta a consulta da API (sempre na ordem período, pessoa, tipo). */
export function queryFromParams(params: URLSearchParams): HistoryQuery {
  const q: HistoryQuery = {};
  const periodo = params.get('periodo');
  if (periodo && (periodo === LAST7 || /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo))) q.period = periodo;
  const pessoa = params.get('pessoa');
  if (pessoa && UUID_RE.test(pessoa)) q.elderId = pessoa;
  const tipo = params.get('tipo');
  if (tipo === 'fall' || tipo === 'sos') q.trigger = tipo;
  return q;
}

/** Mês atual e os 11 anteriores, mais "Últimos 7 dias". */
export function periodOptions(now: number): FilterOption[] {
  const current = periodOf(now);
  const [y, m] = current.split('-').map(Number);
  const months: FilterOption[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(y!, m! - 1 - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push({ value: key, label: formatMonthYear(key) });
  }
  return [{ value: LAST7, label: 'Últimos 7 dias' }, ...months];
}

const TYPE_OPTIONS: FilterOption[] = [
  { value: '', label: 'Todos os tipos' },
  { value: 'fall', label: 'Quedas' },
  { value: 'sos', label: 'Botão SOS' },
];

function download(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export default function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const { me } = useSession();
  const now = useNow(60_000);
  const query = useMemo(() => queryFromParams(params), [params]);
  const history = useHistory(query, { placeholderData: keepPreviousData });
  const data = history.data;
  const [highlight, setHighlight] = useState<string | null>(null);

  const setFilter = (key: 'periodo' | 'pessoa' | 'tipo', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setHighlight(null);
    setParams(next, { replace: false });
  };

  useEffect(() => {
    if (!highlight) return;
    const row = document.getElementById(`alerta-${highlight}`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
  }, [highlight]);

  const period = query.period ?? data?.period ?? periodOf(now);
  const periods = periodOptions(now);
  // mês antigo vindo da URL (fora dos últimos 12): entra na lista para o filtro mostrar o nome certo
  if (!periods.some((o) => o.value === period))
    periods.push({ value: period, label: formatMonthYear(period) });
  const people: FilterOption[] = [
    { value: '', label: 'Todas as pessoas' },
    ...(data?.people ?? []).map((p) => ({ value: p.id, label: p.name })),
  ];
  const isAdmin = me.user.role === 'admin';
  const compact = useMediaQuery(COMPACT_QUERY);
  const exportItems = [
    {
      label: 'Relatório em PDF',
      icon: <Download size={17} strokeWidth={1.75} />,
      onSelect: () => download(historyReportUrl(query)),
    },
    ...(isAdmin
      ? [
          {
            label: 'Planilha (CSV)',
            icon: <FileSpreadsheet size={17} strokeWidth={1.75} />,
            onSelect: () => download(historyCsvUrl(query)),
          },
        ]
      : []),
  ];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Histórico de alertas"
        subtitle={<span className={styles.summary}>{data ? historySummary(data) : ' '}</span>}
        aside={
          !compact && (
            <div className={styles.actions}>
              {isAdmin && (
                <Button
                  size="lg"
                  icon={<FileSpreadsheet size={18} strokeWidth={1.75} />}
                  onClick={() => download(historyCsvUrl(query))}
                >
                  Exportar CSV
                </Button>
              )}
              <Button
                size="lg"
                icon={<Download size={18.5} strokeWidth={1.75} />}
                className={styles.pdf}
                onClick={() => download(historyReportUrl(query))}
              >
                Baixar relatório em PDF
              </Button>
            </div>
          )
        }
      />

      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Filtros do histórico">
          <FilterMenu
            name="Período"
            icon={<Calendar size={18} strokeWidth={1.75} />}
            value={period}
            options={periods}
            onChange={(v) => setFilter('periodo', v)}
          />
          <FilterMenu
            name="Pessoa"
            icon={<Users size={18} strokeWidth={1.75} />}
            value={query.elderId ?? ''}
            options={people}
            onChange={(v) => setFilter('pessoa', v)}
          />
          <FilterMenu
            name="Tipo"
            icon={<ListFilter size={18} strokeWidth={1.75} />}
            value={query.trigger ?? ''}
            options={TYPE_OPTIONS}
            onChange={(v) => setFilter('tipo', v)}
          />
        </div>
        {/* no celular, os downloads ficam num botão só, fora da fileira que rola (o menu não é cortado) */}
        {compact && (
          <ActionMenu
            items={exportItems}
            ariaLabel="Exportar o histórico"
            icon={<Download size={18} strokeWidth={1.75} />}
            className={styles.export}
          />
        )}
      </div>

      {history.isError && !data ? (
        <Card className={styles.gridCard}>
          <p className="t-secondary" role="alert">
            Não foi possível carregar o histórico. {history.error.message}
          </p>
        </Card>
      ) : !data ? (
        <HistorySkeleton />
      ) : (
        <HistoryBody
          key={params.toString()}
          data={data}
          now={now}
          highlight={highlight}
          onSelect={setHighlight}
        />
      )}
    </div>
  );
}

function HistoryBody({
  data,
  now,
  highlight,
  onSelect,
}: {
  data: HistoryResponse;
  now: number;
  highlight: string | null;
  onSelect: (id: string) => void;
}) {
  const people = data.people;
  const [visible, setVisible] = useState(TABLE_PAGE);
  const showMore = useCallback(() => setVisible((v) => v + TABLE_PAGE), []);
  // a linha escolhida no "dia a dia" precisa estar na tabela para receber o foco
  const highlightIndex = highlight ? data.rows.findIndex((r) => r.id === highlight) : -1;
  const shown = data.rows.slice(0, Math.max(visible, highlightIndex + 1));
  return (
    <>
      <Card className={styles.gridCard} aria-labelledby="ew-daygrid-title">
        <CardHeader titleId="ew-daygrid-title" title={dayGridTitle(data.period)} action={<DayGridLegend />} />
        {people.length === 0 ? (
          <EmptyState title="Ninguém acompanhado" />
        ) : (
          <DayGrid
            period={data.period}
            people={people}
            rows={data.rows}
            now={now}
            onSelect={onSelect}
            selectedId={highlight}
          />
        )}
      </Card>
      <Card className={styles.tableCard} aria-label="Alertas do período">
        {data.rows.length === 0 ? (
          <EmptyState title="Nenhum alerta neste período" />
        ) : (
          <>
            <HistoryTable rows={shown} highlightId={highlight} />
            {shown.length < data.rows.length && <LoadMore onMore={showMore} />}
          </>
        )}
      </Card>
    </>
  );
}

/** Rolagem infinita: carrega mais linhas ao chegar perto do fim; o botão serve para teclado e leitor de tela. */
function LoadMore({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onMore();
      },
      { rootMargin: '240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onMore]);
  return (
    <div ref={ref} className={styles.loadMore}>
      <Button variant="ghost" size="sm" onClick={onMore}>
        Mostrar mais alertas
      </Button>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <>
      <Card className={styles.gridCard} aria-busy="true">
        <Skeleton width={220} height={20} />
        <Skeleton height={110} style={{ marginTop: 24 }} />
      </Card>
      <Card className={styles.tableCard}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={30} style={{ marginTop: i ? 18 : 0 }} />
        ))}
      </Card>
    </>
  );
}
