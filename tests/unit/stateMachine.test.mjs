import { describe, it, expect } from "vitest";
import {
  stagesFor,
  nextStageFor,
  scoreFor,
  processScan,
} from "../../frontend/src/core/stateMachine.js";
import { tokenFor, createChainedPayload } from "../../frontend/src/core/crypto.js";

describe("Core State Machine Engine", () => {
  const sampleStages = [
    { id: 1, name: "Stage 1", points: 10 },
    { id: 2, name: "Stage 2", points: 10 },
    { id: 3, name: "Stage 3", points: 15 },
    { id: 4, name: "Stage 4 (Exclusive for Team 1)", points: 20, teamId: "THT-001" },
    { id: 5, name: "Stage 5", points: 20 },
  ];

  it("filters exclusive stages correctly per team", () => {
    const team1 = { id: "THT-001", completed: [] };
    const team2 = { id: "THT-002", completed: [] };

    const stages1 = stagesFor(sampleStages, team1);
    const stages2 = stagesFor(sampleStages, team2);

    expect(stages1.map(s => s.id)).toEqual([1, 2, 3, 4, 5]);
    // Team 2 must NOT see stage 4 because it is exclusive to Team 1
    expect(stages2.map(s => s.id)).toEqual([1, 2, 3, 5]);
  });

  it("identifies the next required stage sequentially", () => {
    const team = { id: "THT-001", completed: [1, 2] };
    const next = nextStageFor(sampleStages, team);
    expect(next?.id).toBe(3);
  });

  it("accurately calculates total score (1 point per solved mission) minus penalties", () => {
    const team = { id: "THT-001", completed: [1, 2, 3] }; // 3 missions = 3 points
    const penalties = { "THT-001": 1 };
    const score = scoreFor(team, sampleStages, penalties);
    expect(score).toBe(2);
  });

  it("advances game state when valid in-order QR code is scanned", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [],
      riddleOverrides: {},
    };
    const stage1 = sampleStages[0];
    const token = tokenFor(team, stage1);
    const payload = createChainedPayload({
      teamId: team.id,
      stageId: 1,
      token,
      nextRiddle: "Look under the 2nd floor staircase",
    });

    const result = processScan({
      rawInput: payload,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(true);
    expect(result.updatedTeam.completed).toEqual([1]);
    expect(result.updatedTeam.riddleOverrides[2]).toBe("Look under the 2nd floor staircase");
    expect(result.scanRecord.points).toBe(1);
    expect(result.allDone).toBe(false);
  });

  it("rejects attempt to skip ahead out-of-order", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [1], // Needs Stage 2 next
    };
    const stage3 = sampleStages[2];
    const token = tokenFor(team, stage3);
    const payload = createChainedPayload({
      teamId: team.id,
      stageId: 3,
      token,
    });

    const result = processScan({
      rawInput: payload,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("not your next checkpoint");
  });

  it("rejects scanning an already completed checkpoint", () => {
    const team = {
      id: "THT-001",
      secret: "SEC001",
      completed: [1],
    };
    const stage1 = sampleStages[0];
    const token = tokenFor(team, stage1);
    const payload = createChainedPayload({
      teamId: team.id,
      stageId: 1,
      token,
    });

    const result = processScan({
      rawInput: payload,
      team,
      stages: sampleStages,
      allTeams: [team],
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("already completed");
  });
});
