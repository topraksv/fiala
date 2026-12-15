/**
 * The server half of sync, as the engine meets it through supabase-js: the
 * PostgREST calls it makes, the cursor and photo RPCs, Storage's photos and
 * the session. It keeps what
 * `supabase/migrations/` decides — the server's clock in microseconds, one
 * `now()` per statement, the delete generation, a setting keyed and scoped by
 * its person and a medicine row by its cabinet, a cabinet read by its owner
 * and members and written by its owner and editors, a membership only the
 * server makes, invitations and offers (migration 6), and a statement that
 * fails whole — so the engine is tested against the rules it will meet, and
 * `supabase/tests/sync_rls.sql`, `sharing_rls.sql` and `cabinet_invites.sql`
 * prove the real server keeps the same ones.
 */

import { createHash } from "node:crypto";
import { CloudCore, PHOTOS, timestamptz, type Failure, type Reply, type Row } from "./cloud-core";

const TABLES = ["settings", "cabinets", "people", "locations", "products", "packages", "package_moves", "package_changes", "tags", "product_tags", "documents", "document_links", "dose_plans", "dose_logs", "cabinet_members"];
/** Keyed by their id alone (migration 4). */
const ID_KEYED = new Set(["cabinets", "cabinet_members"]);
/** The column a table's rows are keyed by besides their id; none for a cabinet or a membership. */
const scopeOf = (table: string) => (ID_KEYED.has(table) ? null : table === "settings" ? "user_id" : "cabinet_id");
const PHOTO_TABLES = ["people", "products", "packages"];
const DOCUMENT_OBJECT = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/file\.(pdf|jpg)$/;
/** The server takes a setting's JSON of 10,000 characters at most. */
const VALUE_MAX = 10_000;

/** Migration 6's argument names, by function. */
const SHARING_ARGS: Record<string, string[]> = {
  create_cabinet_invite: ["cabinet", "invite_role", "owner_name"],
  cancel_cabinet_invites: ["cabinet"],
  peek_cabinet_invite: ["token"],
  accept_cabinet_invite: ["token", "member_name"],
  offer_cabinet: ["cabinet", "person", "role", "owner_name"],
  cabinet_offers: [],
  answer_cabinet_offer: ["cabinet", "accept", "member_name"],
};

const WRITER_STAMPED = new Set(["package_moves", "package_changes", "documents", "dose_plans"]);

export class FakeCloud extends CloudCore {
  /** Links by their token, offers by `cabinet|person`; no client reads either table. */
  private readonly invites = new Map<string, { cabinet: string; role: string; by: string }>();
  private readonly offers = new Map<string, { cabinet: string; role: string; by: string; to: string }>();

  constructor() {
    super({
      tables: TABLES,
      container: "cabinet_id",
      buckets: {
        photos: { ...PHOTOS, tables: PHOTO_TABLES },
        documents: { pattern: DOCUMENT_OBJECT, types: ["application/pdf", "image/jpeg"], tables: ["documents"], column: "file_id", own: "own_document_objects", unnamed: "unnamed_documents", seeLive: true },
      },
    });
  }

  /** The `documents` bucket's objects. */
  get documentObjects() {
    return this.stores.get("documents")!;
  }

  /**
   * Written again rather than imported from `src/kit/sync/rows.ts`, so a key the
   * client gets wrong is one this server does not have.
   */
  protected override keyColumns(table: string): string[] {
    const scope = scopeOf(table);
    return scope ? [scope, "id"] : ["id"];
  }

  /** `private.is_cabinet_owner`; the personal cabinet is its account's whether or not its row is here. */
  private isOwner(cabinet: unknown, uid: string): boolean {
    return cabinet === uid || this.tables.get("cabinets")!.get(String(cabinet))?.owner_id === uid;
  }

  private membership(cabinet: unknown, uid: string): Row | undefined {
    return this.rows("cabinet_members").find((row) => row.cabinet_id === cabinet && row.user_id === uid && row.deleted_at == null);
  }

