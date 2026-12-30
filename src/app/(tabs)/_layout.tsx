import type { ReactNode } from "react";
import { Platform, View, type ViewStyle } from "react-native";
import { useIsFocused } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import Settings from "lucide-react-native/icons/settings";

import { tr } from "../../i18n/tr";
import { selectionTapIfChanged } from "../../kit/ui/haptics";
import { TABS } from "../../parts/screen-parts";
import { SceneTheme } from "../../kit/ui/scene-theme";
import { TabBar, tabBarIcon } from "../../kit/ui/tab-bar";

const ALL_TABS: typeof TABS = [...TABS, { name: "settings", title: tr.tabs.settings, Icon: Settings, moves: "turn", startsOver: true }];

/**
 * On the web, popping a blurred stack is a `history.go(-1)` that expo-router 58 waits 100 ms for; a slower popstate
 * (Firefox) is then taken as Back and the app returns to the tab just left. Phones pop.
 */
const POPS = Platform.OS !== "web";

/**
 * A clear scene lets a tab that is not in front show through on the web, where it is only moved behind. Hidden and
 * not taken out of the layout: it keeps its scroll and its measured widths, and a tab warmed ahead can lay itself out.
 */
function Scene({ children }: { children: ReactNode }) {
  const focused = useIsFocused();
  return (
    <SceneTheme focused={focused}>
      <View style={[{ flex: 1 }, Platform.OS === "web" && ({ visibility: focused ? "visible" : "hidden" } as ViewStyle)]}>{children}</View>
    </SceneTheme>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      // The bar floats over the scene and draws itself; `Screen` reads the same
      // TAB_BAR tokens to clear it.
      tabBar={(props) => <TabBar {...props} />}
      screenLayout={({ children }) => <Scene>{children}</Scene>}
      screenListeners={({ navigation, route }) => ({
        tabPress: () => {
          const state = navigation.getState();
          selectionTapIfChanged(state.routes[state.index]?.key, route.key);
        },
      })}
      // No `animation`: a page does not move on a visit (`docs/UI.md` section 21).
      screenOptions={{
        headerShown: false,
        // The ground at the root shows through every tab.
        sceneStyle: { backgroundColor: "transparent" },
      }}
    >
      {ALL_TABS.map(({ name, title, Icon, moves, startsOver }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarAccessibilityLabel: title,
            popToTopOnBlur: startsOver && POPS,
            tabBarIcon: tabBarIcon(({ color, size, strokeWidth }) => <Icon color={color} size={size} strokeWidth={strokeWidth} />, moves),
          }}
        />
      ))}
    </Tabs>
  );
}
