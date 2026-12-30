/**
 * Which household Dolabım shows beside the person's own boxes, and a new one
 * opened (`docs/TASKS.md` F2.4). Reached from the card under Dolabım's title;
 * each household's people and invitations are a press away (F2.3), and a
 * link someone sent is joined from here (F2.2).
 */

import { View } from "react-native";
import { useRouter } from "expo-router";
import HousePlus from "lucide-react-native/icons/house-plus";
import LogIn from "lucide-react-native/icons/log-in";
import Users from "lucide-react-native/icons/users";

import { openHousehold } from "../data/cabinet";
import { useHouseholds } from "../data/hooks";
import { chooseHousehold } from "../data/settings";
import { tr } from "../i18n/tr";
import { Button, Card, IconButton, Intro, ListRow, Screen } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { MorphPrompt } from "../kit/ui/morph";
import { PersonMark } from "../ui/named-choices";
import { controlSize, spacing } from "../ui/theme";

export default function HouseholdsScreen() {
  const router = useRouter();
  const { me, households, open } = useHouseholds();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/cabinet"));

  const choose = async (id: string) => {
    try {
      await chooseHousehold(id);
      back();
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };

  const add = async (typed: string) => {
    const name = typed.trim();
    if (!name || !me) return;
    try {
      await choose(await openHousehold(me, name));
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };

  return (
    <Screen back="/cabinet" title={households.status === "ready" && households.data.length === 0 ? tr.households.row : tr.households.title}>
      <Intro>{tr.households.hint}</Intro>
      {households.data.length > 0 ? (
        <Card rows>
          {households.data.map((household) => (
            <View key={household.id}>
              <ListRow
                leading={<PersonMark person={{ ...household, color: null }} />}
                title={household.name}
                subtitle={tr.households.people(household.members)}
                selected={household.id === open?.id}
                onPress={() => void choose(household.id)}
                value={<View style={{ width: controlSize.minimumTarget }} />}
              />
              {/* Laid over the room the row keeps before its tick, not beside the row: beside it the chosen one's tint would end there. */}
              <View style={{ position: "absolute", top: 0, bottom: 0, right: controlSize.check + spacing.md, justifyContent: "center" }}>
                <IconButton icon={Users} label={tr.sharing.open(household.name)} onPress={() => router.push({ pathname: "/household/[id]", params: { id: household.id } })} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      <Card>
        <View style={{ gap: spacing.sm }}>
          <MorphPrompt
            labelled
            icon={HousePlus}
            label={tr.households.open}
            title={tr.households.open}
            message={tr.households.openBody}
            examples={tr.households.examples}
            confirmLabel={tr.households.openConfirm}
            maxLength={80}
            onAnswer={(typed) => void add(typed)}
          />
          <Button label={tr.sharing.join} icon={LogIn} variant="ghost" onPress={() => router.push("/invite")} />
        </View>
      </Card>
    </Screen>
  );
}
