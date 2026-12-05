/**
 * Pure state machine engine for ACC Treasure Hunt.
 * - Kickoff shows Mission 1 directly on the phone.
 * - Solving Mission k leads to the physical QR for Mission k+1 (which carries Mission k+1's riddle).
 * - Scanning Mission k+1's QR completes Mission k (+1 pt) and unlocks Mission k+1's riddle.
 * - For the final mission (Mission N), the team submits the answer in-app (checked via answerHash)
 *   to earn the final +1 pt and unlock the Victory QR.
 */

import { parseAndValidateScan, hashAnswer } from "./crypto.js";

/**
 * Filter stages applicable to this specific team (shared + exclusive)
 */
export function stagesFor(stages = [], team) {
  if (!team) return stages.filter((s) => !s.teamId);
  return stages.filter((s) => !s.teamId || s.teamId === team.id);
}

/**
 * Gets the next uncompleted stage for a team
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
 * Scanning the QR for Mission k+1 completes Mission k and unlocks Mission k+1's riddle (and answerHash if final).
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

  const currentIdx = myStages.findIndex((s) => s.id === currentMission.id);
  const targetQrMission = myStages[currentIdx + 1] || null;

  if (!targetQrMission) {
    return {
      ok: false,
      message: "You are on the final mission — submit your answer in the app instead of scanning a QR.",
    };
  }

  const validation = parseAndValidateScan(rawInput, team, targetQrMission, allTeams, stages);
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }

  const { stageId, token, nextRiddle, answerHash } = validation;

  if ((team.completed || []).includes(stageId)) {
    return { ok: false, message: "Your team has already unlocked this checkpoint." };
  }

  // Must scan the QR for the next mission (targetQrMission.id)
  if (stageId !== targetQrMission.id) {
    return {
      ok: false,
      message: "This is not your next checkpoint. Follow the missions in order.",
    };
  }

  // Complete currentMission (+1 pt) and unlock targetQrMission's riddle (+ answerHash if final)
  const newCompleted = [...(team.completed || []), currentMission.id];
  const newRiddleOverrides = { ...(team.riddleOverrides || {}) };
  const newAnswerHashes = { ...(team.answerHashes || {}) };

  if (nextRiddle) {
    newRiddleOverrides[targetQrMission.id] = nextRiddle;
  }
  if (answerHash) {
    newAnswerHashes[targetQrMission.id] = answerHash;
  }

  const updatedTeam = {
    ...team,
    completed: newCompleted,
    riddleOverrides: newRiddleOverrides,
    answerHashes: newAnswerHashes,
  };

  const scanRecord = {
    id: `${team.id}-S${currentMission.id}-${now}`,
    teamId: team.id,
    stageId: currentMission.id,
    token,
    scannedAt: now,
    points: 1,
    synced: false,
  };

  return {
    ok: true,
    message: `${currentMission.name || `Mission ${currentMission.id}`} completed! +1 point. ${targetQrMission.name} unlocked!`,
    updatedTeam,
    scanRecord,
    clearedStage: currentMission,
    allDone: false,
  };
}

/**
 * Validates the final mission's answer submission offline using its stored answerHash.
 */
export function processFinalAnswer({
  answer,
  team,
  stages = [],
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

  const isLast = myStages[myStages.length - 1]?.id === currentMission.id;
  if (!isLast) {
    return { ok: false, message: "Scan the next checkpoint QR to advance." };
  }

  const submitted = String(answer || "").trim();
  if (!submitted) {
    return { ok: false, message: "Please enter an answer." };
  }

  const expectedHash = team.answerHashes?.[currentMission.id] || "";
  if (expectedHash && hashAnswer(submitted, team.id) !== expectedHash) {
    return { ok: false, message: "Incorrect answer. Check your clue and try again!" };
  }

  const newCompleted = [...(team.completed || []), currentMission.id];
  const updatedTeam = {
    ...team,
    completed: newCompleted,
    finishedAt: now,
  };

  const scanRecord = {
    id: `${team.id}-S${currentMission.id}-${now}`,
    teamId: team.id,
    stageId: currentMission.id,
    token: `ANS-${hashAnswer(submitted, team.id).slice(0, 8)}`,
    scannedAt: now,
    points: 1,
    synced: false,
  };

  return {
    ok: true,
    message: "Final Mission solved! Show your Victory QR at the Finish Desk!",
    updatedTeam,
    scanRecord,
    clearedStage: currentMission,
    allDone: true,
  };
}
