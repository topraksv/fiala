import { Tabs } from "expo-router/js-tabs";
import Settings from "lucide-react-native/icons/settings";

import { tr } from "../../i18n/tr";
import { selectionTapIfChanged } from "../../kit/ui/haptics";
import { TABS } from "../../parts/screen-parts";
import { TabBar } from "../../kit/ui/tab-bar";
import { useTheme } from "../../ui/theme";

const ALL_TABS = [...TABS, { name: "settings", title: tr.tabs.settings, Icon: Settings }];

export default function TabsLayout() {
  const { palette } = useTheme();
  return (
    <Tabs
      // The bar floats over the scene and draws itself; `Screen` reads the same
      // TAB_BAR tokens to clear it.
      tabBar={(props) => <TabBar {...props} />}
      screenListeners={({ navigation, route }) => ({
        tabPress: () => {
          const state = navigation.getState();
          selectionTapIfChanged(state.routes[state.index]?.key, route.key);
        },
      })}
      // No `animation`: a page does not move on a visit (`docs/UI.md` section 7).
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: palette.background },
      }}
    >
      {ALL_TABS.map(({ name, title, Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarAccessibilityLabel: title,
            tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
          }}
        />
      ))}
    </Tabs>
  );
}
