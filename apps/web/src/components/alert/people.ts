/**
 * Nomes e artigos de contatos nos textos do alerta ("avisamos o Pedro", "por SMS, a Dra. Lúcia").
 * Contatos não têm pronome cadastrado; o artigo é inferido pelo título ("Dra.", "Seu") ou pelo
 * primeiro nome (terminação em "a" = feminino), com uma lista curta de exceções comuns.
 */
import { firstName } from '@elderwatch/shared';

const FEMININE_TITLES = new Set(['dra', 'sra', 'srta', 'dona', 'profa']);
const MASCULINE_TITLES = new Set(['dr', 'sr', 'seu', 'prof']);

/** Nomes femininos que não terminam em "a" e masculinos que terminam (casos comuns no Brasil). */
const FEMININE_EXCEPTIONS = new Set([
  'alice', 'beatriz', 'carmen', 'cleide', 'daniele', 'denise', 'ester', 'gisele', 'inês', 'ines', 'isabel', 'ivone',
  'jaqueline', 'joice', 'karen', 'lourdes', 'michele', 'miriam', 'nicole', 'raquel', 'rose', 'ruth', 'simone', 'suelen',
  'vitória', 'yasmin', 'aline', 'eliane', 'cristiane', 'luciane', 'viviane', 'franciele', 'gabriele', 'rafaele', 'ellen',
]);
const MASCULINE_EXCEPTIONS = new Set(['luca', 'lucca', 'nicola', 'joshua', 'garcia', 'costa']);

const titleOf = (name: string): string | null => {
  const w = name.trim().split(/\s+/)[0]?.toLowerCase().replace(/\.$/, '') ?? '';
  return FEMININE_TITLES.has(w) || MASCULINE_TITLES.has(w) ? w : null;
};

/** Artigo definido para um contato: "a" ou "o". */
export function articleFor(name: string): 'a' | 'o' {
  const title = titleOf(name);
  if (title) return FEMININE_TITLES.has(title) ? 'a' : 'o';
  const first = firstName(name).toLowerCase();
  if (FEMININE_EXCEPTIONS.has(first)) return 'a';
  if (MASCULINE_EXCEPTIONS.has(first)) return 'o';
  return first.endsWith('a') ? 'a' : 'o';
}

/** Nome curto: "Dra. Lúcia Mendes" → "Dra. Lúcia", "Pedro Souza" → "Pedro". */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  if (titleOf(name) && words.length > 1) return `${words[0]} ${words[1]}`;
  return firstName(name);
}

/** "o Pedro", "a Dra. Lúcia". */
export function withArticle(name: string): string {
  return `${articleFor(name)} ${shortName(name)}`;
}

/** Concordância do particípio: "chamado"/"chamada" (ou plural). */
export function participle(names: string[], masc: string, fem: string, mascPlural: string, femPlural: string): string {
  if (names.length > 1) return names.every((n) => articleFor(n) === 'a') ? femPlural : mascPlural;
  return names[0] && articleFor(names[0]) === 'a' ? fem : masc;
}

/** Junta itens com vírgulas e "e": ["a", "b", "c"] → "a, b e c". */
export function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}
