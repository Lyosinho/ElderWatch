/**
 * Erro ao abrir uma tela: sem internet o arquivo da tela não carrega, e com uma versão nova no ar os
 * arquivos mudam de nome. No lugar da página de erro do React Router (em inglês), um aviso que tenta
 * de novo sozinho quando a conexão volta.
 */
import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { Button } from '../components/Button/Button';
import { Card } from '../components/Card/Card';
import { PageHeader } from './PageHeader';

const reload = () => window.location.reload();
const AUTO_RELOAD_KEY = 'ew-route-error-reload';

/** Arquivo de uma tela que não existe mais: o painel foi atualizado enquanto estava aberto. */
function isStaleBuild(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|preload CSS|Importing a module script failed|Loading chunk/i.test(message);
}

export function RouteError() {
  const error = useRouteError();
  useEffect(() => {
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, []);
  // com internet, versão nova no ar: recarrega uma vez sozinho (no máximo a cada 30 s, sem laço)
  useEffect(() => {
    if (!navigator.onLine || !isStaleBuild(error)) return;
    const last = Number(sessionStorage.getItem(AUTO_RELOAD_KEY) ?? 0);
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now()));
    reload();
  }, [error]);
  return (
    <div style={{ paddingBottom: 44 }}>
      <PageHeader
        title="Não deu para abrir esta tela"
        subtitle="Confira a internet. Quando a conexão voltar, a tela abre sozinha."
      />
      <Card style={{ marginTop: 27 }}>
        <Button variant="primary" onClick={reload}>
          Tentar de novo
        </Button>
      </Card>
    </div>
  );
}
