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
