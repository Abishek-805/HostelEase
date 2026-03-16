import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Dimensions,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { useFocusEffect } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInRight,
  Layout,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  withSpring,
  interpolateColor
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";

import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { LoadingOverlay } from "@/components/LoadingOverlay";
import { useModalFocus } from "@/hooks/useModalFocus";
import { BorderRadius, Colors, Shadows, Spacing } from "@/constants/theme";
import { gateApiRequest } from "@/lib/gate-api";
import { useTheme } from "@/hooks/useTheme";
import { API_BASE_URL } from "@/config/api";

const { width } = Dimensions.get("window");

type SegmentKey = "apply" | "myPasses" | "showQr" | "extensions";
type GateCategory = "HOME" | "PERSONAL" | "MEDICAL" | "ACADEMIC" | "OTHER";

type GatePass = {
  gatePassId: string;
  category: string;
  destination: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "LATE" | "COMPLETED";
  expectedReturnTime: string;
  exitMarkedAt?: string;
  enteredCampusAt?: string;
  enteredHostelAt?: string;
  rejectionReason?: string;
};

type GatePassExtension = {
  extensionId: string;
  gatePassId: string;
  currentExpectedReturnTime: string;
  requestedReturnTime: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason?: string;
  createdAt: string;
};

const SEGMENTS: Array<{ key: SegmentKey; label: string; icon: keyof typeof Feather.glyphMap }> = [
  { key: "apply", label: "Apply", icon: "plus-circle" },
  { key: "myPasses", label: "Passes", icon: "list" },
  { key: "showQr", label: "QR Pass", icon: "maximize" },
  { key: "extensions", label: "Extensions", icon: "clock" },
];

const CATEGORIES: Array<{ id: GateCategory; icon: keyof typeof Feather.glyphMap; color: string }> = [
  { id: "HOME", icon: "home", color: "#6366F1" },
  { id: "PERSONAL", icon: "user", color: "#EC4899" },
  { id: "MEDICAL", icon: "heart", color: "#EF4444" },
  { id: "ACADEMIC", icon: "book", color: "#10B981" },
  { id: "OTHER", icon: "more-horizontal", color: "#6B7280" },
];

function getStatusConfig(status: GatePass["status"]) {
  switch (status) {
    case "PENDING": return { color: Colors.status.warning, icon: "clock" as const, label: "PENDING" };
    case "APPROVED": return { color: Colors.status.info, icon: "check-circle" as const, label: "APPROVED" };
    case "LATE": return { color: Colors.status.error, icon: "alert-triangle" as const, label: "LATE" };
    case "COMPLETED": return { color: Colors.status.success, icon: "shield" as const, label: "RETURNED" };
    case "REJECTED": return { color: "#64748b", icon: "x-circle" as const, label: "REJECTED" };
    default: return { color: "#64748b", icon: "help-circle" as const, label: status };
  }
}

