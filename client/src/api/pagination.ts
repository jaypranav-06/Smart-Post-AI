// What every paginated list call returns to its caller.
export type Page<T> = { items: T[]; total: number; hasMore: boolean };

// Rows fetched per request. Small enough to be quick, large enough that most users never need "Load more".
export const PAGE_SIZE = 20;
