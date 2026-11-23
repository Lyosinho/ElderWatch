-- Banco D1 do monitor externo (deploy/monitor). Aplicar com:
--   npx wrangler d1 execute elderwatch-status --remote --file schema.sql
create table if not exists checks (
  at integer primary key,  -- início da checagem (ms desde 1970)
  ok integer not null,     -- 1 = /api/health respondeu ok
  ms integer not null,     -- tempo de resposta visto de fora
  status integer not null  -- código HTTP; 0 = sem resposta
);

-- mudanças de estado (queda e retorno), para a lista da página e o aviso no Discord
create table if not exists incidents (
  at integer primary key,
  up integer not null,
  status integer not null
);
