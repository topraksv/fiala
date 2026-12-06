/** Resetting the data: parts chosen, their count shown, confirmed twice — once to what goes,
 *  once with the password — since it leaves every device and cannot be undone. */

import { useEffect, useState } from "react";
import { View } from "react-native";
import Eraser from "lucide-react-native/icons/eraser";

import { useSession } from "../kit/auth/session";
import { countDataReset, resetData } from "../kit/data/reset";
import { HELD_HINT, heldScopes, RESET_SCOPES, type ResetScope } from "../parts/reset-parts";
import { tr } from "../i18n/tr";
import { Body, Button, Card, Divider, Screen, ToggleRow } from "../ui/components";
import { appConfirm, appError, appPrompt } from "../kit/ui/dialog";
import { spacing } from "../ui/theme";
import { showNotice } from "../kit/ui/undo";

export default function DataResetScreen() {
  const verifyPassword = useSession((s) => s.verifyPassword);
  const me = useSession((s) => s.userId) ?? "";
  const [chosen, setChosen] = useState<readonly ResetScope[]>([]);
  const [counted, setCounted] = useState<{ of: readonly ResetScope[]; count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // A part another holds (a household's, say) is left alone; its toggle says so rather than counting nothing.
  const [held, setHeld] = useState<readonly ResetScope[] | null>(null);
  useEffect(() => void heldScopes(me).then(setHeld, () => setHeld([])), [me]);

  useEffect(() => {
    let current = true;
    countDataReset(chosen, me).then(
      (count) => current && setCounted({ of: chosen, count }),
      () => current && void appError(tr.errors.readFailedTitle),
    );
    return () => {
      current = false;
    };
  }, [chosen, me]);
  // A count of an earlier choice is no count: the button waits for this one's.
  const count = counted?.of === chosen ? counted.count : null;

  const choose = (scope: ResetScope, on: boolean) => setChosen((was) => RESET_SCOPES.filter((each) => (each === scope ? on : was.includes(each))));

  const confirmReset = async (count: number) => {
    if (!(await appConfirm(tr.dataReset.confirmTitle, tr.dataReset.confirmBody(count), tr.dataReset.confirm))) return;
    const password = await appPrompt(tr.account.confirmPasswordTitle, tr.dataReset.passwordBody, { confirmLabel: tr.common.done, kind: "password" });
    if (password == null) return;
    const refused = await verifyPassword(password);
    if (refused) return appError(refused);
    showNotice(tr.dataReset.done(await resetData(chosen, me)));
    setChosen([]);
  };
  // `.catch`, not `try`: the React Compiler lowers no `finally`, and leaves the whole screen unmemoised.
  const reset = async () => {
    if (!count) return;
    setBusy(true);
    await confirmReset(count).catch(() => appError(tr.errors.saveFailed));
    setBusy(false);
  };

  return (
    <Screen title={tr.dataReset.title} back="/account-security">
      <View style={{ gap: spacing.md }}>
        <Body muted>{tr.dataReset.intro}</Body>
        <Card rows>
          {RESET_SCOPES.map((scope, at) => (
            <View key={scope}>
              {at > 0 ? <Divider /> : null}
              <ToggleRow
                value={chosen.includes(scope)}
                onValueChange={(on) => choose(scope, on)}
                title={tr.dataReset.scope[scope]}
                subtitle={(held?.includes(scope) && HELD_HINT[scope]) || tr.dataReset.scopeHint[scope]}
                // Until it is known, a part that may be another's waits.
                disabled={scope in HELD_HINT && (held === null || held.includes(scope))}
              />
            </View>
          ))}
        </Card>
        <View accessibilityLiveRegion="polite">{count == null ? null : <Body>{tr.dataReset.count(count)}</Body>}</View>
        <View style={{ alignItems: "flex-start" }}>
          <Button label={tr.dataReset.action} icon={Eraser} disabled={busy || !count} onPress={() => void reset()} />
        </View>
      </View>
    </Screen>
  );
}
