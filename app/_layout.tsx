// app/_layout.tsx
import * as LocalAuthentication from "expo-local-authentication";
import * as Notifications from "expo-notifications";
import { Stack } from "expo-router";
import React, { useEffect, useState } from "react";
import { AppState, Modal, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const ENABLE_APP_LOCK = true; // set false if you want to disable

export default function Root() {
  const [locked, setLocked] = useState(ENABLE_APP_LOCK);

  async function promptAuth() {
    if (!ENABLE_APP_LOCK) return setLocked(false);
    const has = await LocalAuthentication.hasHardwareAsync();
    const enr = await LocalAuthentication.isEnrolledAsync();
    if (!has || !enr) return setLocked(false);
    const res = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Return Radar" });
    setLocked(!res.success);
  }

  useEffect(() => {
    promptAuth();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") {
        setLocked(true);
        promptAuth();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }} />
      <Modal transparent visible={locked} animationType="fade" onRequestClose={() => {}}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" }}>
          <View style={{ backgroundColor: "#fff", padding: 20, borderRadius: 14, width: "80%" }}>
            <Text style={{ fontSize: 18, fontWeight: "700", marginBottom: 8 }}>Return Radar is Locked</Text>
            <Text style={{ color: "#475569", marginBottom: 16 }}>Authenticate to continue.</Text>
            <Pressable onPress={promptAuth} style={{ backgroundColor: "#22c55e", paddingVertical: 12, borderRadius: 10, alignItems: "center" }}>
              <Text style={{ color: "#fff", fontWeight: "700" }}>Unlock</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </GestureHandlerRootView>
  );
}
