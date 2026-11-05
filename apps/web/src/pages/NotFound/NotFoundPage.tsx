/** Rota inexistente. */
import { Button } from '../../components/Button/Button';
import { Card } from '../../components/Card/Card';
import { PageHeader } from '../../layout/PageHeader';

export default function NotFoundPage() {
  return (
    <div style={{ paddingBottom: 44 }}>
      <PageHeader title="Página não encontrada" subtitle="O endereço pode ter mudado ou não existe mais." />
      <Card style={{ marginTop: 27 }}>
        <Button href="/" variant="primary">
          Voltar para a visão geral
        </Button>
      </Card>
    </div>
  );
}
