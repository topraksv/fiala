/**
 * What every member's stand-in server shares, as the engine meets it through
 * supabase-js: the PostgREST calls, the cursor RPC, Storage and the session. It
 * keeps what the migrations decide for every table — the server's clock in
 * microseconds, one `now()` per statement, the delete generation, a statement
 * that fails whole — and leaves a member's own rules (who may read and write
 * which row, its triggers, its RPCs) to the hooks a `FakeCloud` overrides, in
 * the order an upsert calls them: `stamp`, `keyColumns`, `guard`, `refused`,
 * `violates`.
 */

export type Row = Record<string, unknown>;
// `status` is Storage's: set, possibly undefined, on every error it returns.
export type Failure = { message: string; code?: string; status?: number };
export type Reply = { data: unknown; error: Failure | null };
type Stored = { owner: string; bytes: Uint8Array; at: number };
type Filter = { after?: { us: number; id: string }; from?: number; limit: number; eq?: [string, string][]; ids?: string[] };

/**
 * A Storage bucket: the paths it takes, the types it takes, the tables whose
 * rows name a file by `column`, and the RPCs that list the caller's objects
 * (`own`) and those no live row names (`unnamed`). `seeLive` lets a row see
 * its file only while it is not deleted.
 */
export type Bucket = { pattern: RegExp; types: string[]; tables: string[]; column: string; own: string; unnamed: string; seeLive?: boolean };
/** `tables` are the synced ones; `container` is the column a pull is narrowed by; `timestamps` are normalised on write. */
export type Profile = { tables: string[]; container?: string; timestamps?: string[]; buckets?: Record<string, Bucket> };

const PHOTO_OBJECT = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(full|thumb)\.jpg$/;
/** The `photos` bucket; no table names a photo until a member says which do. */
export const PHOTOS: Bucket = { pattern: PHOTO_OBJECT, types: ["image/jpeg"], tables: [], column: "photo_id", own: "own_photo_objects", unnamed: "unnamed_photos" };

/** Microseconds since the epoch, as Postgres keeps a timestamptz. */
export function micros(value: string): number {
  const match = /^(.*T\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) return Number.NaN;
  const fraction = (match[2] ?? "").padEnd(6, "0").slice(0, 6);
  return Date.parse(`${match[1]}${match[3]}`) * 1000 + Number(fraction);
}

export function timestamptz(us: number): string {
  const iso = new Date(Math.floor(us / 1000)).toISOString();
  return `${iso.slice(0, 19)}.${String(us % 1_000_000).padStart(6, "0")}+00:00`;
}

export class CloudCore {
  readonly tables: Map<string, Map<string, Row>>;
  /** Each bucket's objects, apart, so a test reads each alone. */
  protected readonly stores: Map<string, Map<string, Stored>>;
  /** Who the client's session belongs to; `null` is signed out. */
  user: string | null = null;
  /** The next answers `auth.refreshSession` gives, then a fresh session. */
  refreshFailures: Failure[] = [];
  /** A failure the next PostgREST calls meet before doing anything. */
  failures: Failure[] = [];
  /** What `auth.getSession` answers with while set. */
  sessionFailure: Failure | null = null;
  /** What every Storage download meets while set. */
  downloadFailure: Failure | null = null;
  /** What the next upsert's or page's answer becomes on its way back, as a proxy that cuts or garbles a reply would. */
  garble: ((answer: Row[]) => Row[] | null) | null = null;
  /** One failure for the first request whose name starts so, as `failures` is for the next of any. */
  readonly failOn = new Map<string, Failure>();
  private readonly holds = new Map<string, Promise<void>>();
  readonly requests: string[] = [];
  /** Ahead of any device's clock, so a pulled row always looks newer than a local edit. */
  protected clock = Date.parse("2030-01-01T00:00:00Z") * 1000;
  private readonly buckets: Record<string, Bucket>;
  private readonly container: string | undefined;
  private readonly timestamps: string[];

  constructor(profile: Profile) {
    this.tables = new Map(profile.tables.map((table) => [table, new Map()]));
    this.buckets = { photos: PHOTOS, ...profile.buckets };
    this.stores = new Map(Object.keys(this.buckets).map((name) => [name, new Map()]));
    this.container = profile.container;
    this.timestamps = profile.timestamps ?? ["created_at", "deleted_at"];
  }

  /** The `photos` bucket's objects. */
  get objects(): Map<string, Stored> {
    return this.stores.get("photos")!;
  }

  protected now(): number {
    // 1.000123 ms a statement, so two statements never share a millisecond's
    // worth of microseconds and a cursor's truncation is always exercised.
    this.clock += 1123;
    return this.clock;
  }