  /** `private.in_cabinet`, which still sees a deleted household (migration 18). */
  private inCabinet(cabinet: unknown, uid: string): boolean {
    return this.isOwner(cabinet, uid) || this.membership(cabinet, uid) != null;
  }

  private live(cabinet: unknown): boolean {
    return this.tables.get("cabinets")!.get(String(cabinet))?.deleted_at == null;
  }

  /** `private.can_read_cabinet` and `private.can_write_cabinet`: a deleted household's rows neither read nor written. */
  private canRead(cabinet: unknown, uid: string): boolean {
    return this.live(cabinet) && this.inCabinet(cabinet, uid);
  }

  private canWrite(cabinet: unknown, uid: string): boolean {
    return this.live(cabinet) && (this.isOwner(cabinet, uid) || this.membership(cabinet, uid)?.role === "editor");
  }

  protected override visible(table: string, row: Row, uid: string): boolean {
    if (table === "settings") return row.user_id === uid;
    if (table === "cabinets") return this.inCabinet(row.id, uid);
    if (table === "cabinet_members") return row.user_id === uid || this.inCabinet(row.cabinet_id, uid);
    return this.canRead(row.cabinet_id, uid);
  }

  /** The policies; an account's id is never a household's (`private.is_account`): here, any id a member row names. */
  protected override writable(table: string, row: Row, uid: string, old: Row | undefined): boolean {
    if (table === "settings") return row.user_id === uid;
    if (table === "cabinets") return old ? old.owner_id === uid : row.owner_id === uid && !this.rows("cabinet_members").some((member) => member.user_id === row.id) && row.id !== uid;
    if (table === "cabinet_members") return old != null && (old.user_id === uid || this.isOwner(old.cabinet_id, uid));
    return this.canWrite(row.cabinet_id, uid);
  }

  /** The triggers `keep_cabinet_owner` and `guard_cabinet_member`: what a write may not change; and the writers `stamp_writer` and `stamp_answerer` record. */
  protected override guard(table: string, next: Row, old: Row | undefined, uid: string): void {
    // `stamp_writer` (migrations 11, 14, 15): the inserter, kept on every update.
    if (WRITER_STAMPED.has(table)) next.created_by = old ? old.created_by : uid;
    // `stamp_answerer` (migration 15): whoever answered last.
    if (table === "dose_logs") next.answered_by = uid;
    if (!old) return;
    const keepDelete = () => Object.assign(next, { deleted_at: old.deleted_at, tombstone_version: old.tombstone_version });
    if (table === "cabinets") {
      next.owner_id = old.owner_id;
      if (old.id === old.owner_id) keepDelete();
    }
    if (table !== "cabinet_members") return;
    Object.assign(next, { cabinet_id: old.cabinet_id, user_id: old.user_id });
    if (old.role === "owner") {
      next.role = "owner";
      keepDelete();
    } else if (!this.isOwner(old.cabinet_id, uid)) next.role = old.role;
    if (old.deleted_at != null) keepDelete();
    if (old.user_id !== uid) Object.assign(next, { name: old.name, seen_at: old.seen_at });
  }

  protected override refused(table: string, row: Row, _next: Row, old: Row | undefined, uid: string): boolean {
    return !this.writable(table, row, uid, old) || (old != null && !this.visible(table, old, uid));
  }

  protected override violates(_table: string, next: Row): boolean {
    return typeof next.value === "string" && next.value.length > VALUE_MAX;
  }

  /** A row only the server writes — a household, a membership — as postgres would, past every policy. */
  insertAsServer(table: string, row: Row): void {
    this.serverWrite(table, row);
  }

