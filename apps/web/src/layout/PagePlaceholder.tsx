/** Página provisória (substituída pela implementação definitiva de cada tela). */
import { Card } from '../components/Card/Card';
import { PageHeader } from './PageHeader';

export function PagePlaceholder({ title, description }: { title: string; description?: string }) {
  return (
    <div style={{ paddingBottom: 44 }}>
      <PageHeader title={title} subtitle={description ?? 'Esta tela está em construção.'} />
      <Card style={{ marginTop: 27 }}>
        <p className="t-secondary">Conteúdo em breve.</p>
      </Card>
    </div>
  );
}