  /**
   * The columns a table's rows are keyed by. Written again in each member
   * rather than imported from `src/kit/sync/rows.ts`, so a key the client gets
   * wrong is one this server does not have.
   */
  protected keyColumns(_table: string): string[] {
    return ["user_id", "id"];
  }

  protected keyOf(table: string, row: Row): string {
    return this.keyColumns(table).map((column) => String(row[column])).join("|");
  }

  /** What a row is given before anything reads it: the person it belongs to, as a trigger or a default would. */
  protected stamp(_table: string, _row: Row, _uid: string): void {}

  /**
   * The triggers: what a write may not change. Called with the row about to
   * be stored (`old` the one it replaces, if any) and the statement's time
   * `at`; it mutates `next`, or answers the row to store instead.
   */
  protected guard(_table: string, _next: Row, _old: Row | undefined, _uid: string, _at: number, _staged: Map<string, Row>): Row | void {}

  /** The policies: whether a write is refused. `row` is what the client sent, `next` what would be stored. */
  protected refused(_table: string, _row: Row, next: Row, _old: Row | undefined, uid: string): boolean {
    return next.user_id !== uid;
  }

  /** The check constraints: whether a row is refused with a 23514. */
  protected violates(_table: string, _next: Row): boolean {
    return false;
  }

  protected visible(_table: string, row: Row, uid: string): boolean {
    return row.user_id === uid;
  }

  protected writable(_table: string, row: Row, uid: string, _old: Row | undefined): boolean {
    return row.user_id === uid;
  }

  /** A member's own RPCs; `null` leaves the call to the core's. */
  protected rpc(_name: string, _args: Record<string, unknown>, _uid: string): Reply | null {
    return null;
  }

  /** The cursor rows beyond one per table. */
  protected cursorRows(_uid: string): Row[] {
    return [];
  }

  /** What `rows` holds on the server now, whoever it belongs to. */
  rows(table: string): Row[] {
    return [...this.tables.get(table)!.values()].map((row) => ({ ...row }));
  }

  /** A row a statement wrote this long before the latest one: a transaction that committed late. */
  insertLate(table: string, row: Row, microsBefore: number): void {
    const latest = Math.max(...this.rows(table).map((stored) => micros(String(stored.updated_at))));
    const stored = { created_at: timestamptz(latest - microsBefore), deleted_at: null, tombstone_version: 0, ...row, updated_at: timestamptz(latest - microsBefore) };
    this.tables.get(table)!.set(this.keyOf(table, stored), stored);
  }

  /** A row a statement writes as the server, past every policy. */
  protected serverWrite(table: string, row: Row): void {
    const at = timestamptz(this.now());
    const stored = { created_at: at, deleted_at: null, tombstone_version: 0, ...row, updated_at: at };
    this.tables.get(table)!.set(this.keyOf(table, stored), stored);
  }

  private upsert(table: string, rows: Row[]): Reply {
    const uid = this.user;
    if (!uid) return { data: null, error: { message: "permission denied for table " + table, code: "42501" } };
    const stored = this.tables.get(table)!;
    const staged = new Map(stored);
    const now = this.now();
    const answer: Row[] = [];
    // PostgREST's bulk insert names the union of the rows' keys, and a row
    // that lacks one writes null into it (supabase-js's `defaultToNull`).
    const named = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    for (const incoming of rows) {
      const row: Row = { ...Object.fromEntries(named.map((column) => [column, null])), ...incoming };
      this.stamp(table, row, uid);
      const key = this.keyOf(table, row);
      const old = staged.get(key);
      let next: Row = { ...old, ...row };
      next = this.guard(table, next, old, uid, now, staged) ?? next;
      if (this.refused(table, row, next, old, uid)) {
        return { data: null, error: { message: `new row violates row-level security policy for table "${table}"`, code: "42501" } };
      }
      if (this.violates(table, next)) {
        return { data: null, error: { message: `new row for relation "${table}" violates check constraint`, code: "23514" } };
      }
      const version = Number(next.tombstone_version ?? 0);
      let kept = false;
      if (!old) {
        if (next.deleted_at != null && version === 0) next.tombstone_version = 1;
      } else if (version < Number(old.tombstone_version)) {
        next = { ...old };
        kept = true;
      } else if (old.deleted_at == null && next.deleted_at != null) {
        if (version !== Number(old.tombstone_version) && version !== Number(old.tombstone_version) + 1) {
          return { data: null, error: { message: "invalid tombstone generation", code: "23514" } };
        }
        next.tombstone_version = Number(old.tombstone_version) + 1;
      } else if (version !== Number(old.tombstone_version)) {
        return { data: null, error: { message: "invalid tombstone generation", code: "23514" } };
      }
      if (!kept) {
        next.updated_at = timestamptz(now);
        for (const column of this.timestamps) {
          if (typeof next[column] === "string") next[column] = timestamptz(micros(String(next[column])));
        }
      }
      staged.set(key, next);
      answer.push({ ...next });
    }
    this.tables.set(table, staged);
    return { data: answer, error: null };
  }

