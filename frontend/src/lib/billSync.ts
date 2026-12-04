"use client";

import { useSyncExternalStore } from "react";
import type { BillAuditResponse } from "@/types/grid";

export interface SyncedBillRecord {
  audit: BillAuditResponse;
  syncedAt: string;
}

const SYNCED_BILL_KEY = "echogrid_synced_bill_v1";
const SYNCED_BILL_EVENT = "echogrid:bill-synced";

let cachedRaw: string | null = null;
let cachedParsed: SyncedBillRecord | null = null;

function subscribeSyncedBill(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SYNCED_BILL_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(SYNCED_BILL_EVENT, callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(SYNCED_BILL_EVENT, callback);
  };
}

function getSyncedBillSnapshot(): SyncedBillRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SYNCED_BILL_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = null;
      return null;
    }
    const parsed = JSON.parse(raw) as SyncedBillRecord;
    if (parsed && parsed.audit && typeof parsed.audit.utility_provider === "string") {
      cachedParsed = parsed;
      return cachedParsed;
    }
    cachedParsed = null;
    return null;
  } catch {
    cachedRaw = null;
    cachedParsed = null;
    return null;
  }
}

function getSyncedBillServerSnapshot(): SyncedBillRecord | null {
  return null;
}

export function saveSyncedBill(audit: BillAuditResponse): SyncedBillRecord {
  const record: SyncedBillRecord = {
    audit,
    syncedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      const serialized = JSON.stringify(record);
      window.localStorage.setItem(SYNCED_BILL_KEY, serialized);
      cachedRaw = serialized;
      cachedParsed = record;
    } catch {
      // Ignore storage quota or private-mode errors
    }
    window.dispatchEvent(new Event(SYNCED_BILL_EVENT));
  }
  return record;
}

export function clearSyncedBill(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(SYNCED_BILL_KEY);
      cachedRaw = null;
      cachedParsed = null;
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event(SYNCED_BILL_EVENT));
  }
}

export function useSyncedBill(): SyncedBillRecord | null {
  return useSyncExternalStore(
    subscribeSyncedBill,
    getSyncedBillSnapshot,
    getSyncedBillServerSnapshot
  );
}

export interface ParsedBillIdentity {
  displayName: string;
  locationDetail: string | null;
  fullName: string;
  isFromBill: boolean;
}

const DEFAULT_HOUSE_NAMES = new Set([
  "house 14-a",
  "house 14-a (solar villa)",
  "plaza shop 4-b",
  "plaza shop 4-b (workshop)",
]);

export function parseConsumerName(raw?: string | null): {
  displayName: string;
  locationDetail: string | null;
} | null {
  const cleaned = (raw || "").trim();
  if (!cleaned) return null;
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const primary = parenMatch[1].trim();
    const detail = parenMatch[2].trim();
    if (primary) {
      return { displayName: primary, locationDetail: detail || null };
    }
  }
  return { displayName: cleaned, locationDetail: null };
}

export function resolveHouseIdentity(
  nodeId: "house_a" | "house_b",
  syncedBill: SyncedBillRecord | null,
  fallbackHouseName?: string | null
): ParsedBillIdentity {
  const isHouseA = nodeId === "house_a";
  const audit = syncedBill?.audit;
  const billTargetsNode =
    audit != null &&
    ((audit.target_house === "house_b" ||
      (audit.role === "CONSUMER" && (audit.exported_solar_kwh ?? 0) <= 0))
      ? nodeId === "house_b"
      : nodeId === "house_a");

  if (billTargetsNode && audit?.consumer_name?.trim()) {
    const parsed = parseConsumerName(audit.consumer_name);
    if (parsed) {
      return {
        displayName: parsed.displayName,
        locationDetail: parsed.locationDetail,
        fullName: audit.consumer_name.trim(),
        isFromBill: true,
      };
    }
  }

  const fbTrimmed = (fallbackHouseName || "").trim();
  if (fbTrimmed && !DEFAULT_HOUSE_NAMES.has(fbTrimmed.toLowerCase())) {
    const parsed = parseConsumerName(fbTrimmed);
    if (parsed) {
      return {
        displayName: parsed.displayName,
        locationDetail: parsed.locationDetail,
        fullName: fbTrimmed,
        isFromBill: true,
      };
    }
  }

  return {
    displayName: isHouseA ? "House 14-A" : "Plaza Shop 4-B",
    locationDetail: isHouseA ? "Solar Villa" : "Workshop",
    fullName: isHouseA ? "House 14-A (Solar Villa)" : "Plaza Shop 4-B (Workshop)",
    isFromBill: false,
  };
}
