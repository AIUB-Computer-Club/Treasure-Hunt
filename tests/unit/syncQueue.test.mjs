import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadQueue,
  saveQueue,
  enqueueScan,
  markSynced,
  flushQueue,
} from "../../frontend/src/core/syncQueue.js";

// Mock localStorage for headless test environment
let storageMock = {};
global.localStorage = {
  getItem: vi.fn(key => storageMock[key] || null),
  setItem: vi.fn((key, value) => { storageMock[key] = String(value); }),
  clear: vi.fn(() => { storageMock = {}; }),
  removeItem: vi.fn(key => { delete storageMock[key]; }),
};

describe("Offline Sync Queue Manager", () => {
  beforeEach(() => {
    storageMock = {};
    vi.clearAllMocks();
  });

  it("enqueues a scan and saves it as unsynced in storage", () => {
    const scan = {
      id: "SCAN-001",
      teamId: "THT-001",
      stageId: 1,
      token: "TOKEN12345",
      points: 10,
    };

    const queue = enqueueScan(scan);
    expect(queue).toHaveLength(1);
    expect(queue[0].id).toBe("SCAN-001");
    expect(queue[0].synced).toBe(false);

    // Re-loading from storage verifies persistence
    const reloaded = loadQueue();
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0].id).toBe("SCAN-001");
  });

  it("marks scans as synced upon successful server confirmation", () => {
    const scan1 = { id: "SCAN-001", teamId: "THT-001", stageId: 1 };
    const scan2 = { id: "SCAN-002", teamId: "THT-001", stageId: 2 };
    enqueueScan(scan1);
    enqueueScan(scan2);

    const updated = markSynced(["SCAN-001"]);
    const s1 = updated.find(s => s.id === "SCAN-001");
    const s2 = updated.find(s => s.id === "SCAN-002");

    expect(s1.synced).toBe(true);
    expect(s2.synced).toBe(false);
  });

  it("flushes queue when network request succeeds", async () => {
    enqueueScan({ id: "SCAN-101", teamId: "THT-001", stageId: 1 });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, syncedIds: ["SCAN-101"] }),
    });

    const result = await flushQueue("/api/sync.php", mockFetch);
    expect(result.success).toBe(true);
    expect(result.count).toBe(1);

    const queue = loadQueue();
    expect(queue[0].synced).toBe(true);
  });

  it("preserves scans safely in queue if network fails or server is offline", async () => {
    enqueueScan({ id: "SCAN-102", teamId: "THT-001", stageId: 2 });

    const mockFetch = vi.fn().mockRejectedValue(new Error("Network Error: Offline"));

    const result = await flushQueue("/api/sync.php", mockFetch);
    expect(result.success).toBe(false);
    expect(result.count).toBe(0);

    // Record MUST remain in queue and unsynced
    const queue = loadQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].synced).toBe(false);
  });
});