  private select(table: string, filter: Filter): Reply {
    const uid = this.user;
    if (!uid) return { data: null, error: { message: "permission denied for table " + table, code: "42501" } };
    const sorted = this.rows(table)
      .filter(
        (row) =>
          this.visible(table, row, uid) &&
          (filter.eq ?? []).every(([column, value]) => String(row[column]) === value) &&
          (filter.ids?.includes(String(row.id)) ?? true),
      )
      .map((row) => ({ row, us: micros(String(row.updated_at)) }))
      .filter(({ row, us }) =>
        filter.after
          ? us > filter.after.us || (us === filter.after.us && String(row.id) > filter.after.id)
          : us >= (filter.from ?? 0))
      .sort((a, b) => a.us - b.us || String(a.row.id).localeCompare(String(b.row.id)));
    return { data: sorted.slice(0, filter.limit).map(({ row }) => row), error: null };
  }

  private call(name: string, args: Record<string, unknown>): Reply {
    const uid = this.user;
    if (!uid) return { data: null, error: { message: "permission denied for function " + name, code: "42501" } };
    const own = this.rpc(name, args, uid);
    if (own) return own;
    for (const [bucket, rules] of Object.entries(this.buckets)) {
      const objects = [...this.stores.get(bucket)!].filter(([, object]) => object.owner === uid);
      if (name === rules.own) return { data: objects.map(([path]) => path), error: null };
      if (name === rules.unnamed) {
        const month = Date.now() - 30 * 86_400_000;
        const named = (id: string | undefined) => id != null && rules.tables.some((table) => this.rows(table).some((row) => row[rules.column] === id && row.deleted_at == null));
        return { data: objects.filter(([path, object]) => object.at < month && !named(rules.pattern.exec(path)?.[1])).map(([path]) => path), error: null };
      }
    }
    if (name !== "sync_cursors") return { data: null, error: { message: "no such function", code: "PGRST202" } };
    return {
      data: [
        ...[...this.tables.keys()].map((table) => {
          const head = (this.select(table, { limit: Number.MAX_SAFE_INTEGER }).data as Row[]).at(-1);
          return { table_name: table, max_updated_at: head?.updated_at ?? null, max_id: head?.id ?? null };
        }),
        ...this.cursorRows(uid),
      ],
      error: null,
    };
  }

  /** `can_see_*`: a row the caller may read names the file. */
  private canSee(rules: Bucket, id: string, uid: string): boolean {
    return rules.tables.some((table) =>
      this.rows(table).some((row) => row[rules.column] === id && this.visible(table, row, uid) && (!rules.seeLive || row.deleted_at == null)));
  }

  /** `can_place_*`: where the uploader may write every place a row naming the file is. */
  private canPlace(rules: Bucket, id: string, uid: string): boolean {
    return rules.tables.every((table) => this.rows(table).every((row) => row[rules.column] !== id || this.writable(table, row, uid, row)));
  }

  /** Keep the next `request` (`"upsert settings"`) unanswered until the returned release, so a test can act while it is in flight. */
  hold(request: string): () => void {
    let release!: () => void;
    this.holds.set(request, new Promise((resolve) => (release = resolve)));
    return release;
  }

  protected async answer<T>(request: string, signal: AbortSignal | undefined, reply: () => T): Promise<T> {
    if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    this.requests.push(request);
    const aimed = [...this.failOn.keys()].find((prefix) => request.startsWith(prefix));
    const failure = aimed ? this.failOn.get(aimed) : this.failures.shift();
    if (aimed) this.failOn.delete(aimed);
    const held = this.holds.get(request);
    this.holds.delete(request);
    // Once sent, a request is the server's: an abort meanwhile does not undo it.
    if (held) await held;
    if (failure) return { data: null, error: failure } as T;
    return reply();
  }

