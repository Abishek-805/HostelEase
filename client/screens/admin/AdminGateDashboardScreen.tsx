import React, { useCallback, useMemo, useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View, Modal, Platform } from "react-native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";

import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingOverlay } from "@/components/LoadingOverlay";
import { BorderRadius, Colors, Shadows, Spacing } from "@/constants/theme";
import { gateApiRequest } from "@/lib/gate-api";
import { useTheme } from "@/hooks/useTheme";
import { API_BASE_URL } from "@/config/api";

type SegmentKey = "pending" | "approved" | "late" | "extensions" | "logs";

type ApprovedPassInfo = {
  gatePassId: string;
  reason: string;
  destination: string;
  expectedReturnTime: string;
  status: string;
  category: string;
  exitMarkedAt?: string;
  userId: {
    _id: string;
    name: string;
    registerId: string;
    hostelBlock?: string;
    roomNumber?: string;
  };
};

type PendingPass = {
  gatePassId: string;
  reason: string;
  destination: string;
  expectedReturnTime: string;
  status: string;
  category: string;
  userId: {
    _id: string;
    name: string;
    registerId: string;
    hostelBlock?: string;
    roomNumber?: string;
  };
};

type LatePass = {
  gatePassId: string;
  status: string;
  reason?: string;
  expectedReturnTime?: string;
  userId: {
    _id: string;
    name: string;
    registerId: string;
    hostelBlock?: string;
    roomNumber?: string;
  };
};

type GateLog = {
  _id: string;
  type: string;
  gatePassId: string;
  timestamp: string;
  userId?: {
    name?: string;
    registerId?: string;
  };
};

type ExtensionRequest = {
  extensionId: string;
  gatePassId: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  currentExpectedReturnTime: string;
  requestedReturnTime: string;
  userId: {
    _id: string;
    name: string;
    registerId: string;
    hostelBlock?: string;
    roomNumber?: string;
  };
};

const SEGMENTS: Array<{ key: SegmentKey; label: string; icon: keyof typeof Feather.glyphMap }> = [
  { key: "pending", label: "Pending", icon: "clock" },
  { key: "approved", label: "QR Passes", icon: "maximize" },
  { key: "late", label: "Late List", icon: "alert-triangle" },
  { key: "extensions", label: "Extensions", icon: "clock" },
  { key: "logs", label: "Records", icon: "list" },
];

