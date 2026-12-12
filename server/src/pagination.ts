import { z } from 'zod';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

// ?limit=&offset= for every list endpoint. Bad values are rejected with a 400 rather than silently clamped,
// so a client never believes it got a whole list when it got a slice.
export const paginationFields = {
  limit: z.coerce
    .number({ message: `limit must be a whole number from 1 to ${MAX_LIMIT}` })
    .int(`limit must be a whole number from 1 to ${MAX_LIMIT}`)
    .min(1, `limit must be a whole number from 1 to ${MAX_LIMIT}`)
    .max(MAX_LIMIT, `limit must be a whole number from 1 to ${MAX_LIMIT}`)
    .default(DEFAULT_LIMIT),
  offset: z.coerce
    .number({ message: 'offset must be a whole number, 0 or more' })
    .int('offset must be a whole number, 0 or more')
    .min(0, 'offset must be a whole number, 0 or more')
    .max(1_000_000, 'offset is too large')
    .default(0),
};

export type Page = { limit: number; offset: number };

// What every paginated response carries next to its list.
export function pageInfo(total: number, { limit, offset }: Page) {
  return { total, limit, offset, has_more: offset + limit < total };
}

// LIKE patterns treat % and _ as wildcards; search text from a user must match literally.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
