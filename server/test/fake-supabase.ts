/**
 * Minimal in-memory stand-in for the supabase-js query builder, covering only
 * the calls SupabaseAdapter makes. Lets the adapter contract suite run without
 * a real Supabase project.
 */

type Row = Record<string, unknown>;
type FakeError = { message: string } | null;

export interface FakeResult {
  data: unknown;
  error: FakeError;
}

interface Filter {
  column: string;
  op: 'eq' | 'neq';
  value: unknown;
}

interface Order {
  column: string;
  ascending: boolean;
}

export interface FakeSupabaseOptions {
  missingTables?: string[];
}

export interface FakeSupabaseClient {
  tables: Map<string, Row[]>;
  missing: Set<string>;
  from(table: string): FakeQuery;
}

const TABLES = ['settings', 'courses', 'topics', 'optional_tasks', 'schema_migrations'];

interface FakeStore {
  tables: Map<string, Row[]>;
  missing: Set<string>;
}

export class FakeQuery implements PromiseLike<FakeResult> {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;
  private columns: string | null = null;
  private readonly filters: Filter[] = [];
  private readonly orders: Order[] = [];
  private limitCount: number | null = null;
  private single = false;

  constructor(
    private readonly store: FakeStore,
    private readonly table: string
  ) {}

  select(columns = '*'): this {
    this.columns = columns;
    return this;
  }

  insert(payload: Row | Row[]): this {
    this.op = 'insert';
    this.payload = payload;
    return this;
  }

  update(payload: Row): this {
    this.op = 'update';
    this.payload = payload;
    return this;
  }

  delete(): this {
    this.op = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ column, op: 'eq', value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ column, op: 'neq', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orders.push({ column, ascending: options?.ascending !== false });
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  maybeSingle(): this {
    this.single = true;
    return this;
  }

  then<TResult1 = FakeResult, TResult2 = never>(
    onfulfilled?: ((value: FakeResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled ?? undefined, onrejected ?? undefined);
  }

  private matches(row: Row): boolean {
    return this.filters.every((filter) =>
      filter.op === 'eq' ? row[filter.column] === filter.value : row[filter.column] !== filter.value
    );
  }

  private project(row: Row): Row {
    if (!this.columns || this.columns === '*') return structuredClone(row);
    const out: Row = {};
    for (const column of this.columns.split(',').map((c) => c.trim()).filter(Boolean)) {
      out[column] = structuredClone(row[column]);
    }
    return out;
  }

  private result(rows: Row[]): FakeResult {
    if (this.single) {
      return { data: rows[0] ? this.project(rows[0]) : null, error: null };
    }
    return { data: rows.map((row) => this.project(row)), error: null };
  }

  private execute(): FakeResult {
    if (this.store.missing.has(this.table)) {
      return { data: null, error: { message: `relation "public.${this.table}" does not exist` } };
    }
    const rows = this.store.tables.get(this.table);
    if (!rows) {
      return { data: null, error: { message: `relation "public.${this.table}" does not exist` } };
    }

    if (this.op === 'insert') {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      for (const row of incoming) {
        if (row.id !== undefined && rows.some((existing) => existing.id === row.id)) {
          return {
            data: null,
            error: { message: `duplicate key value violates unique constraint "${this.table}_pkey"` },
          };
        }
      }
      const inserted = incoming.map((row) => structuredClone(row));
      rows.push(...inserted);
      return this.columns ? this.result(inserted) : { data: null, error: null };
    }

    if (this.op === 'update') {
      const matched = rows.filter((row) => this.matches(row));
      const patch = this.payload as Row;
      for (const row of matched) Object.assign(row, structuredClone(patch));
      return this.columns ? this.result(matched) : { data: null, error: null };
    }

    if (this.op === 'delete') {
      const kept = rows.filter((row) => !this.matches(row));
      this.store.tables.set(this.table, kept);
      return { data: null, error: null };
    }

    let matched = rows.filter((row) => this.matches(row));
    if (this.orders.length > 0) {
      matched = [...matched].sort((a, b) => {
        for (const { column, ascending } of this.orders) {
          const av = a[column] as number | string;
          const bv = b[column] as number | string;
          if (av === bv) continue;
          return (av < bv ? -1 : 1) * (ascending ? 1 : -1);
        }
        return 0;
      });
    }
    if (this.limitCount !== null) matched = matched.slice(0, this.limitCount);
    return this.result(matched);
  }
}

export function createFakeSupabaseClient(options: FakeSupabaseOptions = {}): FakeSupabaseClient {
  const tables = new Map<string, Row[]>();
  for (const table of TABLES) tables.set(table, []);
  const missing = new Set(options.missingTables ?? []);
  const store: FakeStore = { tables, missing };
  return {
    tables,
    missing,
    from(table: string) {
      return new FakeQuery(store, table);
    },
  };
}
