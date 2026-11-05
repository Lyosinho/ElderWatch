/**
 * Os fixtures dos testes visuais precisam seguir exatamente o contrato da API
 * (packages/shared): assim o painel testado com eles funciona igual com o backend real.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import {
  alertDetailSchema,
  alertSummarySchema,
  elderDetailSchema,
  historyResponseSchema,
  meSchema,
  overviewResponseSchema,
  peopleResponseSchema,
  readingsResponseSchema,
  userRefSchema,
  contactSchema,
  deviceDetailSchema,
  deviceSummarySchema,
  firmwareReleaseSchema,
  userSummarySchema,
} from '@elderwatch/shared';

const SCHEMAS: Array<[RegExp, ZodType]> = [
  [/^GET \/api\/me$/, meSchema],
  [/^GET \/api\/people$/, peopleResponseSchema],
  [/^GET \/api\/overview$/, overviewResponseSchema],
  [/^GET \/api\/alerts\/active$/, alertSummarySchema.array()],
  [/^GET \/api\/alerts\/[0-9a-f-]{36}$/, alertDetailSchema],
  [/^GET \/api\/alerts(\?.*)?$/, historyResponseSchema],
  [/^GET \/api\/elders\/[0-9a-f-]{36}$/, elderDetailSchema],
  [/^GET \/api\/elders\/[0-9a-f-]{36}\/readings(\?.*)?$/, readingsResponseSchema],
  [/^GET \/api\/users\/options$/, userRefSchema.array()],
  [/^GET \/api\/users$/, userSummarySchema.array()],
  [/^GET \/api\/devices$/, deviceSummarySchema.array()],
  [/^GET \/api\/devices\/[0-9a-f-]{36}$/, deviceDetailSchema],
  [/^GET \/api\/firmware$/, firmwareReleaseSchema.array()],
  [/^GET \/api\/elders\/[0-9a-f-]{36}\/contacts$/, contactSchema.array()],
  [/^POST \/api\/alerts\/[0-9a-f-]{36}\/(on-the-way|close)$/, alertDetailSchema],
];

/** Escritas que respondem 204 (corpo `null` no fixture) não têm corpo a validar. */
const isNoContentWrite = (route: string, body: unknown) => body === null && !route.startsWith('GET ');

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('fixtures dos testes visuais', () => {
  it('existe pelo menos um fixture', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const fx = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as { routes: Record<string, unknown> };
    for (const [route, body] of Object.entries(fx.routes)) {
      if (isNoContentWrite(route, body)) continue;
      const schema = SCHEMAS.find(([re]) => re.test(route))?.[1];
      it(`${file}: ${route} segue o contrato`, () => {
        expect(schema, `sem esquema conhecido para ${route}`).toBeDefined();
        const r = schema!.safeParse(body);
        if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 5), null, 2));
      });
    }
  }
});
