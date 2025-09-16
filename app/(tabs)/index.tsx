// app/(tabs)/index.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as Calendar from "expo-calendar";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Notifications from "expo-notifications";
import { Link } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, FlatList,
  Image,
  KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView,
  Share, StatusBar, Text, TextInput, View
} from "react-native";
import { Swipeable } from "react-native-gesture-handler";

type ReturnItem = {
  id: string;
  store: string;
  amountCents: number;
  deadlineISO: string;
  photoUri?: string;
  returned?: boolean;
  scheduledIds?: string[];
  createdAt: string;
};

const STORAGE_KEY = "return-radar:v1";
const SUMMARY_ID_KEY = "return-radar:summary-id";

// tweak freely
const RETURN_WINDOWS: Record<string, number> = {
  target: 90, amazon: 30, walmart: 90, costco: 365, ikea: 365, bestbuy: 15,
};

export default function AllReturns() {
  const [items, setItems] = useState<ReturnItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // form
  const [store, setStore] = useState("");
  const [amount, setAmount] = useState("");
  const [deadline, setDeadline] = useState<Date>(() => {
    const d = new Date(); d.setDate(d.getDate() + 14); d.setHours(17, 0, 0, 0); return d;
  });
  const [showDate, setShowDate] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | undefined>(undefined);

  // load/save
  useEffect(() => {
    (async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const parsed: ReturnItem[] = raw ? JSON.parse(raw) : [];
      setItems(parsed);
      await Notifications.requestPermissionsAsync();
      await scheduleNext9amSummary(parsed); // ensure a summary exists on first load
    })();
  }, []);
  useEffect(() => { AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {}); }, [items]);

  // auto-deadline by store
  useEffect(() => {
    const key = store.trim().toLowerCase();
    const days = RETURN_WINDOWS[key];
    if (!days) return;
    const nd = new Date(); nd.setDate(nd.getDate() + days); nd.setHours(17,0,0,0);
    setDeadline(nd);
  }, [store]);

  // whenever items change, set up the next morning summary
  useEffect(() => { scheduleNext9amSummary(items).catch(() => {}); }, [items]);

  const dueTodayCount = useMemo(() => {
    const now = new Date(); const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    return items.filter(it => {
      const di = new Date(it.deadlineISO);
      return di.getFullYear() === y && di.getMonth() === m && di.getDate() === d && !it.returned;
    }).length;
  }, [items]);

  function dollarsToCents(s: string) {
    const n = parseFloat(s.replace(/[^0-9.]/g, "")); return isFinite(n) ? Math.round(n * 100) : 0;
  }
  const fmtMoney = (cents: number) => (cents / 100).toLocaleString(undefined, { style: "currency", currency: "USD" });

  async function pickPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Permission needed", "Allow Photos access to attach a receipt.");
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
    if (!res.canceled) setPhotoUri(res.assets[0].uri);
  }

  function countOverdue(list: ReturnItem[]) {
    const startToday = new Date(); startToday.setHours(0,0,0,0);
    return list.filter(it => !it.returned && +new Date(it.deadlineISO) < +startToday).length;
  }

  async function scheduleNext9amSummary(list: ReturnItem[]) {
    const prevId = await AsyncStorage.getItem(SUMMARY_ID_KEY);
    if (prevId) await Notifications.cancelScheduledNotificationAsync(prevId).catch(() => {});
    const now = new Date();
    const next = new Date(now);
    next.setHours(9, 0, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);

    const due = (() => {
      const y = next.getFullYear(), m = next.getMonth(), d = next.getDate();
      return list.filter(it => {
        const di = new Date(it.deadlineISO);
        return di.getFullYear() === y && di.getMonth() === m && di.getDate() === d && !it.returned;
      }).length;
    })();
    const overdue = countOverdue(list);

    const body =
      due === 0 && overdue === 0
        ? "Nothing due today 🎉"
        : `${due} due today${overdue ? `, ${overdue} overdue` : ""}.`;

    const id = await Notifications.scheduleNotificationAsync({
      content: { title: "Return Radar — Daily", body },
      trigger: next,
    });
    await AsyncStorage.setItem(SUMMARY_ID_KEY, id);
  }

  async function scheduleReminders(item: ReturnItem): Promise<string[]> {
    const ids: string[] = [];
    const due = new Date(item.deadlineISO);
    const mk = async (when: Date, body: string) => {
      if (when.getTime() > Date.now()) {
        const id = await Notifications.scheduleNotificationAsync({
          content: { title: "Return reminder", body, data: { id: item.id } },
          trigger: when,
        });
        ids.push(id);
      }
    };
    const d3 = new Date(due); d3.setDate(d3.getDate() - 3); d3.setHours(9, 0, 0, 0);
    const d1 = new Date(due); d1.setDate(d1.getDate() - 1); d1.setHours(9, 0, 0, 0);
    const last = new Date(due); last.setHours(17, 0, 0, 0);
    await mk(d3, `${item.store}: ${fmtMoney(item.amountCents)} due in 3 days`);
    await mk(d1, `${item.store}: due tomorrow`);
    await mk(last, `${item.store}: return by today`);
    return ids;
  }

  async function cancelScheduled(ids?: string[]) {
    if (!ids?.length) return;
    await Promise.all(ids.map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  }

  function startEdit(it: ReturnItem) {
    setEditingId(it.id);
    setStore(it.store);
    setAmount((it.amountCents / 100).toString());
    setDeadline(new Date(it.deadlineISO));
    setPhotoUri(it.photoUri);
    setModalOpen(true);
  }

  async function saveItem() {
    const cleanStore = store.trim();
    if (!cleanStore) return Alert.alert("Store required", "Please enter the store.");
    if (!deadline || isNaN(deadline.getTime())) return Alert.alert("Deadline required", "Pick a valid date.");

    if (editingId) {
      const idx = items.findIndex(x => x.id === editingId);
      if (idx < 0) return setModalOpen(false);
      const prev = items[idx];
      await cancelScheduled(prev.scheduledIds);
      const updated: ReturnItem = {
        ...prev,
        store: cleanStore,
        amountCents: dollarsToCents(amount),
        deadlineISO: deadline.toISOString(),
        photoUri,
      };
      updated.scheduledIds = await scheduleReminders(updated);
      const next = [...items]; next[idx] = updated;
      setItems(next);
    } else {
      const it: ReturnItem = {
        id: `r-${Date.now()}`,
        store: cleanStore,
        amountCents: dollarsToCents(amount),
        deadlineISO: deadline.toISOString(),
        photoUri,
        createdAt: new Date().toISOString(),
      };
      it.scheduledIds = await scheduleReminders(it);
      setItems(prev => [it, ...prev]);
    }

    // reset
    setStore(""); setAmount(""); setPhotoUri(undefined);
    const d = new Date(); d.setDate(d.getDate() + 14); d.setHours(17,0,0,0); setDeadline(d);
    setEditingId(null); setModalOpen(false);
  }

  async function markReturned(id: string) {
    setItems(prev => prev.map(it => it.id === id ? { ...it, returned: !it.returned } : it));
    const it = items.find(x => x.id === id);
    if (it && !it.returned) await cancelScheduled(it.scheduledIds);
  }

  async function removeItem(id: string) {
    const it = items.find(x => x.id === id);
    Alert.alert("Delete", "Remove this return?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive", onPress: async () => {
          if (it) await cancelScheduled(it.scheduledIds);
          setItems(prev => prev.filter(x => x.id !== id));
        }
      }
    ]);
  }

  async function snooze(id: string, hours = 4) {
    const it = items.find(x => x.id === id); if (!it) return;
    await Notifications.scheduleNotificationAsync({
      content: { title: "Return reminder (snoozed)", body: `${it.store} in ${hours}h` },
      trigger: { seconds: hours * 3600 },
    });
    Alert.alert("Snoozed", `You'll get a reminder in ${hours} hours.`);
  }

  async function ensureCalendar(): Promise<string | null> {
    const { granted } = await Calendar.requestCalendarPermissionsAsync();
    if (!granted) { Alert.alert("Permission needed", "Allow Calendar access to add events."); return null; }
    const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const first = cals.find(c => c.allowsModifications);
    return first?.id ?? null;
  }
  async function addToCalendar(id: string) {
    const it = items.find(x => x.id === id); if (!it) return;
    const calId = await ensureCalendar(); if (!calId) return;
    const start = new Date(it.deadlineISO); start.setHours(9,0,0,0);
    const end = new Date(start); end.setHours(start.getHours() + 1);
    await Calendar.createEventAsync(calId, {
      title: `Return: ${it.store} (${(it.amountCents/100).toFixed(2)})`,
      startDate: start,
      endDate: end,
      notes: "Added by Return Radar",
    });
    Alert.alert("Added to Calendar", "Event created.");
  }

  async function exportJson() {
    const uri = FileSystem.cacheDirectory + "return-radar-backup.json";
    await FileSystem.writeAsStringAsync(uri, JSON.stringify(items, null, 2));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
  }

  async function shareAll() {
    const lines = items
      .sort((a,b) => +new Date(a.deadlineISO) - +new Date(b.deadlineISO))
      .map(it => {
        const due = new Date(it.deadlineISO).toLocaleDateString();
        const status = it.returned ? "✅ returned" : "⏳ pending";
        return `${due} — ${it.store} — ${fmtMoney(it.amountCents)} — ${status}`;
      });
    await Share.share({ title: "Return Radar", message: `Return Radar\n\n${lines.join("\n")}` });
  }

  function daysLeft(iso: string) {
    const due = new Date(iso);
    const a = new Date(); a.setHours(0,0,0,0);
    const b = new Date(due); b.setHours(0,0,0,0);
    return Math.round((+b - +a)/86400000);
  }

  const Row = ({ item }: { item: ReturnItem }) => {
    const d = new Date(item.deadlineISO);
    const left = daysLeft(item.deadlineISO);
    const color =
      item.returned ? "#94a3b8" :
      left < 0 ? "#dc2626" :
      left === 0 ? "#d97706" :
      left <= 3 ? "#ca8a04" : "#065f46";

    const swipeRef = useRef<Swipeable>(null);
    const leftActions = () => (
      <Pressable
        onPress={() => { markReturned(item.id); swipeRef.current?.close(); }}
        style={{ flex: 1, backgroundColor: "#22c55e", justifyContent: "center", paddingLeft: 20, borderRadius: 14, marginVertical: 6 }}
      >
        <Text style={{ color: "#fff", fontWeight: "800" }}>{item.returned ? "Unmark" : "Mark Returned"}</Text>
      </Pressable>
    );
    const rightActions = () => (
      <View style={{ flexDirection: "row", marginVertical: 6 }}>
        <Pressable
          onPress={() => { snooze(item.id, 4); swipeRef.current?.close(); }}
          style={{ flex: 1, backgroundColor: "#f59e0b", justifyContent: "center", alignItems: "flex-end", paddingRight: 16, borderTopLeftRadius: 14, borderBottomLeftRadius: 14 }}
        >
          <Text style={{ color: "#1f2937", fontWeight: "800" }}>😴 Snooze 4h</Text>
        </Pressable>
        <Pressable
          onPress={() => { removeItem(item.id); swipeRef.current?.close(); }}
          style={{ width: 100, backgroundColor: "#ef4444", justifyContent: "center", alignItems: "center", borderTopRightRadius: 14, borderBottomRightRadius: 14 }}
        >
          <Text style={{ color: "#fff", fontWeight: "800" }}>Delete</Text>
        </Pressable>
      </View>
    );

    return (
      <Swipeable ref={swipeRef} renderLeftActions={leftActions} renderRightActions={rightActions} overshootLeft={false} overshootRight={false}>
        <Pressable
          onLongPress={() => startEdit(item)}
          style={{
            borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 12,
            marginVertical: 6, backgroundColor: "#fff", opacity: item.returned ? 0.6 : 1
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Pressable onPress={() => markReturned(item.id)} hitSlop={8} style={{ marginRight: 10 }}>
              <Text style={{ fontSize: 22 }}>{item.returned ? "✅" : "⬜️"}</Text>
            </Pressable>

            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color }}>{item.store}</Text>
              <Text style={{ color: "#475569" }}>
                {fmtMoney(item.amountCents)} • due {d.toLocaleDateString()} ({left < 0 ? `${-left}d overdue` : `${left}d left`})
              </Text>
            </View>

            <Pressable onPress={() => addToCalendar(item.id)} hitSlop={8} style={{ marginRight: 8 }}>
              <Text style={{ fontSize: 16 }}>📅</Text>
            </Pressable>
            <Pressable onPress={() => removeItem(item.id)} hitSlop={10}>
              <Text style={{ fontSize: 18 }}>🗑️</Text>
            </Pressable>
          </View>

          {item.photoUri ? (
            <Image source={{ uri: item.photoUri }} style={{ height: 140, borderRadius: 10, marginTop: 8 }} resizeMode="cover" />
          ) : null}
        </Pressable>
      </Swipeable>
    );
  };

  const ListHeader = (
    <Fragment>
      <View style={{
        padding: 16, borderRadius: 16, borderWidth: 1, borderColor: "#e5e7eb", backgroundColor: "#f0fdf4",
        flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10
      }}>
        <View>
          <Text style={{ fontSize: 22, fontWeight: "800", color: "#166534" }}>Return Radar</Text>
          <Text style={{ color: "#475569" }}>{dueTodayCount} due today</Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Pressable onPress={() => setModalOpen(true)} style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, backgroundColor: "#fde68a", borderWidth: 1, borderColor: "#e5e7eb" }}>
            <Text style={{ fontWeight: "700" }}>{editingId ? "Edit Return" : "Add Return"}</Text>
          </Pressable>
          <Pressable onPress={shareAll} style={{ marginTop: 8, paddingVertical: 8, paddingHorizontal: 12 }}>
            <Text>Share list</Text>
          </Pressable>
          <Pressable onPress={exportJson} style={{ marginTop: 4, paddingVertical: 6, paddingHorizontal: 10 }}>
            <Text>Export JSON</Text>
          </Pressable>
          <Link href="/(tabs)/today" style={{ marginTop: 4 }}><Text style={{ color: "#2563eb" }}>Go to “Due Today” →</Text></Link>
        </View>
      </View>
    </Fragment>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          data={items}
          keyExtractor={it => it.id}
          renderItem={({ item }) => <Row item={item} />}
          ListHeaderComponent={ListHeader}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        />
      </KeyboardAvoidingView>

      {/* ADD/EDIT MODAL */}
      <Modal transparent visible={modalOpen} animationType="slide" onRequestClose={() => { setModalOpen(false); setEditingId(null); }}>
        <View style={{ flex:1, backgroundColor: "rgba(0,0,0,0.25)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor:"#fff", padding:16, borderTopLeftRadius:16, borderTopRightRadius:16 }}>
            <Text style={{ fontSize: 18, fontWeight: "700", marginBottom: 10 }}>{editingId ? "Edit return" : "Add a return"}</Text>

            <TextInput placeholder="Store (e.g., Target)" value={store} onChangeText={setStore}
              style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:10, padding:12, marginBottom: 10 }} />
            <TextInput placeholder="Amount (e.g., 42.35)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad"
              style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:10, padding:12, marginBottom: 10 }} />

            <Pressable onPress={() => setShowDate(true)} style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:10, padding:12, marginBottom: 10 }}>
              <Text>Deadline: {deadline.toLocaleDateString()} {deadline.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text>
            </Pressable>
            {showDate && (
              <DateTimePicker
                value={deadline}
                mode="date"
                display={Platform.OS === "ios" ? "inline" : "default"}
                onChange={(_, d) => { if (d) { const nd = new Date(d); nd.setHours(17,0,0,0); setDeadline(nd); } setShowDate(false); }}
              />
            )}

            <Pressable onPress={pickPhoto} style={{ paddingVertical:10, paddingHorizontal:12, borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, backgroundColor:"#f1f5f9", marginBottom:10 }}>
              <Text>{photoUri ? "Change receipt photo" : "Add receipt photo"}</Text>
            </Pressable>
            {photoUri ? <Image source={{ uri: photoUri }} style={{ height:120, borderRadius: 10, marginBottom: 10 }} /> : null}

            <View style={{ flexDirection:"row", justifyContent:"flex-end" }}>
              <Pressable onPress={() => { setModalOpen(false); setEditingId(null); }} style={{ padding: 10, marginRight: 8 }}>
                <Text style={{ color:"#64748b" }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={saveItem} style={{ paddingVertical:10, paddingHorizontal:14, borderRadius:8, backgroundColor:"#86efac" }}>
                <Text style={{ fontWeight:"700" }}>{editingId ? "Update" : "Save"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
