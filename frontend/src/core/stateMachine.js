/**
 * Pure state machine engine for ACC Treasure Hunt (Pure QR-Scan Model).
 * - Kickoff shows Mission 1's riddle on the phone.
 * - Finding & scanning Mission k's physical QR proves Mission k was solved (+1 pt)
 *   and unlocks Mission k+1's riddle (chained inside QR k).
 * - Scanning the shared Final Treasure QR (Mission N) completes Mission N (+1 pt)
 *   and displays the Victory QR to bring along with the physical treasure item to the Finish Desk.
 */

import { parseAndValidateScan, decryptRiddleWithToken } from "./crypto.js";

/**
 * Filter stages applicable to this specific team (shared + exclusive)
 */
export function stagesFor(stages = [], team) {
  if (!team) return stages.filter((s) => !s.teamId);
  return stages.filter((s) => !s.teamId || s.teamId === team.id);
}

/**
 * Gets the next uncompleted mission for a team
 */
export function nextStageFor(stages = [], team) {
  if (!team) return null;
  const applicable = stagesFor(stages, team);
  return applicable.find((s) => !(team.completed || []).includes(s.id)) || null;
}

/**
 * Computes score for a team: every solved mission counts as 1 point, minus penalties
 */
export function scoreFor(team, stages = [], penalties = {}) {
  if (!team) return 0;
  const base = (team.completed || []).length;
  const deduction = penalties[team.id] || 0;
  return Math.max(0, base - deduction);
}

/**
 * Validates a physical QR scan at a checkpoint.
 * Scanning Mission k's QR completes Mission k (+1 pt) and unlocks Mission k+1's riddle (or Victory QR if k == N).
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
  const currentMission = nextStageFor(stages, team);

  if (!currentMission) {
    return { ok: false, message: "Your team has already completed all missions!" };
  }

  const validation = parseAndValidateScan(rawInput, team, currentMission, allTeams, stages);
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }

  const { stageId, token, nextRiddle } = validation;

  if ((team.completed || []).includes(stageId)) {
    return { ok: false, message: "Your team has already completed this checkpoint." };
  }

  if (stageId !== currentMission.id) {
    return {
      ok: false,
      message: "This is not your next checkpoint. Complete your current mission first.",
    };
  }

  const newCompleted = [...(team.completed || []), stageId];
  const newRiddleOverrides = { ...(team.riddleOverrides || {}) };

  const currentIdx = myStages.findIndex((s) => s.id === stageId);
  const nextMission = myStages[currentIdx + 1] || null;
  const allDone = !nextMission || newCompleted.length >= myStages.length;

  const unlockedRiddle =
    nextRiddle ||
    (nextMission && team.encryptedRiddles?.[nextMission.id]
      ? decryptRiddleWithToken(team.encryptedRiddles[nextMission.id], token, team.id, nextMission.id)
      : "");

  if (unlockedRiddle && nextMission) {
    newRiddleOverrides[nextMission.id] = unlockedRiddle;
  }

  const updatedTeam = {
    ...team,
    completed: newCompleted,
    riddleOverrides: newRiddleOverrides,
    ...(allDone ? { finishedAt: now } : {}),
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

  return {
    ok: true,
    message: allDone
      ? "Final Treasure QR scanned! Grab the physical item and sprint to the Finish Desk!"
      : `${currentMission.name || `Mission ${stageId}`} completed! +1 point. ${nextMission.name} unlocked!`,
    updatedTeam,
    scanRecord,
    clearedStage: currentMission,
    allDone,
  };
}
