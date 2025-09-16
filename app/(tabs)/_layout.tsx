import { Tabs } from "expo-router";
export default function TabsLayout() {
  return (
    <Tabs initialRouteName="index" screenOptions={{ headerShown: true }}>
      <Tabs.Screen name="index" options={{ title: "All Returns" }} />
      <Tabs.Screen name="today" options={{ title: "Due Today" }} />
    </Tabs>
  );
}
