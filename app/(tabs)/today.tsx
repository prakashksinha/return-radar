import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useMemo, useState } from "react";
import { FlatList, SafeAreaView, StatusBar, Text, View } from "react-native";

type ReturnItem = { id: string; store: string; amountCents: number; deadlineISO: string; returned?: boolean; createdAt: string; };
const STORAGE_KEY = "return-radar:v1";
const fmtMoney = (cents: number) => (cents / 100).toLocaleString(undefined, { style: "currency", currency: "USD" });

export default function DueToday() {
  const [items, setItems] = useState<ReturnItem[]>([]);
  useEffect(() => {
    const load = async () => setItems(JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || "[]"));
    const id = setInterval(load, 800); load(); return () => clearInterval(id);
  }, []);

  const list = useMemo(() => {
    const now = new Date(); const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const startToday = new Date(now); startToday.setHours(0,0,0,0);
    return items
      .filter(it => {
        if (it.returned) return false;
        const di = new Date(it.deadlineISO);
        const isToday = di.getFullYear() === y && di.getMonth() === m && di.getDate() === d;
        const overdue = +di < +startToday;
        return isToday || overdue;
      })
      .sort((a,b) => +new Date(a.deadlineISO) - +new Date(b.deadlineISO));
  }, [items]);

  const renderItem = ({ item }: { item: ReturnItem }) => {
    const d = new Date(item.deadlineISO);
    const overdue = +d < +new Date(new Date().setHours(0,0,0,0));
    return (
      <View style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:14, padding:12, marginVertical:6, backgroundColor:"#fff" }}>
        <Text style={{ fontSize:16, fontWeight:"700", color: overdue ? "#dc2626" : "#d97706" }}>
          {overdue ? "Overdue" : "Due today"} — {item.store}
        </Text>
        <Text style={{ color:"#475569" }}>{fmtMoney(item.amountCents)} • {d.toLocaleDateString()}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex:1, backgroundColor:"#f8fafc" }}>
      <StatusBar barStyle="dark-content" />
      <FlatList
        data={list}
        keyExtractor={it => it.id}
        renderItem={renderItem}
        ListHeaderComponent={<View style={{ padding:16 }}>
          <Text style={{ fontSize:22, fontWeight:"800", color:"#1f2937" }}>Due Today</Text>
          <Text style={{ color:"#475569" }}>{list.length} item(s)</Text>
        </View>}
        contentContainerStyle={{ paddingHorizontal:16, paddingBottom:40 }}
      />
    </SafeAreaView>
  );
}