  /** `delete_own_account`: hard deletes by cascade, which no pull sees. */
  deleteAccount(uid: string): void {
    const owned = new Set([uid, ...this.rows("cabinets").filter((row) => row.owner_id === uid).map((row) => String(row.id))]);
    for (const [token, invite] of this.invites) if (invite.by === uid || owned.has(invite.cabinet)) this.invites.delete(token);
    for (const [key, offer] of this.offers) if (offer.by === uid || offer.to === uid || owned.has(offer.cabinet)) this.offers.delete(key);
    for (const [table, stored] of this.tables) {
      for (const [key, row] of stored) {
        const cabinet = table === "cabinets" ? row.id : row.cabinet_id;
        if (row.user_id === uid || owned.has(String(cabinet))) stored.delete(key);
      }
    }
  }

  private isLive(cabinet: string): boolean {
    const row = this.tables.get("cabinets")!.get(cabinet);
    return row != null && row.deleted_at == null;
  }

  /** `private.open_to_share`: a live household the caller owns, its owner among its members. */
  private openToShare(cabinet: string, uid: string, ownerName: unknown): Failure | null {
    // The server always holds the personal cabinet, whether or not this one has its row.
    if (cabinet === uid) return { message: "the personal cabinet is not shared", code: "FA001" };
    if (this.tables.get("cabinets")!.get(cabinet)?.owner_id !== uid || !this.isLive(cabinet)) return { message: "not the owner of this cabinet", code: "42501" };
    if (!this.rows("cabinet_members").some((row) => row.cabinet_id === cabinet && row.user_id === uid)) {
      this.insertAsServer("cabinet_members", { id: crypto.randomUUID(), cabinet_id: cabinet, user_id: uid, role: "owner", name: ownerName ?? "", seen_at: null });
    }
    return null;
  }

  /** `private.admit`: the person joins as `role`, a removed member comes back, and the offer to them goes. */
  private admit(cabinet: string, role: string, uid: string, name: unknown): void {
    this.offers.delete(`${cabinet}|${uid}`);
    if (this.isOwner(cabinet, uid)) return;
    const held = this.rows("cabinet_members").find((row) => row.cabinet_id === cabinet && row.user_id === uid);
    const at = timestamptz(this.now());
    const id = String(held?.id ?? crypto.randomUUID());
    this.tables.get("cabinet_members")!.set(id, { created_at: at, tombstone_version: 0, seen_at: null, ...held, id, cabinet_id: cabinet, user_id: uid, role, name: name ?? "", deleted_at: null, updated_at: at });
  }