  /** The slice of a `SupabaseClient` the engine touches. */
  client() {
    const cloud = this;
    const from = (table: string) => {
      let upserting: Row[] | null = null;
      let conflict: string | undefined;
      const filter: Filter = { limit: 1000 };
      const builder = {
        upsert(rows: Row[], options: { onConflict?: string }) {
          upserting = rows;
          conflict = options.onConflict;
          return builder;
        },
        select: () => builder,
        order: () => builder,
        eq(column: string, value: unknown) {
          // A row by its key, to learn its generation; or a container's rows, for a member who has just joined.
          if (!cloud.keyColumns(table).includes(column) && column !== "id" && column !== cloud.container) throw new Error(`unexpected filter on ${column}`);
          filter.eq = [...(filter.eq ?? []), [column, String(value)]];
          return builder;
        },
        in(column: string, values: unknown[]) {
          if (column !== "id") throw new Error(`unexpected filter on ${column}`);
          filter.ids = values.map(String);
          return builder;
        },
        limit(count: number) {
          filter.limit = count;
          return builder;
        },
        gte(_column: string, value: string) {
          filter.from = micros(value);
          return builder;
        },
        or(expression: string) {
          const match = /^updated_at\.gt\.(.+),and\(updated_at\.eq\.(.+),id\.gt\.(.+)\)$/.exec(expression);
          if (!match || match[1] !== match[2]) throw new Error(`unexpected filter ${expression}`);
          filter.after = { us: micros(match[1]!), id: match[3]! };
          return builder;
        },
        abortSignal(signal: AbortSignal) {
          return cloud.answer(`${upserting ? "upsert" : "select"} ${table}`, signal, () => {
            const expected = cloud.keyColumns(table).join(",");
            if (upserting && conflict !== expected) throw new Error(`upsert ${table} on ${conflict}, not ${expected}`);
            const reply = upserting ? cloud.upsert(table, upserting) : cloud.select(table, filter);
            const garble = cloud.garble;
            cloud.garble = null;
            return garble && reply.data ? { ...reply, data: garble(reply.data as Row[]) } : reply;
          });
        },
      };
      return builder;
    };
    return {
      from,
      rpc(name: string, args?: Record<string, unknown>) {
        // Lazy, as PostgREST's builder is: nothing is asked until it is awaited.
        const call = (signal?: AbortSignal) => cloud.answer(`rpc ${name}`, signal, () => cloud.call(name, args ?? {}));
        return { abortSignal: call, then: (resolve: (reply: Reply) => unknown, reject: (error: unknown) => unknown) => call().then(resolve, reject) };
      },
      auth: {
        getSession: async () =>
          cloud.sessionFailure
            ? { data: { session: null }, error: Object.assign(new Error(cloud.sessionFailure.message), { name: "AuthRetryableFetchError" }) }
            : { data: { session: cloud.user ? { user: { id: cloud.user } } : null }, error: null },
        refreshSession: async () => {
          const failure = cloud.refreshFailures.shift();
          if (failure) return { data: { session: null }, error: Object.assign(new Error(failure.message), { name: failure.code ?? "AuthApiError" }) };
          return { data: { session: cloud.user ? { user: { id: cloud.user } } : null }, error: null };
        },
      },
      storage: {
        from: (bucket: string) => {
          const rules = cloud.buckets[bucket];
          const objects = cloud.stores.get(bucket);
          if (!rules || !objects) throw new Error(`unexpected bucket ${bucket}`);
          return {
            upload: (path: string, body: Uint8Array, options: { contentType?: string; upsert?: boolean }) =>
              cloud.answer(`upload ${path}`, undefined, () => {
                const uid = cloud.user;
                const existing = objects.get(path);
                const id = rules.pattern.exec(path)?.[1];
                const refused = { data: null, error: { message: "new row violates row-level security policy", status: 403 } };
                if (!uid || !id || !rules.types.includes(options.contentType ?? "")) return refused;
                if (existing && (!options.upsert || existing.owner !== uid)) return { data: null, error: { message: "The resource already exists", status: 409 } };
                if (!existing && !cloud.canPlace(rules, id, uid)) return refused;
                objects.set(path, { owner: uid, bytes: new Uint8Array(body), at: Date.now() });
                return { data: { path }, error: null };
              }),
            download: (path: string) =>
              cloud.answer(`download ${path}`, undefined, () => {
                if (cloud.downloadFailure) return { data: null, error: cloud.downloadFailure };
                const uid = cloud.user;
                const object = objects.get(path);
                const id = rules.pattern.exec(path)?.[1];
                if (!uid || !object || !id || (object.owner !== uid && !cloud.canSee(rules, id, uid))) {
                  return { data: null, error: { message: "Object not found", status: 404 } };
                }
                // A bucket that takes one type serves it; one that takes several leaves the file untyped.
                return { data: new Blob([object.bytes as BlobPart], rules.types.length === 1 ? { type: rules.types[0] } : {}), error: null };
              }),
            remove: (paths: string[]) =>
              cloud.answer(`remove ${paths.length}`, undefined, () => {
                for (const path of paths) if (objects.get(path)?.owner === cloud.user) objects.delete(path);
                return { data: [], error: null };
              }),
          };
        },
      },
    };
  }
}
