/** What the server refused: each row says what, why and since when; one button resends
 *  all, and any row can be dismissed, which never touches the record. */

import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import CloudCheck from "lucide-react-native/icons/cloud-check";
import ListX from "lucide-react-native/icons/list-x";
import RefreshCw from "lucide-react-native/icons/refresh-cw";

import { useSession } from "../kit/auth/session";
import { tr } from "../i18n/tr";
import { dismissDeadLetter, readDeadLetters, retryDeadLetter, type DeadLetter } from "../kit/sync/dead-letters";
import { syncNow } from "../sync/engine";
import { useSyncStatus } from "../kit/sync/status";
import { Body, Button, Card, EmptyState, Screen } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { HoldButton } from "../kit/ui/hold-button";
import { spacing, type, weight } from "../ui/theme";
import { showNotice } from "../kit/ui/undo";

export default function SyncIssuesScreen() {
  const userId = useSession((s) => s.userId);
  // A sync that ends may have set a row aside, or let one go.
  const lastSyncAt = useSyncStatus((s) => s.lastSyncAt);
  const [letters, setLetters] = useState<DeadLetter[] | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => readDeadLetters().then(setLetters), []);
  useEffect(() => void reload().catch(() => appError(tr.errors.readFailedTitle)), [reload, lastSyncAt]);

  const act = (work: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await work();
      await reload();
      // Settings says "some records wait" until a sync has counted them again.
      if (userId) void syncNow(userId);
    } catch {
      void appError(tr.errors.saveFailed);
    }
    setBusy(false);
  };

  const retryAll = act(async () => {
    const gone = new Set<number>();
    for (const letter of letters ?? []) {
      // A table this version does not sync is as gone as a row the device lost.
      if (["missing", "unsupported"].includes(await retryDeadLetter(letter.id))) gone.add(letter.id);
    }
    setMissing(gone);
    const sent = (letters?.length ?? 0) - gone.size;
    if (sent > 0) showNotice(tr.sync.retried(sent));
  });

  const dismiss = (id: number) => act(async () => void (await dismissDeadLetter(id)))();

  if (letters == null) return <Screen title={tr.sync.issues} back="/settings" />;
  if (letters.length === 0) {
    return (
      <Screen title={tr.sync.issues} back="/settings">
        <EmptyState icon={CloudCheck} title={tr.sync.empty} hint={tr.sync.emptyHint} />
      </Screen>
    );
  }
  return (
    <Screen title={tr.sync.issues} back="/settings">
      <View style={{ gap: spacing.md }}>
        <Body muted>{tr.sync.issuesIntro}</Body>
        <View style={{ alignItems: "flex-start" }}>
          <Button label={tr.common.retry} icon={RefreshCw} disabled={busy} onPress={() => void retryAll()} />
        </View>
        {letters.map((letter) => {
          const title = tr.common.joined(tr.sync.tables[letter.tableName] ?? tr.sync.record, letter.subject ?? undefined);
          const reason = tr.common.joined(tr.sync.reasons[letter.reason], tr.sync.setAside(letter.quarantinedAt));
          return (
            <Card key={letter.id}>
              <View style={{ gap: spacing.xs, marginBottom: spacing.md }}>
                <Body style={{ fontWeight: weight.medium }}>{title}</Body>
                <Body muted style={type.small}>{missing.has(letter.id) ? tr.sync.missing : reason}</Body>
                <Body muted style={type.small}>{tr.sync.dismissBody}</Body>
              </View>
              <HoldButton
                icon={ListX}
                label={tr.sync.dismiss}
                name={tr.common.joined(tr.sync.dismiss, title)}
                hint={tr.sync.dismissHint}
                asks={{ body: tr.sync.dismissBody, confirmLabel: tr.sync.dismiss }}
                disabled={busy}
                onDone={() => void dismiss(letter.id)}
              />
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}