  /** `private.my_offers()`: a hash of the offers to `uid` on live households, null when none waits. */
  private offersHash(uid: string): string | null {
    const mine = [...this.offers.values()].filter((offer) => offer.to === uid && this.isLive(offer.cabinet));
    if (mine.length === 0) return null;
    const shown = (offer: { cabinet: string; role: string }) => {
      const row = this.tables.get("cabinets")!.get(offer.cabinet)!;
      const owner = this.rows("cabinet_members").find((member) => member.cabinet_id === offer.cabinet && member.user_id === row.owner_id);
      return `${offer.cabinet}:${offer.role}:${String(row.name)}:${String(owner?.name ?? "")}`;
    };
    const hex = createHash("md5").update(mine.map(shown).sort().join(",")).digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  /** Migration 6's definers, as the client calls them through their invokers. */
  protected override rpc(name: string, args: Record<string, unknown>, uid: string): Reply | null {
    const ok = (data: unknown): Reply => ({ data, error: null });
    const refused = (error: Failure): Reply => ({ data: null, error });
    // PostgREST finds a function by its argument names; any other set is no function at all.
    const signature = SHARING_ARGS[name];
    if (!signature) return null;
    if (Object.keys(args).sort().join() !== [...signature].sort().join()) return refused({ message: `Could not find the function public.${name}`, code: "PGRST202" });
    const invalid = (message: string) => refused({ message, code: "22023" });
    const cabinet = String(args.cabinet);
    const roleOk = (role: unknown) => role === "editor" || role === "viewer";
    if (name === "create_cabinet_invite") {
      if (!roleOk(args.invite_role)) return invalid("invalid role");
      const closed = this.openToShare(cabinet, uid, args.owner_name);
      if (closed) return refused(closed);
      const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
      this.invites.set(token, { cabinet, role: String(args.invite_role), by: uid });
      return ok(token);
    }
    if (name === "cancel_cabinet_invites") {
      const mine = [...this.invites].filter(([, invite]) => invite.cabinet === cabinet && this.tables.get("cabinets")!.get(cabinet)?.owner_id === uid);
      for (const [token] of mine) this.invites.delete(token);
      return ok(mine.length);
    }
    if (name === "peek_cabinet_invite") {
      const invite = this.invites.get(String(args.token));
      const row = invite && this.isLive(invite.cabinet) ? this.tables.get("cabinets")!.get(invite.cabinet)! : null;
      const owner = row && this.rows("cabinet_members").find((member) => member.cabinet_id === row.id && member.user_id === row.owner_id);
      return ok(row ? [{ name: row.name, inviter: owner?.name ?? "", role: invite!.role }] : []);
    }
    if (name === "accept_cabinet_invite") {
      const invite = this.invites.get(String(args.token));
      // The refusal rolls the delete back, so a link refused stays where it was.
      if (!invite || !this.isLive(invite.cabinet)) return invalid("invite not found");
      this.invites.delete(String(args.token));
      this.admit(invite.cabinet, invite.role, uid, args.member_name);
      return ok(invite.cabinet);
    }
    if (name === "offer_cabinet") {
      const person = typeof args.person === "string" ? args.person : null;
      if (args.role == null) {
        if (person && this.tables.get("cabinets")!.get(cabinet)?.owner_id === uid) this.offers.delete(`${cabinet}|${person}`);
        return ok(null);
      }
      if (!roleOk(args.role)) return invalid("invalid role");
      const closed = this.openToShare(cabinet, uid, args.owner_name);
      if (closed) return refused(closed);
      if (!person || person === uid) return invalid("an offer is to someone else");
      if (this.membership(cabinet, person)) return refused({ message: "already in this cabinet", code: "FA002" });
      const shared = this.rows("cabinet_members").some(
        (theirs) => theirs.user_id === person && theirs.deleted_at == null && this.isLive(String(theirs.cabinet_id)) && this.membership(theirs.cabinet_id, uid),
      );
      if (!shared) return refused({ message: "shares no household with you", code: "FA003" });
      this.offers.set(`${cabinet}|${person}`, { cabinet, role: String(args.role), by: uid, to: person });
      return ok(null);
    }
    if (name === "cabinet_offers") {
      const offers = [...this.offers.values()].filter((offer) => (offer.to === uid || offer.by === uid) && this.isLive(offer.cabinet));
      return ok(offers.map((offer) => {
        const row = this.tables.get("cabinets")!.get(offer.cabinet)!;
        const owner = this.rows("cabinet_members").find((member) => member.cabinet_id === offer.cabinet && member.user_id === row.owner_id);
        return { cabinet_id: offer.cabinet, cabinet_name: row.name, role: offer.role, from_name: owner?.name ?? "", to_user: offer.to };
      }));
    }
    if (name === "answer_cabinet_offer") {
      if (typeof args.accept !== "boolean") return invalid("accept or decline");
      const offer = this.offers.get(`${cabinet}|${uid}`);
      if (!offer) return invalid("offer not found");
      this.offers.delete(`${cabinet}|${uid}`);
      if (!args.accept) return ok(null);
      if (!this.isLive(cabinet)) {
        // The refusal rolls the whole call back, the offer with it.
        this.offers.set(`${cabinet}|${uid}`, offer);
        return invalid("offer not found");
      }
      this.admit(cabinet, offer.role, uid, args.member_name);
      return ok(cabinet);
    }
    throw new Error(`sharing RPC ${name} has a signature and no answer`);
  }

  protected override cursorRows(uid: string): Row[] {
    return [{ table_name: "offers", max_updated_at: null, max_id: this.offersHash(uid) }];
  }
}
