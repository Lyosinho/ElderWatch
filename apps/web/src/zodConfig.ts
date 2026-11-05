/**
 * O painel roda com CSP sem `unsafe-eval`. O Zod 4 testa `new Function` para compilar validações
 * mais rápidas; mesmo capturado, esse teste gera uma violação de CSP (e um erro no console) a cada
 * página. No modo `jitless` o Zod não faz o teste. Importado antes de tudo em main.tsx.
 */
import { z } from 'zod';

z.config({ jitless: true });
