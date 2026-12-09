import { describe, it, expect } from "vitest";
import {
  stagesFor,
  nextStageFor,
  scoreFor,
  processScan,
} from "../../frontend/src/core/stateMachine.js";
import { tokenFor, sharedTokenFor, createChainedPayload, encryptRiddleWithToken } from "../../frontend/src/core/crypto.js";

describe("Core State Machine Engine (Pure QR + Shared Final QR)", () => {
  const sampleStages = [
    { id: 1, name: "Mission 1" },
    { id: 2, name: "Mission 2" },
    { id: 3, name: "Mission 3" },
  ];

  it("filters exclusive stages correctly per team", () => {
    const stagesWithExclusive = [
      ...sampleStages,
      { id: 4, name: "Mission 4 (Exclusive)", teamId: "THT-001" },
    ];
    const team1 = { id: "THT-001", completed: [] };
    const team2 = { id: "THT-002", completed: [] };

    expect(stagesFor(stagesWithExclusive, team1).map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(stagesFor(stagesWithExclusive, team2).map((s) => s.id)).toEqual([1, 2, 3]);
  });

  it("identifies the next required mission sequentially", () => {
    const team = { id: "THT-001", completed: [1] };
    expect(nextStageFor(sampleStages, team)?.id).toBe(2);
  });

  it("calculates total score (1 point per solved mission) minus penalties", () => {
    const team = { id: "THT-001", completed: [1, 2, 3] };
    const penalties = { "THT-001": 1 };
    expect(scoreFor(team, sampleStages, penalties)).toBe(2);
  });

  it("scanning Mission 1 per-team QR completes Mission 1 and unlocks Mission 2 riddle", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
      riddleOverrides: {},
    };
    const token1 = tokenFor(team, sampleStages[0]);
    const payload1 = createChainedPayload({
      teamId: team.id,
      stageId: 1,
      token: token1,
      nextRiddle: "Mission 2 Riddle Text",
    });

    const result = processScan({
      rawInput: payload1,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(true);
    expect(result.updatedTeam.completed).toEqual([1]);
    expect(result.updatedTeam.riddleOverrides[2]).toBe("Mission 2 Riddle Text");
    expect(result.scanRecord.points).toBe(1);
    expect(result.allDone).toBe(false);
  });

  it("decrypts preloaded encrypted Bangla riddle offline using compact QR token", () => {
    const token1 = tokenFor({ id: "THT-001", secret: "SEC001" }, sampleStages[0]);
    const banglaClue = "তিনটি ক্ষুদ্রতম স্বাভাবিক সংখ্যার রহস্য সমাধান করো।";
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
      encryptedRiddles: {
        2: encryptRiddleWithToken(banglaClue, token1, "THT-001", 2),
      },
    };
    const compactQr = createChainedPayload({ teamId: "THT-001", stageId: 1, token: token1 });
    const result = processScan({
      rawInput: compactQr,
      team,
      stages: sampleStages,
      allTeams: [team],
    });
    expect(result.ok).toBe(true);
    expect(result.updatedTeam.riddleOverrides[2]).toBe(banglaClue);
  });

  it("rejects scanning the shared Final Treasure QR while still on Mission 1", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
    };
    const sharedPayload = createChainedPayload({
      teamId: "ALL",
      stageId: 3,
      token: sharedTokenFor(sampleStages[2]),
      nextRiddle: "",
    });

    const result = processScan({
      rawInput: sharedPayload,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("not your next checkpoint");
  });

  it("scanning shared Final Treasure QR when on Mission 3 completes the hunt", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [1, 2],
      riddleOverrides: { 3: "Final Riddle" },
    };
    const sharedPayload = createChainedPayload({
      teamId: "ALL",
      stageId: 3,
      token: sharedTokenFor(sampleStages[2]),
      nextRiddle: "",
    });

    const result = processScan({
      rawInput: sharedPayload,
      team,
      stages: sampleStages,
      allTeams: [team],
      now: 1700000123,
    });

    expect(result.ok).toBe(true);
    expect(result.updatedTeam.completed).toEqual([1, 2, 3]);
    expect(result.updatedTeam.finishedAt).toBe(1700000123);
    expect(result.allDone).toBe(true);
  });
});
