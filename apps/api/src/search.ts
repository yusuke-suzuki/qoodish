import { and, or, type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { characters } from './text.ts';

const INDEXED_TERM_LENGTH = 3;
const FULLTEXT_TERM_LENGTH = 2;

export const SEARCH_LIMIT = 20;
export const MAX_SEARCH_TERMS = 10;

export type SearchTarget = {
  index: string;
  id: SQLWrapper;
  columns: string[];
  rowsOf?: (rowids: SQL) => SQLWrapper;
};

export function searchTerms(input: string): string[] {
  return [
    ...new Set(
      input
        .replaceAll('"', '')
        .split(/\s+/u)
        .filter((term) => term.length > 0)
    )
  ];
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function phrase(columns: readonly string[], term: string): string {
  return `{${columns.join(' ')}} : "${term}"`;
}

function termCondition(target: SearchTarget, term: string): SQL {
  const index = sql.identifier(target.index);
  const rowids =
    characters(term) >= INDEXED_TERM_LENGTH
      ? sql`(SELECT rowid FROM ${index} WHERE ${index} MATCH ${phrase(target.columns, term)})`
      : sql`(SELECT rowid FROM ${index} WHERE ${or(
          ...target.columns.map(
            (column) =>
              sql`${sql.identifier(column)} LIKE ${`%${escapeLike(term)}%`} ESCAPE '\\'`
          )
        )})`;

  return sql`${target.id} IN ${target.rowsOf ? target.rowsOf(rowids) : rowids}`;
}

export function searchCondition(
  input: string,
  targets: SearchTarget | readonly SearchTarget[]
): SQL | null {
  const terms = searchTerms(input);

  if (terms.every((term) => characters(term) < FULLTEXT_TERM_LENGTH)) {
    return null;
  }

  const searched = Array.isArray(targets) ? targets : [targets];

  return and(
    ...terms.map(
      (term) =>
        or(...searched.map((target) => termCondition(target, term))) as SQL
    )
  ) as SQL;
}
