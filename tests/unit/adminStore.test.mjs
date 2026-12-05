import { describe, it, expect } from "vitest";
import {
  createDefaultMissions,
  addCustomMission,
  autoCreateMissions,
  initialRiddleBank,
  checkRiddleSharing,
  autoDistributeRiddles,
  computeAllocationFingerprint,
  seedStore,
} from "../../frontend/src/core/adminStore.js";

describe("Admin Store, Multi-Event & Dynamic Missions", () => {
  it("creates custom missions and rejects duplicate names case-insensitively", () => {
    const base = createDefaultMissions(2);
    const res1 = addCustomMission(base, "Library Hunt");
    expect(res1.ok).toBe(true);
    expect(res1.missions).toHaveLength(3);

    const dup = addCustomMission(res1.missions, "  library hunt ");
    expect(dup.ok).toBe(false);
    expect(dup.message).toContain("Duplicate");
  });

  it("auto-creates missions in 'Mission n' format and skips existing numbers", () => {
    const base = [
      { id: 1, name: "Mission 1", order: 1 },
      { id: 2, name: "Custom Spot", order: 2 },
      { id: 3, name: "Mission 3", order: 3 },
    ];
    const res = autoCreateMissions(base, 2);
    expect(res.created.map((m) => m.name)).toEqual(["Mission 2", "Mission 4"]);
    expect(res.missions).toHaveLength(5);
  });

  it("detects when a riddle is shared across multiple teams", () => {
    const allocations = {
      "THT-001": { 2: "RID-201" },
      "THT-002": { 2: "RID-201" },
      "THT-003": { 2: "RID-202" },
    };

    const check = checkRiddleSharing(allocations, "THT-002", 2, "RID-201");
    expect(check.isShared).toBe(true);
    expect(check.sharedWith).toContain("THT-001");
    expect(check.sharedWith).not.toContain("THT-003");
  });

  it("auto-distributes unique riddles across dynamic missions", () => {
    const teams = [{ id: "THT-001" }, { id: "THT-002" }, { id: "THT-003" }];
    const missions = createDefaultMissions(3);
    const allocated = autoDistributeRiddles(teams, initialRiddleBank, missions);

    expect(Object.keys(allocated)).toHaveLength(3);
    expect(allocated["THT-001"][1]).toBeDefined();
    expect(allocated["THT-001"][3]).toBeDefined();
    expect(allocated["THT-001"][4]).toBeUndefined();
    expect(allocated["THT-001"][1]).not.toBe(allocated["THT-002"][1]);
  });

  it("computes allocation fingerprint for stale QR detection and seeds multi-event store", () => {
    const store = seedStore();
    expect(store.events).toHaveLength(1);
    expect(store.activeEventId).toBe("EVT-JARVIS-5");

    const ev = store.events[0];
    const fp1 = computeAllocationFingerprint("THT-001", ev.missions, ev.allocations, ev.riddleBank);
    const modifiedAllocs = { ...ev.allocations, "THT-001": { ...ev.allocations["THT-001"], 1: "RID-102" } };
    const fp2 = computeAllocationFingerprint("THT-001", ev.missions, modifiedAllocs, ev.riddleBank);
    expect(fp1).not.toBe(fp2);
  });
});