export default function AdminGateDashboardScreen() {
  const { theme, isDark } = useTheme();
  const [activeSegment, setActiveSegment] = useState<SegmentKey>("pending");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [pendingPasses, setPendingPasses] = useState<PendingPass[]>([]);
  const [approvedPasses, setApprovedPasses] = useState<ApprovedPassInfo[]>([]);
  const [latePasses, setLatePasses] = useState<LatePass[]>([]);
  const [outsideCount, setOutsideCount] = useState(0);
  const [logs, setLogs] = useState<GateLog[]>([]);
  const [extensionRequests, setExtensionRequests] = useState<ExtensionRequest[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [selectedPendingPassIds, setSelectedPendingPassIds] = useState<string[]>([]);
  const [overrideId, setOverrideId] = useState("");
  const [logFilter] = useState<string>("ALL");

  const [curfewModalVisible, setCurfewModalVisible] = useState(false);
  const [curfewHour, setCurfewHour] = useState("19");
  const [curfewMinute, setCurfewMinute] = useState("30");

  const [selectedQrPassId, setSelectedQrPassId] = useState<string | null>(null);
  const [qrImageUri, setQrImageUri] = useState<string | null>(null);
  const [qrStage, setQrStage] = useState<"EXIT" | "CAMPUS_ENTRY" | "HOSTEL_ENTRY">("EXIT");

  const [approvalModalVisible, setApprovalModalVisible] = useState(false);
  const [selectedPassForApproval, setSelectedPassForApproval] = useState<PendingPass | null>(null);
  const [customReturnTime, setCustomReturnTime] = useState<Date>(new Date());
  const [showApprovalDatePicker, setShowApprovalDatePicker] = useState(false);
  const [showApprovalTimePicker, setShowApprovalTimePicker] = useState(false);

  const closeApprovalModal = () => {
    setApprovalModalVisible(false);
    setShowApprovalDatePicker(false);
    setShowApprovalTimePicker(false);
  };

  const handleApprovalDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (Platform.OS === "android") {
      setShowApprovalDatePicker(false);
    }

    if (event.type === "dismissed" || !selectedDate) {
      return;
    }

    const updated = new Date(customReturnTime);
    updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
    setCustomReturnTime(updated);

    if (Platform.OS === "android") {
      setTimeout(() => setShowApprovalTimePicker(true), 0);
    }
  };

  const handleApprovalTimeChange = (event: DateTimePickerEvent, selectedTime?: Date) => {
    if (Platform.OS === "android") {
      setShowApprovalTimePicker(false);
    }

    if (event.type === "dismissed" || !selectedTime) {
      return;
    }

    const updated = new Date(customReturnTime);
    updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
    setCustomReturnTime(updated);
  };

  const loadGateData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const results = await Promise.allSettled([
        gateApiRequest("GET", "/gate/passes/pending").then(r => r.json()),
        gateApiRequest("GET", "/gate/late").then(r => r.json()),
        gateApiRequest("GET", "/gate/logs?limit=100").then(r => r.json()),
        gateApiRequest("GET", "/gate/outside").then(r => r.json()),
        gateApiRequest("GET", "/gate/passes/approved").then(r => r.json()),
        gateApiRequest("GET", "/gate/extensions/pending").then(r => r.json()),
        gateApiRequest("GET", "/gate/curfew-config").then(r => r.json()),
      ]);

      const [pendingResult, lateResult, logsResult, outsideResult, approvedResult, extensionResult, curfewResult] = results;

      setPendingPasses(pendingResult.status === "fulfilled" ? pendingResult.value.passes || [] : []);
      setLatePasses(lateResult.status === "fulfilled" ? lateResult.value.passes || [] : []);
      setLogs(logsResult.status === "fulfilled" ? logsResult.value.logs || [] : []);
      setOutsideCount(outsideResult.status === "fulfilled" ? (outsideResult.value.students || []).length : 0);
      setApprovedPasses(approvedResult.status === "fulfilled" ? approvedResult.value.passes || [] : []);
      setExtensionRequests(extensionResult.status === "fulfilled" ? extensionResult.value.extensions || [] : []);

      if (curfewResult.status === "fulfilled") {
        setCurfewHour(String(curfewResult.value.curfewHour ?? 19));
        setCurfewMinute(String(curfewResult.value.curfewMinute ?? 30));
      }

      const failures = results.filter(r => r.status === "rejected");
      if (failures.length === results.length) {
        setErrorMessage((failures[0] as PromiseRejectedResult).reason?.message || "Failed to load gate data");
      } else if (failures.length > 0) {
        setErrorMessage(`Partial load: ${failures.length} section(s) failed to load`);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadGateData();
    }, [loadGateData])
  );

  const approve = async (id: string, returnTime?: string) => {
    try {
      await gateApiRequest("POST", `/gate/passes/${id}/approve`, {
        approvedReturnTime: returnTime,
      });
      await loadGateData();
      setApprovalModalVisible(false);
      Alert.alert("Approved", "Gate pass granted.");
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  const manualOverride = async (id: string) => {
    if (!id.trim()) {
      Alert.alert("Input Required", "Please enter a valid GatePass ID.");
      return;
    }
    try {
      await gateApiRequest("POST", `/gate/passes/${id}/override-hostel-entry`, {});
      await loadGateData();
      setOverrideId("");
      Alert.alert("Success", "Manual entry override completed.");
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  const reject = async (id: string) => {
    try {
      const msg = reasons[id] || "Rejected by administrator.";
      await gateApiRequest("POST", `/gate/passes/${id}/reject`, { rejectionReason: msg });
      await loadGateData();
      Alert.alert("Rejected", "Application dismissed.");
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  const runBulkAction = async (action: "APPROVE" | "REJECT") => {
    if (selectedPendingPassIds.length === 0) {
      Alert.alert("No Selection", "Select at least one pending pass.");
      return;
    }

    try {
      const fallbackReason = selectedPendingPassIds
        .map((id) => reasons[id])
        .find((value) => value && value.trim().length > 0) || "Rejected by administrator.";

      const response = await gateApiRequest("POST", "/gate/passes/bulk-action", {
        action,
        gatePassIds: selectedPendingPassIds,
        rejectionReason: action === "REJECT" ? fallbackReason : undefined,
      });
      const json = await response.json();
      if (!response.ok) {
        throw new Error(json.error || "Bulk action failed");
      }

      setSelectedPendingPassIds([]);
      await loadGateData();
      Alert.alert("Completed", `${json.processedCount} pass(es) processed.`);
    } catch (error: any) {
      Alert.alert("Error", error.message || "Bulk action failed");
    }
  };

  const reviewExtension = async (extensionId: string, action: "approve" | "reject") => {
    try {
      const payload = action === "reject" ? { rejectionReason: "Extension request rejected by admin." } : {};
      await gateApiRequest("POST", `/gate/extensions/${extensionId}/${action}`, payload);
      await loadGateData();
      Alert.alert("Success", `Extension ${action}d.`);
    } catch (error: any) {
      Alert.alert("Error", error.message || `Failed to ${action} extension`);
    }
  };

  const saveCurfewConfig = async () => {
    const hour = Number(curfewHour);
    const minute = Number(curfewMinute);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      Alert.alert("Invalid Time", "Curfew hour must be 0-23 and minute must be 0-59.");
      return;
    }

    try {
      await gateApiRequest("PUT", "/gate/curfew-config", {
        curfewHour: hour,
        curfewMinute: minute,
      });
      setCurfewModalVisible(false);
      Alert.alert("Updated", `Curfew time set to ${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}.`);
    } catch (error: any) {
      Alert.alert("Error", error.message || "Failed to update curfew");
    }
  };

  const unlockAttendance = async (uid: string) => {
    try {
      await gateApiRequest("POST", `/gate/unlock/${uid}`, {});
      await loadGateData();
      Alert.alert("Unlocked", "Student can now mark attendance.");
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  const filteredLogs = useMemo(() =>
    logFilter === "ALL" ? logs : logs.filter(l => l.type === logFilter),
    [logFilter, logs]
  );

  const renderSummaryCard = (val: number, label: string, color: string, icon: keyof typeof Feather.glyphMap) => (
    <View style={[styles.summaryCard, { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.02)" }]}>
      <View style={[styles.summaryIcon, { backgroundColor: color + "15" }]}>
        <Feather name={icon} size={16} color={color} />
      </View>
      <View>
        <ThemedText type="h3" style={{ color }}>{val}</ThemedText>
        <ThemedText type="caption" secondary>{label}</ThemedText>
      </View>
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <View>
          <ThemedText type="h2" style={styles.title}>Gate Command</ThemedText>
          <ThemedText type="caption" secondary>Security Oversight & Enforcement</ThemedText>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable onPress={() => setCurfewModalVisible(true)} style={styles.refreshCircle}>
            <Feather name="clock" size={18} color={theme.textSecondary} />
          </Pressable>
          <Pressable onPress={loadGateData} style={styles.refreshCircle}>
            <Feather name="refresh-ccw" size={18} color={theme.textSecondary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.summaryRow}>
        {renderSummaryCard(pendingPasses.length, "Pending", Colors.status.warning, "clock")}
        {renderSummaryCard(outsideCount, "Outside", Colors.status.info, "log-out")}
        {renderSummaryCard(latePasses.length, "Late", Colors.status.error, "alert-circle")}
      </View>

      <View style={styles.segmentBar}>
        {SEGMENTS.map((seg) => (
          <Pressable
            key={seg.key}
            onPress={() => setActiveSegment(seg.key)}
            style={[styles.segmentBtn, activeSegment === seg.key && styles.segmentBtnActive]}
          >
            <Feather name={seg.icon} size={16} color={activeSegment === seg.key ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.segmentLabel, activeSegment === seg.key && { color: "#fff", fontWeight: '700' }]}>
              {seg.label}
            </ThemedText>
          </Pressable>
        ))}
      </View>

      {activeSegment === "pending" && (
        <FlatList
          data={pendingPasses}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            selectedPendingPassIds.length > 0 ? (
              <View style={[styles.bulkBar, { backgroundColor: theme.backgroundSecondary }]}> 
                <ThemedText style={{ fontWeight: "700" }}>{selectedPendingPassIds.length} selected</ThemedText>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button style={styles.bulkBtn} variant="primary" onPress={() => runBulkAction("APPROVE")}>Approve</Button>
                  <Button style={styles.bulkBtn} variant="outline" textStyle={{ color: Colors.status.error }} onPress={() => runBulkAction("REJECT")}>Reject</Button>
                </View>
              </View>
            ) : null
          }
          renderItem={({ item, index }) => (
            <Animated.View entering={FadeInDown.delay(index * 50)} style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}>
              <View style={styles.cardHeader}>
                <View style={styles.userInfo}>
                  <ThemedText style={styles.userName}>{item.userId.name}</ThemedText>
                  <ThemedText type="caption" secondary>{item.userId.registerId} • {item.userId.hostelBlock}</ThemedText>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Pressable
                    onPress={() => {
                      setSelectedPendingPassIds((prev) =>
                        prev.includes(item.gatePassId)
                          ? prev.filter((id) => id !== item.gatePassId)
                          : [...prev, item.gatePassId]
                      );
                    }}
                  >
                    <Feather
                      name={selectedPendingPassIds.includes(item.gatePassId) ? "check-square" : "square"}
                      size={18}
                      color={selectedPendingPassIds.includes(item.gatePassId) ? Colors.primary.main : theme.textSecondary}
                    />
                  </Pressable>
                  <View style={styles.catBadge}>
                    <ThemedText style={styles.catText}>{item.category}</ThemedText>
                  </View>
                </View>
              </View>

              <View style={styles.reasonBox}>
                <ThemedText style={styles.reasonText}>"{item.reason}"</ThemedText>
                <View style={styles.destRow}>
                  <Feather name="map-pin" size={12} color={theme.textSecondary} />
                  <ThemedText type="caption" secondary> {item.destination}</ThemedText>
                </View>
              </View>

              <TextInput
                style={[styles.rejectInput, { backgroundColor: isDark ? "rgba(0,0,0,0.2)" : "rgba(0,0,0,0.03)", color: theme.text }]}
                placeholder="Internal rejection note..."
                placeholderTextColor={theme.textSecondary}
                value={reasons[item.gatePassId] || ""}
                onChangeText={(t) => setReasons(prev => ({ ...prev, [item.gatePassId]: t }))}
              />

              <View style={styles.cardActions}>
                <Button
                  style={styles.cardBtn}
                  variant="primary"
                  onPress={() => {
                    setSelectedPassForApproval(item);
                    setCustomReturnTime(new Date(item.expectedReturnTime));
                    setShowApprovalDatePicker(false);
                    setShowApprovalTimePicker(false);
                    setApprovalModalVisible(true);
                  }}
                >
                  Approve
                </Button>
                <Button
                  style={styles.cardBtn}
                  variant="outline"
                  textStyle={{ color: Colors.status.error }}
                  onPress={() => reject(item.gatePassId)}
                >
                  Reject
                </Button>
              </View>
            </Animated.View>
          )}
          ListEmptyComponent={<EmptyState title="Queue is Empty" subtitle="No pending gate pass applications." icon="check-square" />}
        />
      )}

      {activeSegment === "approved" && (
        <ScrollView contentContainerStyle={styles.listContent}>
          {approvedPasses.length === 0 ? (
            <EmptyState title="No Active Passes" subtitle="No approved gate passes to show." icon="check-square" />
          ) : approvedPasses.map((item, index) => (
            <Animated.View key={item.gatePassId} entering={FadeInDown.delay(index * 50)} style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}>
              <View style={styles.cardHeader}>
                <View style={styles.userInfo}>
                  <ThemedText style={styles.userName}>{item.userId?.name || "Unknown"}</ThemedText>
                  <ThemedText type="caption" secondary>{item.userId?.registerId} • {item.userId?.hostelBlock} • {item.category}</ThemedText>
                </View>
                <View style={[styles.catBadge, { backgroundColor: Colors.status.success + '15' }]}>
                  <ThemedText style={[styles.catText, { color: Colors.status.success }]}>APPROVED</ThemedText>
                </View>
              </View>

              <View style={styles.reasonBox}>
                <ThemedText style={styles.reasonText}>"{item.reason}"</ThemedText>
                <View style={styles.destRow}>
                  <Feather name="map-pin" size={12} color={theme.textSecondary} />
                  <ThemedText type="caption" secondary> {item.destination}</ThemedText>
                </View>
                <View style={[styles.destRow, { marginTop: 4 }]}>
                  <Feather name="clock" size={12} color={theme.textSecondary} />
                  <ThemedText type="caption" secondary> Return by: {new Date(item.expectedReturnTime).toLocaleString()}</ThemedText>
                </View>
                {item.exitMarkedAt && (
                  <View style={[styles.destRow, { marginTop: 4 }]}>
                    <Feather name="log-out" size={12} color={Colors.status.warning} />
                    <ThemedText type="caption" style={{ color: Colors.status.warning }}> Exited: {new Date(item.exitMarkedAt).toLocaleString()}</ThemedText>
                  </View>
                )}
              </View>

              {selectedQrPassId === item.gatePassId && qrImageUri ? (
                <Animated.View entering={FadeIn} style={styles.qrDisplay}>
                  <View style={styles.adminStageToggle}>
                    {(["EXIT", "CAMPUS_ENTRY", "HOSTEL_ENTRY"] as const).map((s) => (
                      <Pressable
                        key={s}
                        style={[styles.adminStageBtn, qrStage === s && { backgroundColor: Colors.primary.main }]}
                        onPress={async () => {
                          setQrStage(s);
                          // Re-generate QR for new stage
                          try {
                            const AsyncStorage = require("@react-native-async-storage/async-storage").default;
                            const authToken = await AsyncStorage.getItem("@hostelease_token");
                            const qrUrl = `${API_BASE_URL}/api/gate/passes/${item.gatePassId}/qr-image?stage=${s}`;
                            const qrResp = await fetch(qrUrl, {
                              headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
                            });
                            if (qrResp.ok) {
                              const blob = await qrResp.blob();
                              const reader = new FileReader();
                              reader.onloadend = () => setQrImageUri(reader.result as string);
                              reader.readAsDataURL(blob);
                            }
                          } catch { }
                        }}
                      >
                        <ThemedText style={[styles.adminStageText, qrStage === s && { color: '#fff' }]}>
                          {s === "EXIT" ? "Exit" : s === "CAMPUS_ENTRY" ? "Campus" : "Hostel"}
                        </ThemedText>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.adminQrFrame}>
                    <Image source={{ uri: qrImageUri }} style={styles.adminQrImage} contentFit="contain" />
                  </View>
                  <ThemedText type="caption" secondary style={{ textAlign: 'center', marginTop: 8 }}>
                    Gatekeeper can scan this • Stage: {qrStage}
                  </ThemedText>
                </Animated.View>
              ) : (
                <Button
                  variant="outline"
                  style={{ marginTop: 8 }}
                  onPress={async () => {
                    setSelectedQrPassId(item.gatePassId);
                    setQrStage("EXIT");
                    try {
                      const AsyncStorage = require("@react-native-async-storage/async-storage").default;
                      const authToken = await AsyncStorage.getItem("@hostelease_token");
                      const qrUrl = `${API_BASE_URL}/api/gate/passes/${item.gatePassId}/qr-image?stage=EXIT`;
                      const qrResp = await fetch(qrUrl, {
                        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
                      });
                      if (qrResp.ok) {
                        const blob = await qrResp.blob();
                        const reader = new FileReader();
                        reader.onloadend = () => setQrImageUri(reader.result as string);
                        reader.readAsDataURL(blob);
                      } else {
                        Alert.alert("Error", "Unable to generate QR code.");
                      }
                    } catch (e: any) {
                      Alert.alert("Error", e.message);
                    }
                  }}
                >
                  <Feather name="maximize" size={14} /> View QR Code
                </Button>
              )}

              <View style={[styles.cardActions, { marginTop: 12 }]}>
                <Button
                  style={styles.cardBtn}
                  variant="outline"
                  onPress={() => {
                    Alert.alert("Override Return", `Force complete hostel entry for ${item.userId?.name}?`, [
                      { text: "Cancel" },
                      { text: "Confirm", onPress: () => manualOverride(item.gatePassId) },
                    ]);
                  }}
                >
                  <Feather name="check-square" size={14} /> Complete
                </Button>
              </View>
            </Animated.View>
          ))}
        </ScrollView>
      )}

      {activeSegment === "late" && (
        <FlatList
          data={latePasses}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) => (
            <Animated.View entering={FadeInDown.delay(index * 50)} style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}>
              <View style={styles.lateHeader}>
                <Feather name="user-x" size={24} color={Colors.status.error} />
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.userName}>{item.userId.name}</ThemedText>
                  <ThemedText type="caption" secondary>Expected: {new Date(item.expectedReturnTime!).toLocaleString()}</ThemedText>
                </View>
                <View style={styles.lateTag}>
                  <ThemedText style={styles.lateTagText}>OVERDUE</ThemedText>
                </View>
              </View>

              <Button
                variant="outline"
                style={styles.unlockBtn}
                onPress={() => unlockAttendance(item.userId._id)}
              >
                <Feather name="unlock" size={16} /> Unlock Attendance
              </Button>
            </Animated.View>
          )}
          ListEmptyComponent={<EmptyState title="All in Sync" subtitle="No students are currently marked late." icon="thumbs-up" />}
        />
      )}

      {activeSegment === "extensions" && (
        <FlatList
          data={extensionRequests}
          contentContainerStyle={styles.listContent}
          keyExtractor={(item) => item.extensionId}
          renderItem={({ item, index }) => (
            <Animated.View entering={FadeInDown.delay(index * 50)} style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}>
              <View style={styles.cardHeader}>
                <View style={styles.userInfo}>
                  <ThemedText style={styles.userName}>{item.userId.name}</ThemedText>
                  <ThemedText type="caption" secondary>{item.userId.registerId} • {item.userId.hostelBlock}</ThemedText>
                </View>
                <View style={styles.catBadge}>
                  <ThemedText style={styles.catText}>EXTEND</ThemedText>
                </View>
              </View>

              <View style={styles.reasonBox}>
                <ThemedText style={styles.reasonText}>
                  "{item.reason}"
                </ThemedText>
                <View style={styles.destRow}>
                  <Feather name="hash" size={12} color={theme.textSecondary} />
                  <ThemedText type="caption" secondary> {item.extensionId} • Pass {item.gatePassId}</ThemedText>
                </View>
                <View style={[styles.destRow, { marginTop: 4 }]}>
                  <Feather name="clock" size={12} color={theme.textSecondary} />
                  <ThemedText type="caption" secondary>
                    {new Date(item.currentExpectedReturnTime).toLocaleString()} → {new Date(item.requestedReturnTime).toLocaleString()}
                  </ThemedText>
                </View>
              </View>

              <View style={styles.cardActions}>
                <Button style={styles.cardBtn} variant="primary" onPress={() => reviewExtension(item.extensionId, "approve")}>Approve</Button>
                <Button style={styles.cardBtn} variant="outline" textStyle={{ color: Colors.status.error }} onPress={() => reviewExtension(item.extensionId, "reject")}>Reject</Button>
              </View>
            </Animated.View>
          )}
          ListEmptyComponent={
            <EmptyState
              title="No Pending Extensions"
              subtitle="All extension requests are up to date."
              icon="check-square"
            />
          }
        />
      )}

      {activeSegment === "logs" && (
        <View style={{ flex: 1 }}>
          <View style={styles.logsMeta}>
            <TextInput
              style={[styles.logSearch, { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)", color: theme.text }]}
              placeholder="System Override: Enter GatePass ID"
              value={overrideId}
              onChangeText={setOverrideId}
            />
            <Button
              onPress={() => {
                if (overrideId) {
                  Alert.alert("Manual Override", `Force complete entry for Pass: ${overrideId}?`, [
                    { text: 'Cancel' },
                    { text: 'Confirm', onPress: () => manualOverride(overrideId) }
                  ]);
                } else {
                  Alert.alert("Pass ID Required", "Enter a Gate Pass ID to override.");
                }
              }}
              style={{ width: 100 }}
              variant="outline"
            >
              Override
            </Button>
          </View>
          <FlatList
            data={filteredLogs}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => (
              <View style={styles.logItem}>
                <View style={[styles.logDot, { backgroundColor: item.type.includes('ENTRY') ? Colors.status.success : Colors.primary.main }]} />
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.logType}>{item.type}</ThemedText>
                  <ThemedText type="caption" secondary>{item.userId?.name} • Pass: {item.gatePassId.slice(0, 8)}</ThemedText>
                </View>
                <ThemedText type="caption" secondary>{new Date(item.timestamp).toLocaleTimeString()}</ThemedText>
              </View>
            )}
          />
        </View>
      )}

      <LoadingOverlay visible={loading} message="Loading Grid..." />

      <Modal
        visible={approvalModalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeApprovalModal}
      >
        <Pressable style={styles.modalOverlay} onPress={closeApprovalModal}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.backgroundSecondary }]} onPress={e => e.stopPropagation()}>
            <ThemedText type="h3" style={{ marginBottom: 12 }}>Review Application</ThemedText>
            <ThemedText secondary style={{ marginBottom: 20 }}>
              Specify the approved return date/time for {selectedPassForApproval?.userId.name}.
            </ThemedText>

            <View style={styles.timePickerBox}>
              <ThemedText type="caption" secondary style={{ marginBottom: 8 }}>Approved Return Time</ThemedText>
              {Platform.OS === 'web' ? (
                <View style={{ gap: 10 }}>
                  <TextInput
                    style={[styles.webTimeInput, { color: theme.text, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }]}
                    placeholder="YYYY-MM-DD HH:MM"
                    value={customReturnTime.toISOString().slice(0, 16).replace('T', ' ')}
                    onChangeText={(t) => {
                      const d = new Date(t);
                      if (!isNaN(d.getTime())) setCustomReturnTime(d);
                    }}
                  />
                  <ThemedText type="caption" secondary>Enter in 24h format: YYYY-MM-DD HH:MM</ThemedText>
                </View>
              ) : Platform.OS === "ios" ? (
                <DateTimePicker
                  value={customReturnTime}
                  mode="datetime"
                  display="default"
                  onChange={(_, d) => d && setCustomReturnTime(d)}
                />
              ) : (
                <View style={{ gap: 10 }}>
                  <Pressable
                    style={[styles.webTimeInput, { justifyContent: "center", backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}
                    onPress={() => {
                      setShowApprovalTimePicker(false);
                      setShowApprovalDatePicker(true);
                    }}
                  >
                    <ThemedText>Date: {customReturnTime.toLocaleDateString()}</ThemedText>
                  </Pressable>

                  <Pressable
                    style={[styles.webTimeInput, { justifyContent: "center", backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}
                    onPress={() => {
                      setShowApprovalDatePicker(false);
                      setShowApprovalTimePicker(true);
                    }}
                  >
                    <ThemedText>Time: {customReturnTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</ThemedText>
                  </Pressable>

                  {showApprovalDatePicker && (
                    <DateTimePicker
                      value={customReturnTime}
                      mode="date"
                      display="default"
                      minimumDate={new Date()}
                      onChange={handleApprovalDateChange}
                    />
                  )}

                  {showApprovalTimePicker && (
                    <DateTimePicker
                      value={customReturnTime}
                      mode="time"
                      display="default"
                      onChange={handleApprovalTimeChange}
                    />
                  )}
                </View>
              )}
            </View>

            <View style={styles.modalActions}>
              <Button
                style={styles.modalBtn}
                variant="outline"
                onPress={closeApprovalModal}
              >
                Cancel
              </Button>
              <Button
                style={styles.modalBtn}
                variant="primary"
                onPress={() => approve(selectedPassForApproval!.gatePassId, customReturnTime.toISOString())}
              >
                Confirm & Approve
              </Button>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={curfewModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCurfewModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setCurfewModalVisible(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.backgroundSecondary }]} onPress={(e) => e.stopPropagation()}>
            <ThemedText type="h3" style={{ marginBottom: 10 }}>Curfew Configuration</ThemedText>
            <ThemedText secondary style={{ marginBottom: 14 }}>
              Configure default campus-to-hostel curfew time.
            </ThemedText>

            <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
              <TextInput
                style={[styles.logSearch, { color: theme.text, flex: 1 }]}
                placeholder="Hour (0-23)"
                keyboardType="number-pad"
                value={curfewHour}
                onChangeText={setCurfewHour}
              />
              <TextInput
                style={[styles.logSearch, { color: theme.text, flex: 1 }]}
                placeholder="Minute (0-59)"
                keyboardType="number-pad"
                value={curfewMinute}
                onChangeText={setCurfewMinute}
              />
            </View>

            <View style={styles.modalActions}>
              <Button style={styles.modalBtn} variant="outline" onPress={() => setCurfewModalVisible(false)}>
                Cancel
              </Button>
              <Button style={styles.modalBtn} variant="primary" onPress={saveCurfewConfig}>
                Save
              </Button>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.xl },
  title: { fontWeight: '900', letterSpacing: -1 },
  refreshCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.03)', justifyContent: 'center', alignItems: 'center' },
  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: Spacing.xl },
  summaryCard: { flex: 1, borderRadius: BorderRadius.md, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryIcon: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  segmentBar: { flexDirection: 'row', borderRadius: BorderRadius.lg, backgroundColor: 'rgba(0,0,0,0.05)', padding: 4, marginBottom: Spacing.lg },
  segmentBtn: { flex: 1, height: 40, borderRadius: BorderRadius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  segmentBtnActive: { backgroundColor: Colors.primary.main, ...Shadows.sm },
  segmentLabel: { fontSize: 12, fontWeight: '600' },
  bulkBar: { borderRadius: BorderRadius.md, padding: 12, marginBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bulkBtn: { height: 38, minWidth: 90 },
  listContent: { paddingBottom: 100, gap: Spacing.md },
  passCard: { borderRadius: BorderRadius.xl, padding: Spacing.lg, ...Shadows.card },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  userInfo: { flex: 1 },
  userName: { fontWeight: '800', fontSize: 15 },
  catBadge: { backgroundColor: 'rgba(0,0,0,0.05)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, height: 22 },
  catText: { fontSize: 10, fontWeight: '700', color: Colors.primary.main },
  reasonBox: { padding: 12, borderRadius: BorderRadius.md, backgroundColor: 'rgba(0,0,0,0.02)', borderLeftWidth: 4, borderLeftColor: Colors.primary.main, marginBottom: 12 },
  reasonText: { fontSize: 13, fontWeight: '600', fontStyle: 'italic', marginBottom: 6 },
  destRow: { flexDirection: 'row', alignItems: 'center' },
  rejectInput: { height: 44, borderRadius: BorderRadius.md, paddingHorizontal: 12, fontSize: 12, marginBottom: 14 },
  cardActions: { flexDirection: 'row', gap: 10 },
  cardBtn: { flex: 1, height: 46 },
  lateHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: 16 },
  lateTag: { backgroundColor: Colors.status.error + "20", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
  lateTagText: { color: Colors.status.error, fontSize: 9, fontWeight: '900' },
  unlockBtn: { height: 46, borderRadius: BorderRadius.md },
  logsMeta: { flexDirection: 'row', gap: 10, marginBottom: Spacing.md },
  logSearch: { flex: 1, height: 44, borderRadius: BorderRadius.md, paddingHorizontal: 12, fontSize: 12 },
  logItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' },
  logDot: { width: 8, height: 8, borderRadius: 4 },
  logType: { fontWeight: '700', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 450, borderRadius: BorderRadius.xl, padding: Spacing.xl, ...Shadows.card },
  timePickerBox: { marginBottom: 24, padding: 16, borderRadius: BorderRadius.md, backgroundColor: 'rgba(0,0,0,0.02)' },
  modalActions: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, height: 50 },
  webTimeInput: { height: 48, borderRadius: BorderRadius.md, paddingHorizontal: 16, fontSize: 14 },
  qrDisplay: { alignItems: 'center', paddingVertical: 16 },
  adminStageToggle: { flexDirection: 'row', borderRadius: BorderRadius.md, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.05)', marginBottom: 16 },
  adminStageBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: BorderRadius.md },
  adminStageText: { fontSize: 12, fontWeight: '700' },
  adminQrFrame: { padding: 12, borderRadius: BorderRadius.md, backgroundColor: '#fff', ...Shadows.card },
  adminQrImage: { width: 200, height: 200 },
});
