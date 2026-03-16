import { Platform } from "react-native";
import Constants from "expo-constants";

const PRODUCTION_API_BASE_URL = "https://hostel-management-4el0.onrender.com";
const WEB_DEVELOPMENT_API_BASE_URL = "http://localhost:5001";
const NATIVE_ANDROID_EMULATOR_API_BASE_URL = "http://10.0.2.2:5001";
const LOCALHOST_URL_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i;

const isDevelopmentRuntime = (() => {
  if (typeof __DEV__ !== "undefined") {
    return __DEV__;
  }
  return process.env.NODE_ENV !== "production";
})();

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/$/, "");
}

function getEnvApiBaseUrl(): string | null {
  const envValue = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!envValue || !envValue.trim()) {
    return null;
  }
  return normalizeBaseUrl(envValue);
}

function getNativeLanApiBaseUrl(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any)?.manifest2?.extra?.expoClient?.hostUri ||
    (Constants as any)?.manifest?.debuggerHost;

  if (!hostUri || typeof hostUri !== "string") {
    return null;
  }

  const host = hostUri.split(":")[0]?.trim();
  if (!host) {
    return null;
  }

  return `http://${host}:5001`;
}

function resolveApiBaseUrl(): string {
  const envBaseUrl = getEnvApiBaseUrl();
  if (envBaseUrl) {
    return envBaseUrl;
  }

  if (!isDevelopmentRuntime) {
    return normalizeBaseUrl(PRODUCTION_API_BASE_URL);
  }

  if (Platform.OS === "web") {
    return normalizeBaseUrl(WEB_DEVELOPMENT_API_BASE_URL);
  }

  const lanBaseUrl = getNativeLanApiBaseUrl();
  if (lanBaseUrl) {
    return normalizeBaseUrl(lanBaseUrl);
  }

  if (Platform.OS === "android") {
    return normalizeBaseUrl(NATIVE_ANDROID_EMULATOR_API_BASE_URL);
  }

  return normalizeBaseUrl(PRODUCTION_API_BASE_URL);
}

let warnedUnsafeProductionApiBase = false;

function warnIfUnsafeProductionBase(apiBaseUrl: string): void {
  if (isDevelopmentRuntime || warnedUnsafeProductionApiBase) {
    return;
  }

  if (LOCALHOST_URL_PATTERN.test(apiBaseUrl)) {
    warnedUnsafeProductionApiBase = true;
    console.warn("[api] Production runtime is configured to use a localhost API base URL. This is unsafe and likely unreachable.");
  }
}

export const API_BASE_URL = resolveApiBaseUrl();

warnIfUnsafeProductionBase(API_BASE_URL);

export const buildApiUrl = (route: string): string => {
  let normalizedRoute = route.startsWith("/") ? route.slice(1) : route;

  if (normalizedRoute.startsWith("api/")) {
    normalizedRoute = normalizedRoute.slice(4);
  }

  return `${API_BASE_URL}/api/${normalizedRoute}`;
};