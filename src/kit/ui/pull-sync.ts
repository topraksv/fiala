import { syncNow } from "../../sync/engine";
import { useSession } from "../auth/session";

/** What pulling a page of synced rows down does: one sync for whoever is signed in. Signed out, a page has nothing to pull for. */
export function usePullSync(): (() => Promise<void>) | undefined {
  const userId = useSession((s) => s.userId);
  return userId ? async () => void (await syncNow(userId)) : undefined;
}