export default function StudentGateScreen() {
  const { theme, isDark } = useTheme();

  const [activeSegment, setActiveSegment] = useState<SegmentKey>("apply");
  const [passes, setPasses] = useState<GatePass[]>([]);
  const [extensions, setExtensions] = useState<GatePassExtension[]>([]);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [category, setCategory] = useState<GateCategory>("OTHER");
  const [reason, setReason] = useState("");
  const [destination, setDestination] = useState("");
  const [expectedReturnTime, setExpectedReturnTime] = useState<Date>(new Date(Date.now() + 4 * 60 * 60 * 1000));
  const [emergencyContact, setEmergencyContact] = useState("");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  // Web date picker state
  const [webDateStr, setWebDateStr] = useState<string>(() => {
    const d = new Date(Date.now() + 4 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [webTimeStr, setWebTimeStr] = useState<string>(() => {
    const d = new Date(Date.now() + 4 * 60 * 60 * 1000);
    return d.toTimeString().slice(0, 5);
  });

  const [selectedPassId, setSelectedPassId] = useState("");
  const [extensionPassId, setExtensionPassId] = useState("");
  const [showExtensionModal, setShowExtensionModal] = useState(false);
  const [extensionReason, setExtensionReason] = useState("");
  const [extensionRequestedTime, setExtensionRequestedTime] = useState<Date>(new Date(Date.now() + 2 * 60 * 60 * 1000));
  const [showExtensionDatePicker, setShowExtensionDatePicker] = useState(false);
  const [stage, setStage] = useState<"EXIT" | "CAMPUS_ENTRY" | "HOSTEL_ENTRY">("EXIT");
  const [token, setToken] = useState("");
  const [qrImageUri, setQrImageUri] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  const categoryModalRef = useRef<View>(null);
  const dateModalRef = useRef<View>(null);

  // Reanimated values
  const qrScale = useSharedValue(1);
  const qrOpacity = useSharedValue(1);
  const lockPulse = useSharedValue(1);

  useModalFocus(categoryModalRef, showCategoryModal);
  useModalFocus(dateModalRef, showDatePicker && Platform.OS !== "web");

  useEffect(() => {
    if (locked) {
      lockPulse.value = withRepeat(
        withSequence(withTiming(1.05, { duration: 1000 }), withTiming(1, { duration: 1000 })),
        -1,
        true
      );
    } else {
      lockPulse.value = 1;
    }
  }, [locked]);

  useEffect(() => {
    if (token) {
      qrScale.value = withRepeat(
        withSequence(withTiming(1.02, { duration: 800 }), withTiming(1, { duration: 800 })),
        -1,
        true
      );
    } else {
      qrScale.value = 1;
    }
  }, [token]);

  useEffect(() => {
    if (!tokenExpiresAt || !token) {
      setRemainingSeconds(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, Math.floor((new Date(tokenExpiresAt).getTime() - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining <= 0) {
        setToken("");
        qrOpacity.value = withTiming(0.4, { duration: 300 });
      } else {
        qrOpacity.value = 1;
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [token, tokenExpiresAt]);

  const approvedPasses = useMemo(() => passes.filter((pass) => pass.status === "APPROVED" || pass.status === "LATE"), [passes]);
  const activePass = useMemo(
    () => passes.find((item) => item.gatePassId === selectedPassId) || approvedPasses[0] || null,
    [approvedPasses, passes, selectedPassId]
  );

  const loadPasses = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [passResponse, extensionResponse] = await Promise.all([
        gateApiRequest("GET", "/gate/passes/my"),
        gateApiRequest("GET", "/gate/extensions/my"),
      ]);
      const data = await passResponse.json();
      const extensionData = await extensionResponse.json();

      setPasses(data.passes || []);
      setExtensions(extensionData.extensions || []);
      setLocked(Boolean(data.gateState?.attendanceLocked));

      if (!selectedPassId && data.passes?.length) {
        const firstApproved = (data.passes as GatePass[]).find((item) => item.status === "APPROVED" || item.status === "LATE");
        if (firstApproved) {
          setSelectedPassId(firstApproved.gatePassId);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to load gate data";
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [selectedPassId]);

  const openExtensionModal = (gatePassId: string, expectedReturnTime: string) => {
    setExtensionPassId(gatePassId);
    setExtensionReason("");
    setExtensionRequestedTime(new Date(new Date(expectedReturnTime).getTime() + 60 * 60 * 1000));
    setShowExtensionModal(true);
  };

  const submitExtensionRequest = async () => {
    if (!extensionPassId) {
      Alert.alert("Missing Pass", "Please select a valid gate pass.");
      return;
    }

    if (!extensionReason.trim()) {
      Alert.alert("Required", "Please provide a reason for extension.");
      return;
    }

    setLoading(true);
    try {
      const response = await gateApiRequest("POST", `/gate/passes/${extensionPassId}/extensions`, {
        requestedReturnTime: extensionRequestedTime.toISOString(),
        reason: extensionReason.trim(),
      });
      const json = await response.json();
      if (!response.ok) {
        throw new Error(json.error || "Failed to request extension");
      }

      setShowExtensionModal(false);
      Alert.alert("Requested", "Extension request sent to admin for approval.");
      await loadPasses();
      setActiveSegment("extensions");
    } catch (error) {
      Alert.alert("Error", error instanceof Error ? error.message : "Failed to request extension");
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      void loadPasses();
    }, [loadPasses])
  );

  const submitGatePass = async () => {
    if (!reason.trim()) {
      Alert.alert("Required", "Reason for leave is mandatory.");
      return;
    }
    if (!destination.trim()) {
      Alert.alert("Required", "Please specify your destination.");
      return;
    }
    if (category === "HOME" && !emergencyContact.trim()) {
      Alert.alert("Required", "Emergency contact is required for home visits.");
      return;
    }

    setLoading(true);
    try {
      const response = await gateApiRequest("POST", "/gate/passes", {
        category,
        reason: reason.trim(),
        destination: destination.trim(),
        expectedReturnTime: expectedReturnTime.toISOString(),
        emergencyContact: emergencyContact.trim() || undefined,
      });
      const data = await response.json();
      if (!response.ok) {
        const msg = data.error || "Submission failed";
        if (response.status === 409) {
          Alert.alert(
            "Active Pass Exists",
            "You already have a pending or approved gate pass. Please complete or wait for it to be resolved before applying again.",
            [{ text: "View My Passes", onPress: () => setActiveSegment("myPasses") }, { text: "OK" }]
          );
        } else {
          throw new Error(msg);
        }
        return;
      }

      Alert.alert("Submitted", "Your gate pass request is pending approval.");
      setReason("");
      setDestination("");
      setEmergencyContact("");
      setCategory("OTHER");
      await loadPasses();
      setActiveSegment("myPasses");
    } catch (error) {
      Alert.alert("Error", error instanceof Error ? error.message : "Failed to submit request");
    } finally {
      setLoading(false);
    }
  };

  const cancelRequest = async (id: string) => {
    Alert.alert("Confirm Cancel", "Are you sure you want to withdraw this application?", [
      { text: "No", style: "cancel" },
      {
        text: "Yes, Withdraw",
        style: "destructive",
        onPress: async () => {
          setLoading(true);
          try {
            const response = await gateApiRequest("DELETE", `/gate/passes/${id}`);
            if (!response.ok) {
              const data = await response.json();
              throw new Error(data.error || "Failed to cancel");
            }
            Alert.alert("Success", "Application withdrawn successfully.");
            await loadPasses();
          } catch (error) {
            Alert.alert("Error", error instanceof Error ? error.message : "Cancellation failed");
          } finally {
            setLoading(false);
          }
        }
      }
    ]);
  };

  const refreshQrToken = async () => {
    if (!selectedPassId) {
      Alert.alert("Missing Pass", "Please select an approved pass from the list.");
      return;
    }

    setLoading(true);
    try {
      const response = await gateApiRequest("GET", `/gate/passes/${selectedPassId}/qr-token?stage=${stage}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Token generation failed");

      setToken(data.token || "");
      setTokenExpiresAt(data.expiresAt || null);

      // Build server-side QR image URL with auth
      const AsyncStorage = require("@react-native-async-storage/async-storage").default;
      const authToken = await AsyncStorage.getItem("@hostelease_token");
      const qrUrl = `${API_BASE_URL}/api/gate/passes/${selectedPassId}/qr-image?stage=${stage}`;

      // Fetch the QR image as a blob and convert to data URI
      try {
        const qrResp = await fetch(qrUrl, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (qrResp.ok) {
          const blob = await qrResp.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            setQrImageUri(reader.result as string);
          };
          reader.readAsDataURL(blob);
        } else {
          // Fallback to external QR API
          setQrImageUri(`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(data.token)}`);
        }
      } catch {
        // Fallback to external QR API
        setQrImageUri(`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(data.token)}`);
      }

      qrOpacity.value = withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: 400 }));
    } catch (error) {
      setToken("");
      setTokenExpiresAt(null);
      Alert.alert("Error", error instanceof Error ? error.message : "Failed to generate token");
    } finally {
      setLoading(false);
    }
  };

  const downloadGatePassPdf = async (gatePassId?: string) => {
    const passIdToUse = gatePassId || selectedPassId;
    if (!passIdToUse) return;
    setLoading(true);
    try {
      const response = await gateApiRequest("GET", `/gate/passes/${passIdToUse}/pdf?stage=${stage}`);
      if (!response.ok) throw new Error("PDF generation failed");

      if (Platform.OS === "web") {
        const blob = await response.blob();
        const objectUrl = window.URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = `GatePass_${passIdToUse.slice(0, 8)}.pdf`;
        anchor.click();
        window.URL.revokeObjectURL(objectUrl);
      } else {
        Alert.alert("Success", "PDF has been generated and is ready for download.");
      }
    } catch (error) {
      Alert.alert("Error", "Could not generate PDF right now.");
    } finally {
      setLoading(false);
    }
  };

  const handleDateChange = (_: any, date?: Date) => {
    if (date) {
      setExpectedReturnTime(date);
      if (Platform.OS !== "web") setShowDatePicker(false);
    }
  };

  const applyWebDateTime = () => {
    try {
      const combined = new Date(`${webDateStr}T${webTimeStr}:00`);
      if (!isNaN(combined.getTime())) {
        setExpectedReturnTime(combined);
      } else {
        Alert.alert("Invalid Date", "Please enter a valid date and time.");
      }
    } catch {
      Alert.alert("Invalid Date", "Please enter a valid date and time.");
    }
    setShowDatePicker(false);
  };

  const animatedLockStyle = useAnimatedStyle(() => ({
    transform: [{ scale: lockPulse.value }],
  }));

  const animatedQrStyle = useAnimatedStyle(() => ({
    transform: [{ scale: qrScale.value }],
    opacity: qrOpacity.value,
  }));

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <ThemedText type="h2" style={styles.screenTitle}>Gate Control</ThemedText>
        <Pressable onPress={loadPasses} disabled={loading} style={styles.refreshBtn}>
          <Feather name="refresh-ccw" size={18} color={theme.textSecondary} />
        </Pressable>
      </View>

      <View style={[styles.navBar, { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}>
        {SEGMENTS.map((seg) => (
          <Pressable
            key={seg.key}
            style={[styles.navItem, activeSegment === seg.key && styles.navItemActive]}
            onPress={() => setActiveSegment(seg.key)}
          >
            <Feather
              name={seg.icon}
              size={18}
              color={activeSegment === seg.key ? "#fff" : theme.textSecondary}
            />
            {activeSegment === seg.key && (
              <ThemedText style={styles.navTextActive}>{seg.label}</ThemedText>
            )}
          </Pressable>
        ))}
      </View>

      {locked && (
        <Animated.View entering={FadeInDown} style={[styles.lockBanner, animatedLockStyle]}>
          <LinearGradient
            colors={[Colors.status.error, "#b91c1c"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.lockGradient}
          >
            <Feather name="lock" size={20} color="#fff" />
            <View style={styles.lockTextWrap}>
              <ThemedText style={styles.lockTitle}>Attendance Locked</ThemedText>
              <ThemedText style={styles.lockSub}>Curfew breach detected. Contact admin.</ThemedText>
            </View>
          </LinearGradient>
        </Animated.View>
      )}

      {activeSegment === "apply" && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Animated.View entering={FadeInDown.delay(100)} style={styles.formCard}>
            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Pass Category</ThemedText>
            <View style={styles.categoryGrid}>
              {CATEGORIES.map((cat) => (
                <Pressable
                  key={cat.id}
                  style={[
                    styles.catItem,
                    category === cat.id && { backgroundColor: cat.color + "20", borderColor: cat.color }
                  ]}
                  onPress={() => setCategory(cat.id)}
                >
                  <Feather name={cat.icon} size={20} color={category === cat.id ? cat.color : theme.textSecondary} />
                  <ThemedText style={[styles.catLabel, category === cat.id && { color: cat.color, fontWeight: '700' }]}>
                    {cat.id}
                  </ThemedText>
                </Pressable>
              ))}
            </View>

            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Reason for Leave</ThemedText>
            <TextInput
              style={[styles.textInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6" }]}
              placeholder="e.g. Visiting parents for festival"
              placeholderTextColor={theme.textSecondary}
              value={reason}
              onChangeText={setReason}
              multiline
            />

            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Destination Address</ThemedText>
            <TextInput
              style={[styles.textInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6" }]}
              placeholder="Complete address/city"
              placeholderTextColor={theme.textSecondary}
              value={destination}
              onChangeText={setDestination}
            />

            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Target Return Date/Time</ThemedText>
            {Platform.OS === 'web' ? (
              <View style={styles.webDateRow}>
                <View style={{ flex: 1.5 }}>
                  <ThemedText type="caption" secondary style={{ marginBottom: 4 }}>Date (YYYY-MM-DD)</ThemedText>
                  <TextInput
                    style={[styles.webDateInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6", borderColor: isDark ? '#374151' : '#e5e7eb' }]}
                    value={webDateStr}
                    onChangeText={(val) => {
                      setWebDateStr(val);
                      try {
                        const t = new Date(`${val}T${webTimeStr}:00`);
                        if (!isNaN(t.getTime())) setExpectedReturnTime(t);
                      } catch { }
                    }}
                    placeholder="2026-03-01"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText type="caption" secondary style={{ marginBottom: 4 }}>Time (24h)</ThemedText>
                  <TextInput
                    style={[styles.webDateInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6", borderColor: isDark ? '#374151' : '#e5e7eb' }]}
                    value={webTimeStr}
                    onChangeText={(val) => {
                      setWebTimeStr(val);
                      try {
                        const t = new Date(`${webDateStr}T${val}:00`);
                        if (!isNaN(t.getTime())) setExpectedReturnTime(t);
                      } catch { }
                    }}
                    placeholder="12:00"
                  />
                </View>
              </View>
            ) : (
              <Pressable
                style={[styles.dateBtn, { backgroundColor: isDark ? "#1f2937" : "#f3f4f6" }]}
                onPress={() => setShowDatePicker(true)}
              >
                <Feather name="calendar" size={18} color={Colors.primary.main} />
                <ThemedText>{expectedReturnTime.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</ThemedText>
              </Pressable>
            )}

            {category === "HOME" && (
              <Animated.View entering={FadeIn}>
                <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Emergency Contact</ThemedText>
                <TextInput
                  style={[styles.textInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6" }]}
                  placeholder="Parent/Guardian phone number"
                  placeholderTextColor={theme.textSecondary}
                  value={emergencyContact}
                  onChangeText={setEmergencyContact}
                  keyboardType="phone-pad"
                />
              </Animated.View>
            )}

            <Button
              onPress={submitGatePass}
              loading={loading}
              fullWidth
              style={styles.submitBtn}
              variant="primary"
            >
              Submit Application
            </Button>
          </Animated.View>
        </ScrollView>
      )}

      {activeSegment === "myPasses" && (
        <FlatList
          data={passes}
          contentContainerStyle={styles.listContent}
          keyExtractor={(item) => item.gatePassId}
          renderItem={({ item, index }) => {
            const config = getStatusConfig(item.status);
            return (
              <Animated.View entering={FadeInRight.delay(index * 50)} layout={Layout.springify()}>
                <Pressable
                  style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}
                  onPress={() => setSelectedPassId(item.gatePassId)}
                >
                  <View style={styles.passHeader}>
                    <View style={[styles.passIcon, { backgroundColor: config.color + "15" }]}>
                      <Feather name={config.icon} size={20} color={config.color} />
                    </View>
                    <View style={styles.passInfo}>
                      <ThemedText type="body" style={styles.destText}>{item.destination}</ThemedText>
                      <ThemedText type="caption" secondary>{item.category} • {item.reason}</ThemedText>
                    </View>
                    <View style={[styles.statusBadge, { borderColor: config.color + "40" }]}>
                      <ThemedText style={{ color: config.color, fontSize: 10, fontWeight: '700' }}>{config.label}</ThemedText>
                    </View>
                  </View>

                  <View style={styles.passFooter}>
                    <View style={styles.footerItem}>
                      <Feather name="repeat" size={12} color={theme.textSecondary} />
                      <ThemedText type="caption" secondary> Return: {new Date(item.expectedReturnTime).toLocaleDateString()}</ThemedText>
                    </View>
                    {(item.status === "APPROVED" || item.status === "LATE") && (
                      <View style={styles.activeActionsWrap}>
                        <Pressable
                          style={styles.qrAction}
                          onPress={() => void downloadGatePassPdf(item.gatePassId)}
                        >
                          <ThemedText style={styles.qrActionText}>PDF</ThemedText>
                          <Feather name="download" size={14} color={Colors.primary.main} />
                        </Pressable>
                        <Pressable
                          style={styles.qrAction}
                          onPress={() => {
                            setSelectedPassId(item.gatePassId);
                            setActiveSegment("showQr");
                          }}
                        >
                          <ThemedText style={styles.qrActionText}>View QR</ThemedText>
                          <Feather name="arrow-right" size={14} color={Colors.primary.main} />
                        </Pressable>
                        <Pressable
                          style={styles.qrAction}
                          onPress={() => openExtensionModal(item.gatePassId, item.expectedReturnTime)}
                        >
                          <ThemedText style={styles.qrActionText}>Extend</ThemedText>
                          <Feather name="clock" size={14} color={Colors.primary.main} />
                        </Pressable>
                      </View>
                    )}
                    {item.status === "PENDING" && (
                      <Pressable
                        style={styles.qrAction}
                        onPress={() => cancelRequest(item.gatePassId)}
                      >
                        <ThemedText style={{ color: Colors.status.error, fontWeight: '700', fontSize: 12 }}>Cancel</ThemedText>
                        <Feather name="trash-2" size={14} color={Colors.status.error} style={{ marginLeft: 4 }} />
                      </Pressable>
                    )}
                  </View>

                  {item.status === "REJECTED" && item.rejectionReason && (
                    <View style={styles.rejectPanel}>
                      <ThemedText type="caption" style={{ color: Colors.status.error }}>Note: {item.rejectionReason}</ThemedText>
                    </View>
                  )}
                </Pressable>
              </Animated.View>
            );
          }}
          ListEmptyComponent={<EmptyState title="No active passes" subtitle="Your travel history will appear here." icon="map" />}
        />
      )}

      {activeSegment === "extensions" && (
        <FlatList
          data={extensions}
          keyExtractor={(item) => item.extensionId}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) => {
            const statusColor = item.status === "APPROVED"
              ? Colors.status.success
              : item.status === "REJECTED"
                ? Colors.status.error
                : Colors.status.warning;

            return (
              <Animated.View entering={FadeInRight.delay(index * 40)} style={[styles.passCard, { backgroundColor: theme.backgroundSecondary }]}>
                <View style={styles.cardHeader}>
                  <View>
                    <ThemedText style={styles.destText}>{item.extensionId}</ThemedText>
                    <ThemedText type="caption" secondary>Pass: {item.gatePassId}</ThemedText>
                  </View>
                  <View style={[styles.statusBadge, { borderColor: `${statusColor}66` }]}>
                    <ThemedText style={{ color: statusColor, fontSize: 10, fontWeight: "700" }}>{item.status}</ThemedText>
                  </View>
                </View>

                <View style={styles.reasonBox}>
                  <ThemedText type="caption" secondary>
                    Current: {new Date(item.currentExpectedReturnTime).toLocaleString()}
                  </ThemedText>
                  <ThemedText type="caption" secondary>
                    Requested: {new Date(item.requestedReturnTime).toLocaleString()}
                  </ThemedText>
                  <ThemedText style={{ marginTop: 6, fontWeight: "600" }}>
                    {item.reason}
                  </ThemedText>
                  {item.rejectionReason ? (
                    <ThemedText type="caption" style={{ color: Colors.status.error, marginTop: 6 }}>
                      Rejection: {item.rejectionReason}
                    </ThemedText>
                  ) : null}
                </View>
              </Animated.View>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title="No Extension Requests"
              subtitle="Request extra return time from the Passes tab when needed."
              icon="clock"
            />
          }
        />
      )}

      {activeSegment === "showQr" && (
        <View style={styles.qrSection}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.passPicker}>
            {approvedPasses.map((p) => (
              <Pressable
                key={p.gatePassId}
                style={[styles.passChip, selectedPassId === p.gatePassId && { backgroundColor: Colors.primary.main }]}
                onPress={() => setSelectedPassId(p.gatePassId)}
              >
                <ThemedText style={[styles.chipText, selectedPassId === p.gatePassId && { color: "#fff" }]}>
                  {p.destination.split(' ')[0]}...
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>

          {activePass ? (
            <Animated.View entering={FadeInDown} style={styles.qrCenter}>
              <View style={styles.stageToggle}>
                <Pressable
                  onPress={() => setStage("EXIT")}
                  style={[styles.toggleBtn, stage === "EXIT" && styles.toggleBtnActive]}
                >
                  <ThemedText style={[styles.toggleText, stage === "EXIT" && { color: "#fff" }]}>Exit</ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => setStage("CAMPUS_ENTRY")}
                  style={[styles.toggleBtn, stage === "CAMPUS_ENTRY" && styles.toggleBtnActive]}
                >
                  <ThemedText style={[styles.toggleText, stage === "CAMPUS_ENTRY" && { color: "#fff" }]}>Campus</ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => setStage("HOSTEL_ENTRY")}
                  style={[styles.toggleBtn, stage === "HOSTEL_ENTRY" && styles.toggleBtnActive]}
                >
                  <ThemedText style={[styles.toggleText, stage === "HOSTEL_ENTRY" && { color: "#fff" }]}>Hostel</ThemedText>
                </Pressable>
              </View>

              {!token ? (
                <View style={styles.emptyQr}>
                  <Feather name="lock" size={48} color={theme.textSecondary} />
                  <ThemedText secondary style={{ marginTop: 12 }}>Token Required</ThemedText>
                  <Button onPress={refreshQrToken} style={{ marginTop: 20 }}>Generate Token</Button>
                </View>
              ) : (
                <View style={styles.qrContainer}>
                  <View style={styles.timerWrap}>
                    <ThemedText type="h3" style={{ color: remainingSeconds < 10 ? Colors.status.error : Colors.primary.main }}>
                      {remainingSeconds}s
                    </ThemedText>
                    <ThemedText type="caption" secondary>Security Token TTL</ThemedText>
                  </View>

                  <Animated.View style={[styles.qrFrame, animatedQrStyle, { borderColor: Colors.primary.main + '40' }]}>
                    <Image
                      source={{ uri: qrImageUri || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(token)}` }}
                      style={styles.qrImage}
                      contentFit="contain"
                    />
                    <View style={styles.qrCornerTL} />
                    <View style={styles.qrCornerTR} />
                    <View style={styles.qrCornerBL} />
                    <View style={styles.qrCornerBR} />
                  </Animated.View>

                  <ThemedText type="caption" secondary style={styles.qrHint}>
                    Hold device steady for the gatekeeper to scan
                  </ThemedText>

                  <View style={styles.qrActions}>
                    <Button variant="outline" onPress={refreshQrToken} style={styles.qrSmallBtn}>
                      <Feather name="refresh-cw" size={14} /> Refresh
                    </Button>
                    <Button variant="outline" onPress={downloadGatePassPdf} style={styles.qrSmallBtn}>
                      <Feather name="download" size={14} /> PDF
                    </Button>
                  </View>
                </View>
              )}
            </Animated.View>
          ) : (
            <EmptyState title="Access Required" subtitle="You need an approved pass to generate a QR entry token." icon="key" />
          )}
        </View>
      )}

      {showDatePicker && Platform.OS !== "web" && (
        <DateTimePicker
          value={expectedReturnTime}
          mode="datetime"
          display="default"
          minimumDate={new Date()}
          onChange={handleDateChange}
        />
      )}

      <Modal
        visible={showExtensionModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowExtensionModal(false)}
      >
        <Pressable style={styles.webModalOverlay} onPress={() => setShowExtensionModal(false)}>
          <Pressable style={[styles.webModalCard, { backgroundColor: theme.backgroundSecondary }]} onPress={(e) => e.stopPropagation()}>
            <ThemedText type="h3" style={{ marginBottom: 10 }}>Request Extension</ThemedText>
            <ThemedText type="caption" secondary style={{ marginBottom: 12 }}>
              Ask admin to extend your gate pass return deadline.
            </ThemedText>

            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>New Return Time</ThemedText>
            {Platform.OS === "web" ? (
              <TextInput
                style={[styles.webDateInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6", marginBottom: 12 }]}
                value={extensionRequestedTime.toISOString().slice(0, 16).replace("T", " ")}
                onChangeText={(value) => {
                  const parsed = new Date(value);
                  if (!Number.isNaN(parsed.getTime())) {
                    setExtensionRequestedTime(parsed);
                  }
                }}
                placeholder="YYYY-MM-DD HH:MM"
              />
            ) : (
              <Pressable style={[styles.dateBtn, { backgroundColor: isDark ? "#1f2937" : "#f3f4f6", marginBottom: 12 }]} onPress={() => setShowExtensionDatePicker(true)}>
                <Feather name="calendar" size={18} color={Colors.primary.main} />
                <ThemedText>{extensionRequestedTime.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</ThemedText>
              </Pressable>
            )}

            <ThemedText type="bodySmall" secondary style={styles.inputLabel}>Reason</ThemedText>
            <TextInput
              style={[styles.textInput, { color: theme.text, backgroundColor: isDark ? "#1f2937" : "#f3f4f6" }]}
              placeholder="Why do you need extra time?"
              placeholderTextColor={theme.textSecondary}
              value={extensionReason}
              onChangeText={setExtensionReason}
              multiline
            />

            <View style={[styles.cardActions, { marginTop: 16 }]}> 
              <Button style={styles.cardBtn} variant="outline" onPress={() => setShowExtensionModal(false)}>
                Cancel
              </Button>
              <Button style={styles.cardBtn} variant="primary" onPress={submitExtensionRequest}>
                Submit
              </Button>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {showExtensionDatePicker && Platform.OS !== "web" && (
        <DateTimePicker
          value={extensionRequestedTime}
          mode="datetime"
          display="default"
          minimumDate={new Date()}
          onChange={(_, date) => {
            if (date) setExtensionRequestedTime(date);
            setShowExtensionDatePicker(false);
          }}
        />
      )}

      {/* Web date/time picker (No longer needed since we use inline version) */}
      {/* Keeping space for other modals if needed */}

      <LoadingOverlay visible={loading && activeSegment !== "apply"} message="Processing..." />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.lg },
  screenTitle: { fontWeight: '800', letterSpacing: -0.5 },
  refreshBtn: { padding: 8 },
  navBar: { flexDirection: 'row', borderRadius: BorderRadius.xl, padding: 4, marginBottom: Spacing.xl },
  navItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44, borderRadius: BorderRadius.lg, gap: 8 },
  navItemActive: { backgroundColor: Colors.primary.main, ...Shadows.sm },
  navTextActive: { color: '#fff', fontWeight: '700', fontSize: 13 },
  lockBanner: { borderRadius: BorderRadius.lg, marginBottom: Spacing.lg, overflow: 'hidden', ...Shadows.sm },
  lockGradient: { flexDirection: 'row', alignItems: 'center', padding: Spacing.md, gap: Spacing.sm },
  lockTextWrap: { flex: 1 },
  lockTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  lockSub: { color: 'rgba(255,255,255,0.8)', fontSize: 11 },
  scrollContent: { paddingBottom: 100 },
  formCard: { gap: Spacing.md },
  inputLabel: { fontWeight: '700', marginLeft: 4 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  catItem: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: 'transparent', backgroundColor: 'rgba(0,0,0,0.03)', alignItems: 'center', gap: 6, minWidth: 80 },
  catLabel: { fontSize: 10, fontWeight: '600' },
  textInput: { minHeight: 48, borderRadius: BorderRadius.md, paddingHorizontal: 16, fontSize: 14 },
  dateBtn: { height: 48, borderRadius: BorderRadius.md, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  submitBtn: { marginTop: Spacing.lg, height: 54, borderRadius: BorderRadius.xl },
  listContent: { paddingBottom: 100, gap: Spacing.sm },
  passCard: { padding: Spacing.lg, borderRadius: BorderRadius.xl, ...Shadows.card },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  passHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  passIcon: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  passInfo: { flex: 1 },
  destText: { fontWeight: '700', fontSize: 15 },
  statusBadge: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  reasonBox: { padding: 12, borderRadius: BorderRadius.md, backgroundColor: 'rgba(0,0,0,0.02)', borderLeftWidth: 4, borderLeftColor: Colors.primary.main, marginBottom: 8 },
  passFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.md, borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.05)', paddingTop: Spacing.md },
  footerItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  activeActionsWrap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  qrAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  qrActionText: { color: Colors.primary.main, fontWeight: '700', fontSize: 12 },
  rejectPanel: { marginTop: 8, padding: 8, backgroundColor: 'rgba(239, 68, 68, 0.05)', borderRadius: 6 },
  qrSection: { flex: 1 },
  passPicker: { maxHeight: 50, marginBottom: Spacing.lg },
  passChip: { height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.05)', justifyContent: 'center', marginRight: 8 },
  chipText: { fontSize: 12, fontWeight: '600' },
  qrCenter: { flex: 1, alignItems: 'center' },
  stageToggle: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.05)', borderRadius: 25, padding: 4, width: '80%', marginBottom: 30 },
  toggleBtn: { flex: 1, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  toggleBtnActive: { backgroundColor: Colors.primary.main, ...Shadows.sm },
  toggleText: { fontWeight: '700', fontSize: 13 },
  emptyQr: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  qrContainer: { alignItems: 'center', width: '100%' },
  timerWrap: { alignItems: 'center', marginBottom: 20 },
  qrFrame: { width: 260, height: 260, padding: 20, backgroundColor: '#fff', borderRadius: 24, borderWidth: 4, ...Shadows.md, position: 'relative' },
  qrImage: { width: '100%', height: '100%' },
  qrCornerTL: { position: 'absolute', top: -4, left: -4, width: 40, height: 40, borderTopWidth: 6, borderLeftWidth: 6, borderColor: Colors.primary.main, borderTopLeftRadius: 24 },
  qrCornerTR: { position: 'absolute', top: -4, right: -4, width: 40, height: 40, borderTopWidth: 6, borderRightWidth: 6, borderColor: Colors.primary.main, borderTopRightRadius: 24 },
  qrCornerBL: { position: 'absolute', bottom: -4, left: -4, width: 40, height: 40, borderBottomWidth: 6, borderLeftWidth: 6, borderColor: Colors.primary.main, borderBottomLeftRadius: 24 },
  qrCornerBR: { position: 'absolute', bottom: -4, right: -4, width: 40, height: 40, borderBottomWidth: 6, borderRightWidth: 6, borderColor: Colors.primary.main, borderBottomRightRadius: 24 },
  qrHint: { marginTop: 30, textAlign: 'center', maxWidth: '70%' },
  qrActions: { flexDirection: 'row', gap: 12, marginTop: 40, width: '90%' },
  qrSmallBtn: { flex: 1, height: 50, borderRadius: 16 },
  cardActions: { flexDirection: 'row', gap: 10 },
  cardBtn: { flex: 1, height: 46 },
  // Web date picker UI
  webDateRow: { flexDirection: 'row', gap: 10, width: '100%' },
  webDateInput: { height: 48, borderRadius: BorderRadius.md, paddingHorizontal: 16, fontSize: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.05)' },
  webModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  webModalCard: { width: '100%', maxWidth: 400, borderRadius: BorderRadius.xl, padding: Spacing.xl, ...Shadows.md },
  webModalBtn: { flex: 1, height: 46, borderRadius: BorderRadius.md, justifyContent: 'center', alignItems: 'center' },
});
