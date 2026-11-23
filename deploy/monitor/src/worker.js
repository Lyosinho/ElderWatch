/**
 * Monitor externo do ElderWatch (Cloudflare Worker, plano grátis). A cada minuto chama
 * /api/health de fora do servidor, guarda o resultado no D1 e, com DISCORD_WEBHOOK_URL definido,
 * avisa no Discord quando o site cai e quando volta. A página mostra a disponibilidade e o tempo
 * de resposta (p50/p95/p99) medidos de fora: quem vigia o servidor não pode cair junto com ele.
 */
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const KEEP_DAYS = 90;
const TIMEOUT_MS = 10_000;
/** Dias no fuso de Brasília (UTC−3, sem horário de verão). */
const BRT_OFFSET_MS = 3 * 3_600_000;
const TZ = 'America/Sao_Paulo';

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(check(env));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/' && url.pathname !== '/api/status') return new Response('Não encontrado', { status: 404 });
    const summary = await summarize(env, Date.now());
    if (url.pathname === '/api/status') {
      return Response.json(summary, { headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    }
    return new Response(renderPage(summary, env), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        // a zona injeta o Web Analytics da Cloudflare (sem cookies) nas páginas HTML
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; script-src https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    });
  },
};

async function probe(target) {
  const t0 = Date.now();
  try {
    const res = await fetch(target, { headers: { 'user-agent': 'elderwatch-status' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.json().catch(() => null);
    return { ok: res.ok && body?.ok === true, status: res.status, ms: Date.now() - t0 };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - t0 };
  }
}

async function check(env) {
  const at = Date.now();
  // uma falha isolada pode ser a rede no meio do caminho: confirma antes de contar como queda
  let result = await probe(env.TARGET_URL);
  if (!result.ok) result = await probe(env.TARGET_URL);
  await env.DB.batch([
    env.DB.prepare('insert or replace into checks (at, ok, ms, status) values (?1, ?2, ?3, ?4)').bind(at, result.ok ? 1 : 0, result.ms, result.status),
    env.DB.prepare('delete from checks where at < ?1').bind(at - KEEP_DAYS * DAY_MS),
  ]);
  const last = await env.DB.prepare('select at, up from incidents order by at desc limit 1').first();
  const up = result.ok ? 1 : 0;
  if (last && last.up === up) return;
  await env.DB.prepare('insert into incidents (at, up, status) values (?1, ?2, ?3)').bind(at, up, result.status).run();
  // a primeira checagem só registra o estado inicial
  if (last) await notify(env, result, at, at - last.at);
}

function clockTime(ms) {
  return new Date(ms).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
}

function formatDuration(ms) {
  const min = Math.max(1, Math.round(ms / MINUTE_MS));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 === 0 ? `${h} h` : `${h} h ${min % 60} min`;
}

async function notify(env, result, at, sinceChangeMs) {
  if (!env.DISCORD_WEBHOOK_URL) return;
  const reason = result.status ? `HTTP ${result.status}` : `sem resposta em ${TIMEOUT_MS / 1000} s`;
  const content = result.ok
    ? `ElderWatch voltou às ${clockTime(at)}, depois de ${formatDuration(sinceChangeMs)} fora do ar.`
    : `ElderWatch fora do ar desde ${clockTime(at)} (${reason}). Status: ${env.STATUS_URL}`;
  await fetch(env.DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  }).catch(() => undefined);
}

function percentileOfSorted(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

function uptimeOf(row) {
  return row && row.n > 0 ? row.up / row.n : null;
}

async function summarize(env, now) {
  const db = env.DB;
  const [w24, w7, w30, lat, days, incidents, lastCheck, firstCheck] = await db.batch([
    db.prepare('select count(*) as n, coalesce(sum(ok), 0) as up from checks where at >= ?1').bind(now - DAY_MS),
    db.prepare('select count(*) as n, coalesce(sum(ok), 0) as up from checks where at >= ?1').bind(now - 7 * DAY_MS),
    db.prepare('select count(*) as n, coalesce(sum(ok), 0) as up from checks where at >= ?1').bind(now - 30 * DAY_MS),
    db.prepare('select ms from checks where at >= ?1 and ok = 1 order by ms').bind(now - DAY_MS),
    // o D1 passa números do JavaScript como REAL: sem o cast, a divisão não dá o dia inteiro
    db.prepare('select cast((at - ?2) / ?3 as integer) as day, count(*) as n, coalesce(sum(ok), 0) as up from checks where at >= ?1 group by day order by day').bind(
      now - 30 * DAY_MS,
      BRT_OFFSET_MS,
      DAY_MS,
    ),
    db.prepare('select at, up, status from incidents order by at desc limit 8'),
    db.prepare('select at, ok, ms, status from checks order by at desc limit 1'),
    db.prepare('select min(at) as at from checks'),
  ]);
  const ms = lat.results.map((r) => r.ms);
  const today = Math.floor((now - BRT_OFFSET_MS) / DAY_MS);
  const byDay = new Map(days.results.map((d) => [d.day, d]));
  return {
    at: now,
    since: firstCheck.results[0]?.at ?? null,
    last: lastCheck.results[0] ?? null,
    uptime: { day: uptimeOf(w24.results[0]), week: uptimeOf(w7.results[0]), month: uptimeOf(w30.results[0]) },
    checks24h: w24.results[0]?.n ?? 0,
    latency24h: { n: ms.length, p50Ms: percentileOfSorted(ms, 50), p95Ms: percentileOfSorted(ms, 95), p99Ms: percentileOfSorted(ms, 99) },
    days: Array.from({ length: 30 }, (_, i) => {
      const day = today - 29 + i;
      const d = byDay.get(day);
      return { day: day * DAY_MS + BRT_OFFSET_MS, n: d?.n ?? 0, up: d?.up ?? 0 };
    }),
    incidents: incidents.results,
  };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function percent(v) {
  if (v === null) return '—';
  return `${(Math.floor(v * 10_000) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function msText(v) {
  if (v === null) return '—';
  return v < 1000 ? `${v} ms` : `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
}

function dayLabel(ms) {
  return new Date(ms).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' });
}

function dateTime(ms) {
  return new Date(ms).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function dayClass(d) {
  if (d.n === 0) return 'empty';
  return d.up === d.n ? 'good' : 'bad';
}

function dayText(d) {
  if (d.n === 0) return `${dayLabel(d.day)}: sem medidas`;
  return `${dayLabel(d.day)}: ${percent(d.up / d.n)} no ar (${d.n.toLocaleString('pt-BR')} checagens)`;
}

function incidentText(i, since) {
  if (i.at === since) return i.up ? 'começou a medir, no ar' : 'começou a medir, fora do ar';
  if (i.up) return 'voltou';
  return i.status ? `caiu (HTTP ${i.status})` : 'caiu (sem resposta)';
}

function statusLine(s) {
  if (!s.last) return { cls: 'empty', text: 'Aguardando a primeira checagem' };
  if (s.last.ok) return { cls: 'good', text: 'Funcionando' };
  const since = s.incidents.find((i) => i.up === 0);
  return { cls: 'bad', text: since ? `Fora do ar desde ${dateTime(since.at)}` : 'Fora do ar' };
}

function renderPage(s, env) {
  const state = statusLine(s);
  const bars = s.days
    .map((d) => `<li class="bar ${dayClass(d)}" title="${escapeHtml(dayText(d))}"><span class="sr">${escapeHtml(dayText(d))}</span></li>`)
    .join('');
  const rows = s.days
    .filter((d) => d.n > 0)
    .reverse()
    .map((d) => `<tr><td>${dayLabel(d.day)}</td><td>${percent(d.up / d.n)}</td><td>${d.n.toLocaleString('pt-BR')}</td></tr>`)
    .join('');
  const incidents = s.incidents.length
    ? s.incidents
        .map((i) => `<li><span class="dot ${i.up ? 'good' : 'bad'}" aria-hidden="true"></span>${dateTime(i.at)} · ${incidentText(i, s.since)}</li>`)
        .join('')
    : '<li>Nenhuma mudança registrada.</li>';
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="60">
<title>ElderWatch · status</title>
<style>
  :root { --bg: #edf0f0; --surface: #fff; --text: #1c2326; --text-2: #5e6a6e; --text-3: #8a9598; --border: #dce1e2; --track: #e6eaeb; --green: #2f8a62; --green-tint: #e3f1ea; --green-text: #1f6647; --orange: #e0602e; --orange-tint: #fcefe8; --orange-text: #b84a1e; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 48px 24px 64px; }
  h1 { font-size: 30px; line-height: 1.15; letter-spacing: -0.02em; margin: 0 0 6px; }
  .sub { color: var(--text-2); margin: 0 0 28px; }
  .card { background: var(--surface); border-radius: 18px; padding: 24px 26px; margin-top: 18px; }
  .state { display: flex; align-items: center; gap: 12px; font-size: 20px; font-weight: 600; }
  .dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; margin-right: 8px; vertical-align: middle; }
  .state .dot { width: 14px; height: 14px; margin: 0; }
  .dot.good { background: var(--green); box-shadow: 0 0 0 5px var(--green-tint); }
  .dot.bad { background: var(--orange); box-shadow: 0 0 0 5px var(--orange-tint); }
  .dot.empty { background: var(--text-3); }
  .meta { color: var(--text-2); font-size: 13.5px; margin: 6px 0 0; }
  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; margin: 0; }
  .tiles div { display: flex; flex-direction: column-reverse; justify-content: flex-end; gap: 2px; }
  dt { color: var(--text-2); font-size: 13.5px; }
  dd { margin: 0; font-size: 28px; line-height: 34px; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  h2 { font-size: 17px; margin: 0 0 14px; }
  .bars { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); gap: 2px; list-style: none; margin: 0; padding: 0; height: 40px; }
  .bar { border-radius: 4px; background: var(--track); }
  .bar.good { background: var(--green); }
  .bar.bad { background: var(--orange); }
  .axis { display: flex; justify-content: space-between; color: var(--text-3); font-size: 12.5px; margin-top: 6px; }
  .legend { display: flex; gap: 18px; color: var(--text-2); font-size: 13px; margin-top: 12px; flex-wrap: wrap; }
  .legend span::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; background: var(--track); }
  .legend .good::before { background: var(--green); }
  .legend .bad::before { background: var(--orange); }
  ul.events { list-style: none; margin: 0; padding: 0; }
  ul.events li { padding: 8px 0; border-top: 1px solid var(--border); font-variant-numeric: tabular-nums; }
  ul.events li:first-child { border-top: 0; }
  details { margin-top: 14px; color: var(--text-2); font-size: 13.5px; }
  table { border-collapse: collapse; margin-top: 8px; font-variant-numeric: tabular-nums; }
  td, th { text-align: left; padding: 4px 18px 4px 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  footer { color: var(--text-3); font-size: 13px; margin-top: 26px; }
  a { color: inherit; }
  @media (max-width: 600px) { .tiles { grid-template-columns: 1fr; } .bars { height: 32px; } }
</style>
</head>
<body>
<main>
  <h1>ElderWatch · status</h1>
  <p class="sub">Medido de fora do servidor, a cada minuto, por um Cloudflare Worker.</p>

  <section class="card" aria-label="Situação agora">
    <div class="state"><span class="dot ${state.cls}" aria-hidden="true"></span>${escapeHtml(state.text)}</div>
    <p class="meta">${s.last ? `Última checagem: ${dateTime(s.last.at)} · ${msText(s.last.ms)}` : 'Sem checagens ainda'} · <a href="${escapeHtml(env.SITE_URL)}">${escapeHtml(env.SITE_URL.replace(/^https?:\/\//, ''))}</a></p>
  </section>

  <section class="card" aria-labelledby="disp">
    <h2 id="disp">Disponibilidade</h2>
    <dl class="tiles">
      <div><dt>Últimas 24 h</dt><dd>${percent(s.uptime.day)}</dd></div>
      <div><dt>7 dias</dt><dd>${percent(s.uptime.week)}</dd></div>
      <div><dt>30 dias</dt><dd>${percent(s.uptime.month)}</dd></div>
    </dl>
  </section>

  <section class="card" aria-labelledby="tempo">
    <h2 id="tempo">Tempo de resposta visto de fora (24 h)</h2>
    <dl class="tiles">
      <div><dt>p50</dt><dd>${msText(s.latency24h.p50Ms)}</dd></div>
      <div><dt>p95</dt><dd>${msText(s.latency24h.p95Ms)}</dd></div>
      <div><dt>p99</dt><dd>${msText(s.latency24h.p99Ms)}</dd></div>
    </dl>
    <p class="meta">${s.latency24h.n.toLocaleString('pt-BR')} respostas. O tempo inclui a viagem de ida e volta entre a rede da Cloudflare e o servidor em São Paulo.</p>
  </section>

  <section class="card" aria-labelledby="dias">
    <h2 id="dias">Últimos 30 dias</h2>
    <ol class="bars">${bars}</ol>
    <div class="axis"><span>${dayLabel(s.days[0].day)}</span><span>hoje</span></div>
    <div class="legend"><span class="good">Sem falhas</span><span class="bad">Com falhas</span><span>Sem medidas</span></div>
    <details><summary>Ver em tabela</summary><table><thead><tr><th>Dia</th><th>No ar</th><th>Checagens</th></tr></thead><tbody>${rows || '<tr><td colspan="3">Sem medidas ainda.</td></tr>'}</tbody></table></details>
  </section>

  <section class="card" aria-labelledby="eventos">
    <h2 id="eventos">Quedas e retornos</h2>
    <ul class="events">${incidents}</ul>
  </section>

  <footer>${s.since ? `Medindo desde ${dateTime(s.since)}.` : ''} A página se atualiza sozinha a cada minuto.</footer>
</main>
</body>
</html>`;
}
