/**
 * Pure state machine engine for Jarvis 5.0 Treasure Hunt.
 * Manages stage progression, per-team exclusive routes, sequential ordering, and score calculation.
 */

import { parseAndValidateScan, tokenFor } from "./crypto.js";

/**
 * Filter stages applicable to this specific team (shared + exclusive)
 */
export function stagesFor(stages = [], team) {
  if (!team) return stages.filter(s => !s.teamId);
  return stages.filter(s => !s.teamId || s.teamId === team.id);
}

/**
 * Gets the next uncompleted stage for a team, sorted by stage id
 */
export function nextStageFor(stages = [], team) {
  if (!team) return null;
  const applicable = stagesFor(stages, team).slice().sort((a, b) => a.id - b.id);
  return applicable.find(s => !team.completed.includes(s.id)) || null;
}

/**
 * Computes score for a team: every solved mission/riddle counts as 1 point, minus penalties
 */
export function scoreFor(team, stages = [], penalties = {}) {
  if (!team) return 0;
  const base = team.completed.length;
  const deduction = penalties[team.id] || 0;
  return Math.max(0, base - deduction);
}

/**
 * Validates a scan attempt against current game state and advances the stage if valid.
 * Pure function: does not mutate arguments; returns new updated team object.
 */
export function processScan({
  rawInput,
  team,
  stages = [],
  allTeams = [],
  now = Date.now(),
}) {
  if (!team) {
    return { ok: false, message: "Please log in again." };
  }

  const myStages = stagesFor(stages, team);
  const expectedNext = nextStageFor(stages, team);

  if (!expectedNext) {
    return { ok: false, message: "Your team has already completed all checkpoints!" };
  }

  // 1. Parse and cryptographically validate scan
  const validation = parseAndValidateScan(rawInput, team, expectedNext, allTeams, stages);
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }

  const { stageId, token, nextRiddle } = validation;

  // 2. Check if already completed
  if (team.completed.includes(stageId)) {
    return { ok: false, message: "Your team has already completed this checkpoint." };
  }

  // 3. Enforce sequential order: must match expectedNext
  if (stageId !== expectedNext.id) {
    return {
      ok: false,
      message: "This is not your next checkpoint. Follow the riddles in order.",
    };
  }

  // 4. Checkpoint cleared!
  const newCompleted = [...team.completed, stageId];
  const newRiddleOverrides = { ...(team.riddleOverrides || {}) };

  // If the scanned QR contained the next riddle, store it
  const remainingStages = myStages.filter(s => !newCompleted.includes(s.id)).sort((a, b) => a.id - b.id);
  const newlyUnlockedStage = remainingStages[0] || null;

  if (nextRiddle && newlyUnlockedStage) {
    newRiddleOverrides[newlyUnlockedStage.id] = nextRiddle;
  }

  const updatedTeam = {
    ...team,
    completed: newCompleted,
    riddleOverrides: newRiddleOverrides,
  };

  const scanRecord = {
    id: `${team.id}-S${stageId}-${now}`,
    teamId: team.id,
    stageId,
    token,
    scannedAt: now,
    points: 1,
    synced: false,
  };

  const allDone = newCompleted.length >= myStages.length;

  return {
    ok: true,
    message: allDone
      ? `Final Mission cleared! Head to the Control Desk!`
      : `Mission ${stageId} completed! +1 point.`,
    updatedTeam,
    scanRecord,
    clearedStage: expectedNext,
    allDone,
  };
}
