import { describe, it, expect } from "vitest";
import {
  stagesFor,
  nextStageFor,
  scoreFor,
  processScan,
  processFinalAnswer,
} from "../../frontend/src/core/stateMachine.js";
import { tokenFor, hashAnswer, createChainedPayload } from "../../frontend/src/core/crypto.js";

describe("Core State Machine Engine", () => {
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

  it("scanning QR for Mission 2 completes Mission 1 and unlocks Mission 2 riddle", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
      riddleOverrides: {},
      answerHashes: {},
    };
    const token2 = tokenFor(team, sampleStages[1]);
    const payload2 = createChainedPayload({
      teamId: team.id,
      stageId: 2,
      token: token2,
      nextRiddle: "Mission 2 Riddle Text",
    });

    const result = processScan({
      rawInput: payload2,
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

  it("rejects out-of-order scan (e.g. scanning QR 3 while on Mission 1)", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
    };
    const token3 = tokenFor(team, sampleStages[2]);
    const payload3 = createChainedPayload({
      teamId: team.id,
      stageId: 3,
      token: token3,
    });

    const result = processScan({
      rawInput: payload3,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("not your next checkpoint");
  });

  it("validates final mission answer offline via hash and marks hunt complete", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [1, 2],
      riddleOverrides: { 3: "Final Riddle" },
      answerHashes: { 3: hashAnswer("JARVIS 5.0", "THT-001") },
    };

    const bad = processFinalAnswer({ answer: "WRONG", team, stages: sampleStages });
    expect(bad.ok).toBe(false);

    const good = processFinalAnswer({ answer: " jarvis 5.0 ", team, stages: sampleStages });
    expect(good.ok).toBe(true);
    expect(good.updatedTeam.completed).toEqual([1, 2, 3]);
    expect(good.allDone).toBe(true);
  });
});
