import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Dimensions, Platform, ScrollView, StyleSheet, TextInput, View, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn, FadeInDown, SlideInUp, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { LoadingOverlay } from "@/components/LoadingOverlay";
import { gateApiRequest } from "@/lib/gate-api";
import { BorderRadius, Colors, Shadows, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

const { width } = Dimensions.get("window");

type ScanResponse = {
  gatePass?: {
    reason?: string;
    expectedReturnTime?: string;
  };
};

export default function GatekeeperScanScreen() {
  const { theme, isDark } = useTheme();
  const [token, setToken] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [scanMode, setScanMode] = useState<"exit" | "campus" | "hostel">("campus");
  const [lastScanState, setLastScanState] = useState<"IDLE" | "SUCCESS" | "ERROR">("IDLE");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [inputMode, setInputMode] = useState<"camera" | "manual">(Platform.OS === "web" ? "manual" : "camera");
  const [cameraActive, setCameraActive] = useState(true);

  const [permission, requestPermission] = useCameraPermissions();
  const lastScannedRef = useRef<string>("");
  const scanCooldownRef = useRef<boolean>(false);

  const scanScale = useSharedValue(1);

  const fetchCurrentCoordinates = useCallback(async (showAlertOnError = true) => {
    if (Platform.OS === "web") {
      if (showAlertOnError) {
        Alert.alert("Location Needed", "On web, please enter latitude and longitude manually for hostel entry.");
      }
      return null;
    }

    try {
      setGettingLocation(true);
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        if (showAlertOnError) {
          Alert.alert("Permission Required", "Location permission is required for hostel entry verification.");
        }
        return null;
      }

      const currentPosition = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const nextLatitude = currentPosition.coords.latitude;
      const nextLongitude = currentPosition.coords.longitude;

      setLatitude(String(nextLatitude));
      setLongitude(String(nextLongitude));

      return { latitude: nextLatitude, longitude: nextLongitude };
    } catch {
      if (showAlertOnError) {
        Alert.alert("Location Error", "Unable to fetch current location. Please try again or enter coordinates manually.");
      }
      return null;
    } finally {
      setGettingLocation(false);
    }
  }, []);

  useEffect(() => {
    if (scanMode !== "hostel") {
      return;
    }

    if (latitude.trim() && longitude.trim()) {
      return;
    }

    void fetchCurrentCoordinates(false);
  }, [fetchCurrentCoordinates, latitude, longitude, scanMode]);

  const runScan = useCallback(async (mode: "exit" | "campus" | "hostel", scannedToken?: string) => {
    const tokenToUse = scannedToken || token.trim();
    if (!tokenToUse) {
      Alert.alert("Input Required", "Please scan or paste the student's signed QR token.");
      return;
    }

    setLoading(true);
    setLastScanState("IDLE");

    try {
      const payload: { token: string; latitude?: number; longitude?: number } = {
        token: tokenToUse,
      };

      let resolvedLatitude = latitude.trim() ? Number(latitude.trim()) : NaN;
      let resolvedLongitude = longitude.trim() ? Number(longitude.trim()) : NaN;

      if (mode === "hostel") {
        if (Number.isNaN(resolvedLatitude) || Number.isNaN(resolvedLongitude)) {
          const coords = await fetchCurrentCoordinates(false);
          if (coords) {
            resolvedLatitude = coords.latitude;
            resolvedLongitude = coords.longitude;
          }
        }

        if (Number.isNaN(resolvedLatitude) || Number.isNaN(resolvedLongitude)) {
          throw new Error("Latitude and longitude are required for hostel entry. Please allow location permission or enter coordinates manually.");
        }
      }

      if (!Number.isNaN(resolvedLatitude)) payload.latitude = resolvedLatitude;
      if (!Number.isNaN(resolvedLongitude)) payload.longitude = resolvedLongitude;

      let endpoint = "/gate/scan/campus-entry";
      if (mode === "exit") endpoint = "/gate/scan/exit";
      else if (mode === "hostel") endpoint = "/gate/scan/hostel-entry";

      const response = await gateApiRequest("POST", endpoint, payload);
      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "Verification failed");

      setScanResult(data);
      setToken("");
      lastScannedRef.current = "";
      setLastScanState("SUCCESS");
      setErrorMessage(null);
      scanScale.value = withSpring(1.05, {}, () => {
        scanScale.value = withSpring(1);
      });
    } catch (error) {
      setLastScanState("ERROR");
      setErrorMessage(error instanceof Error ? error.message : "Unknown verification error");
      setScanResult(null);
    } finally {
      setLoading(false);
      // Re-enable camera scanning after cooldown
      setTimeout(() => {
        scanCooldownRef.current = false;
        setCameraActive(true);
      }, 3000);
    }
  }, [fetchCurrentCoordinates, latitude, longitude, token, scanScale]);

  const handleBarcodeScanned = useCallback(({ data }: { data: string }) => {
    // Prevent duplicate/rapid scans
    if (scanCooldownRef.current || loading) return;
    if (data === lastScannedRef.current) return;

    scanCooldownRef.current = true;
    lastScannedRef.current = data;
    setCameraActive(false);

    // Set the token and auto-verify
    setToken(data);
    void runScan(scanMode, data);
  }, [loading, runScan, scanMode]);

  const renderCameraScanner = () => {
    if (Platform.OS === "web") {
      return (
        <View style={styles.cameraFallback}>
          <Feather name="camera-off" size={40} color={theme.textSecondary} />
          <ThemedText secondary style={{ marginTop: 12, textAlign: "center" }}>
            Camera scanner not available on web.{"\n"}Use manual token input below.
          </ThemedText>
        </View>
      );
    }

    if (!permission) {
      return (
        <View style={styles.cameraFallback}>
          <LoadingOverlay visible message="Requesting camera..." />
        </View>
      );
    }

    if (!permission.granted) {
      return (
        <View style={styles.cameraFallback}>
          <Feather name="camera-off" size={40} color={theme.textSecondary} />
          <ThemedText secondary style={{ marginTop: 12, textAlign: "center" }}>
            Camera permission is required to scan QR codes.
          </ThemedText>
          <Button onPress={requestPermission} style={{ marginTop: 16 }} variant="primary">
            Grant Camera Access
          </Button>
        </View>
      );
    }

    return (
      <View style={styles.cameraContainer}>
        <CameraView
          style={styles.camera}
          facing="back"
          barcodeScannerSettings={{
            barcodeTypes: ["qr"],
          }}
          onBarcodeScanned={cameraActive && !loading ? handleBarcodeScanned : undefined}
        />
        <View style={styles.cameraOverlay}>
          <View style={styles.scanFrame}>
            <View style={styles.cornerTL} />
            <View style={styles.cornerTR} />
            <View style={styles.cornerBL} />
            <View style={styles.cornerBR} />
          </View>
        </View>
        <View style={styles.cameraBadge}>
          <Feather name="maximize" size={14} color="#fff" />
          <ThemedText style={styles.cameraBadgeText}>
            {cameraActive ? "Point at student's QR code" : "Processing..."}
          </ThemedText>
        </View>
      </View>
    );
  };

  return (
    <ThemedView style={styles.container}>
      <LinearGradient
        colors={isDark ? ["#111827", "#1f2937"] : ["#f9fafb", "#f3f4f6"]}
        style={StyleSheet.absoluteFill}
      />

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <ThemedText type="h2" style={styles.title}>Gate Sentry</ThemedText>
          <ThemedText type="caption" secondary>High-Security QR Verification</ThemedText>
        </View>

        <View style={styles.modeToggle}>
          <Pressable
            style={[styles.modeBtn, scanMode === "exit" && styles.modeBtnActive]}
            onPress={() => setScanMode("exit")}
          >
            <Feather name="log-out" size={20} color={scanMode === "exit" ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.modeText, scanMode === "exit" && { color: "#fff" }]}>Exit</ThemedText>
          </Pressable>
          <Pressable
            style={[styles.modeBtn, scanMode === "campus" && styles.modeBtnActive]}
            onPress={() => setScanMode("campus")}
          >
            <Feather name="navigation" size={20} color={scanMode === "campus" ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.modeText, scanMode === "campus" && { color: "#fff" }]}>Campus</ThemedText>
          </Pressable>
          <Pressable
            style={[styles.modeBtn, scanMode === "hostel" && styles.modeBtnActive]}
            onPress={() => setScanMode("hostel")}
          >
            <Feather name="home" size={20} color={scanMode === "hostel" ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.modeText, scanMode === "hostel" && { color: "#fff" }]}>Hostel</ThemedText>
          </Pressable>
        </View>

        {/* Input mode toggle */}
        <View style={styles.inputToggle}>
          <Pressable
            style={[styles.inputToggleBtn, inputMode === "camera" && styles.inputToggleBtnActive]}
            onPress={() => { setInputMode("camera"); setCameraActive(true); }}
          >
            <Feather name="camera" size={16} color={inputMode === "camera" ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.inputToggleText, inputMode === "camera" && { color: "#fff" }]}>Scan QR</ThemedText>
          </Pressable>
          <Pressable
            style={[styles.inputToggleBtn, inputMode === "manual" && styles.inputToggleBtnActive]}
            onPress={() => setInputMode("manual")}
          >
            <Feather name="edit-3" size={16} color={inputMode === "manual" ? "#fff" : theme.textSecondary} />
            <ThemedText style={[styles.inputToggleText, inputMode === "manual" && { color: "#fff" }]}>Paste Token</ThemedText>
          </Pressable>
        </View>

        {/* QR Camera Scanner */}
        {inputMode === "camera" && (
          <Animated.View entering={FadeInDown.delay(100)} style={styles.scannerCard}>
            {renderCameraScanner()}
          </Animated.View>
        )}

        {/* Manual Token Input (fallback) */}
        {inputMode === "manual" && (
          <Animated.View entering={FadeInDown.delay(100)} style={styles.consoleCard}>
            <View style={styles.tokenBox}>
              <ThemedText type="bodySmall" style={styles.label}>Entry Token Payload</ThemedText>
              <TextInput
                style={[styles.tokenInput, { color: theme.text, backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}
                placeholder="Paste scanned token here..."
                placeholderTextColor={theme.textSecondary}
                value={token}
                onChangeText={setToken}
                multiline
                numberOfLines={4}
              />
            </View>
          </Animated.View>
        )}

        {scanMode === "hostel" && (
          <Animated.View entering={SlideInUp} style={[styles.consoleCard, { marginTop: Spacing.md }]}>
            <ThemedText type="bodySmall" style={styles.label}>Location Coordinates (Required for Hostel Entry)</ThemedText>
            <Button
              onPress={() => void fetchCurrentCoordinates(true)}
              loading={gettingLocation}
              style={{ marginBottom: Spacing.md }}
              variant="outline"
            >
              <Feather name="map-pin" size={16} color={Colors.primary.main} />
              <ThemedText style={{ color: Colors.primary.main, marginLeft: 8, fontWeight: "700" }}>
                Use Current Location
              </ThemedText>
            </Button>
            <View style={styles.geoRow}>
              <View style={styles.geoInputWrap}>
                <TextInput
                  style={[styles.geoInput, { color: theme.text, backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}
                  placeholder="Latitude"
                  value={latitude}
                  onChangeText={setLatitude}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.geoInputWrap}>
                <TextInput
                  style={[styles.geoInput, { color: theme.text, backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }]}
                  placeholder="Longitude"
                  value={longitude}
                  onChangeText={setLongitude}
                  keyboardType="numeric"
                />
              </View>
            </View>
          </Animated.View>
        )}

        {/* Manual verify button (only for manual mode or when camera scanned but not auto-submitted) */}
        {(inputMode === "manual" || token) && (
          <Button
            onPress={() => runScan(scanMode)}
            loading={loading}
            fullWidth
            style={styles.verifyBtn}
            variant="primary"
          >
            <Feather name="shield" size={18} color="#fff" />
            <ThemedText style={styles.verifyBtnText}>Verify {scanMode.toUpperCase()} ENTRY</ThemedText>
          </Button>
        )}

        {lastScanState === "SUCCESS" && (
          <Animated.View entering={FadeIn.duration(400)} style={styles.resultCard}>
            <LinearGradient
              colors={["#059669", "#10b981"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.resultGradient}
            >
              <View style={styles.resultHeader}>
                <Feather name="check-circle" size={24} color="#fff" />
                <ThemedText style={styles.resultTitle}>ACCESS GRANTED</ThemedText>
              </View>
              <View style={styles.divider} />
              <View style={styles.resultBody}>
                <ThemedText style={styles.resultField}>Reason: {scanResult?.gatePass?.reason || "General Leave"}</ThemedText>
                <ThemedText style={styles.resultField}>
                  Exp. Return: {scanResult?.gatePass?.expectedReturnTime ? new Date(scanResult.gatePass.expectedReturnTime).toLocaleTimeString() : "N/A"}
                </ThemedText>
              </View>
            </LinearGradient>
          </Animated.View>
        )}

        {lastScanState === "ERROR" && (
          <Animated.View entering={FadeIn.duration(400)} style={styles.resultCard}>
            <LinearGradient
              colors={["#dc2626", "#ef4444"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.resultGradient}
            >
              <View style={styles.resultHeader}>
                <Feather name="x-circle" size={24} color="#fff" />
                <ThemedText style={styles.resultTitle}>ACCESS DENIED</ThemedText>
              </View>
              <View style={styles.divider} />
              <ThemedText style={styles.errorText}>{errorMessage || "Security threat or invalid state transition detected."}</ThemedText>
            </LinearGradient>
          </Animated.View>
        )}

        {/* Re-scan button after result */}
        {lastScanState !== "IDLE" && inputMode === "camera" && (
          <Button
            onPress={() => {
              setLastScanState("IDLE");
              setToken("");
              lastScannedRef.current = "";
              scanCooldownRef.current = false;
              setCameraActive(true);
            }}
            style={{ marginTop: Spacing.lg }}
            variant="outline"
            fullWidth
          >
            <Feather name="refresh-cw" size={16} color={Colors.primary.main} />
            <ThemedText style={{ color: Colors.primary.main, fontWeight: "700", marginLeft: 8 }}>Scan Next Student</ThemedText>
          </Button>
        )}
      </ScrollView>

      <LoadingOverlay visible={loading} message="Authenticating..." />
    </ThemedView>
  );
}

const SCAN_FRAME_SIZE = width * 0.6;

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: Spacing.lg, paddingBottom: 100 },
  header: { marginBottom: Spacing.xl },
  title: { fontWeight: '900', letterSpacing: -1 },
  modeToggle: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.05)', borderRadius: 16, padding: 6, marginBottom: Spacing.md },
  modeBtn: { flex: 1, height: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  modeBtnActive: { backgroundColor: Colors.primary.main, ...Shadows.sm },
  modeText: { fontWeight: '700', fontSize: 13 },
  inputToggle: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.03)', borderRadius: 12, padding: 4, marginBottom: Spacing.lg },
  inputToggleBtn: { flex: 1, height: 36, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  inputToggleBtnActive: { backgroundColor: Colors.primary.main, ...Shadows.sm },
  inputToggleText: { fontWeight: '600', fontSize: 12 },
  scannerCard: { borderRadius: BorderRadius.xl, overflow: 'hidden', backgroundColor: '#000', ...Shadows.md, marginBottom: Spacing.md },
  cameraContainer: { position: 'relative', height: width * 0.75, backgroundColor: '#000' },
  camera: { flex: 1 },
  cameraOverlay: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  scanFrame: { width: SCAN_FRAME_SIZE, height: SCAN_FRAME_SIZE, position: 'relative' },
  cornerTL: { position: 'absolute', top: 0, left: 0, width: 30, height: 30, borderTopWidth: 4, borderLeftWidth: 4, borderColor: Colors.primary.main, borderTopLeftRadius: 8 },
  cornerTR: { position: 'absolute', top: 0, right: 0, width: 30, height: 30, borderTopWidth: 4, borderRightWidth: 4, borderColor: Colors.primary.main, borderTopRightRadius: 8 },
  cornerBL: { position: 'absolute', bottom: 0, left: 0, width: 30, height: 30, borderBottomWidth: 4, borderLeftWidth: 4, borderColor: Colors.primary.main, borderBottomLeftRadius: 8 },
  cornerBR: { position: 'absolute', bottom: 0, right: 0, width: 30, height: 30, borderBottomWidth: 4, borderRightWidth: 4, borderColor: Colors.primary.main, borderBottomRightRadius: 8 },
  cameraBadge: { position: 'absolute', bottom: 16, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  cameraBadgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  cameraFallback: { height: 220, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg },
  consoleCard: { padding: Spacing.lg, borderRadius: BorderRadius.xl, backgroundColor: '#fff', ...Shadows.md },
  tokenBox: { marginBottom: Spacing.md },
  label: { fontWeight: '700', marginBottom: 8, marginLeft: 4 },
  tokenInput: { borderRadius: BorderRadius.md, padding: 12, minHeight: 100, textAlignVertical: 'top', fontSize: 13, borderStyle: 'dashed', borderWidth: 1, borderColor: Colors.light.border },
  geoRow: { flexDirection: 'row', gap: Spacing.sm },
  geoInputWrap: { flex: 1 },
  geoInput: { height: 48, borderRadius: BorderRadius.md, paddingHorizontal: 12, fontSize: 14 },
  verifyBtn: { height: 56, borderRadius: BorderRadius.lg, gap: 10, marginTop: Spacing.lg },
  verifyBtnText: { color: '#fff', fontWeight: '800', fontSize: 14, letterSpacing: 0.5 },
  resultCard: { marginTop: Spacing.xl, borderRadius: BorderRadius.xl, overflow: 'hidden', ...Shadows.md },
  resultGradient: { padding: Spacing.lg },
  resultHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  resultTitle: { color: '#fff', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 12 },
  resultBody: { gap: 4 },
  resultField: { color: '#fff', fontSize: 14, fontWeight: '600' },
  errorText: { color: '#fff', fontSize: 13, fontWeight: '700', opacity: 0.9 },
});
