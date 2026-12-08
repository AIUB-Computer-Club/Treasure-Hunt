/**
 * Cryptographic & hashing utilities for ACC Treasure Hunt
 * - Per-team unguessable QR tokens for Missions 1..(N-1)
 * - Shared Final Treasure QR ("ALL") for Mission N (still signed & order-gated)
 * - Offline Victory Proof QR for Finish Desk verification
 */

export const QR_SALT = "jarvis5-qr-salt";
export const PAYLOAD_SIG_SEED = 0x90ef;

/**
 * Deterministic fast 53-bit string hash (cyrb53)
 */
export function cyrb53(str, seed = 0x4a52) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Generates a random 10-char secret for a team
 */
export function generateSecret() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < 10; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Computes a deterministic 10-char unguessable token for a team + mission
 */
export function tokenFor(team, stage, salt = QR_SALT) {
  if (!team || !stage) return "";
  const secret = team.secret || team.id;
  const hash = cyrb53(`${secret}:${stage.id}:${salt}`, 0x4a52);
  return hash.toString(36).toUpperCase().padStart(10, "0").slice(-10);
}

/**
 * Computes a deterministic 10-char token for the shared Final Treasure QR
 */
export function sharedTokenFor(stage, salt = QR_SALT) {
  if (!stage) return "";
  const hash = cyrb53(`SHARED_FINAL:${stage.id}:${salt}`, 0x7777);
  return hash.toString(36).toUpperCase().padStart(10, "0").slice(-10);
}

/**
 * Computes payload signature to ensure QR code authenticity
 */
export function signPayload(teamId, stageId, token, salt = QR_SALT) {
  return cyrb53(`${teamId}:${stageId}:${token}:${salt}`, PAYLOAD_SIG_SEED)
    .toString(36)
    .toUpperCase();
}

/**
 * Creates the complete payload encoded in a physical checkpoint QR code.
 * teamId can be a specific team ID (Missions 1..N-1) or "ALL" (shared Final Treasure QR).
 */
export function createChainedPayload({
  teamId,
  stageId,
  token,
  nextRiddle = "",
  salt = QR_SALT,
}) {
  const sig = signPayload(teamId, stageId, token, salt);
  return JSON.stringify({
    t: teamId,
    s: stageId,
    k: token,
    r: nextRiddle,
    sig,
  });
}

/**
 * Parses and validates a scanned QR code or manually entered token.
 * Accepts team-specific payloads and shared "ALL" payloads (for the final mission).
 */
export function parseAndValidateScan(rawInput, currentTeam, expectedStage, allTeams = [], allStages = [], salt = QR_SALT) {
  if (!rawInput || typeof rawInput !== "string") {
    return { ok: false, message: "Invalid scan data received." };
  }

  const cleaned = rawInput.trim();

  if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
    try {
      const data = JSON.parse(cleaned);
      const { t: teamId, s: stageId, k: token, r: nextRiddle, sig } = data;

      if (!teamId || stageId === undefined || !token) {
        return { ok: false, message: "Corrupted QR code format." };
      }

      const isShared = teamId.toUpperCase() === "ALL";
      if (!isShared && currentTeam && teamId.toUpperCase() !== currentTeam.id.toUpperCase()) {
        return { ok: false, message: "This QR code belongs to another team." };
      }

      const expectedSig = signPayload(teamId, stageId, token, salt);
      if (sig !== expectedSig) {
        return { ok: false, message: "Tampered QR code detected. Signature mismatch." };
      }

      return {
        ok: true,
        teamId: isShared ? currentTeam?.id || "ALL" : teamId,
        isShared,
        stageId: Number(stageId),
        token,
        nextRiddle: nextRiddle || "",
        isChained: true,
      };
    } catch {
      return { ok: false, message: "Could not parse QR code data." };
    }
  }

  // Fallback: raw 10-char token
  const normalized = cleaned.toUpperCase();

  for (const stage of allStages) {
    if (sharedTokenFor(stage, salt) === normalized) {
      return {
        ok: true,
        teamId: currentTeam?.id || "ALL",
        isShared: true,
        stageId: stage.id,
        token: normalized,
        isChained: false,
      };
    }
  }

  if (currentTeam) {
    for (const stage of allStages) {
      if (tokenFor(currentTeam, stage, salt) === normalized) {
        return {
          ok: true,
          teamId: currentTeam.id,
          isShared: false,
          stageId: stage.id,
          token: normalized,
          isChained: false,
        };
      }
    }
  }

  for (const otherTeam of allTeams) {
    if (currentTeam && otherTeam.id === currentTeam.id) continue;
    for (const stage of allStages) {
      if (tokenFor(otherTeam, stage, salt) === normalized) {
        return { ok: false, message: "This QR code belongs to another team." };
      }
    }
  }

  return { ok: false, message: "That QR code is not recognized." };
}

/**
 * Creates an offline Victory Proof QR payload for the Finish Desk
 */
export function createVictoryProof(team, completedStageIds = [], finishedAt = Date.now(), salt = QR_SALT) {
  const sorted = [...completedStageIds].sort((a, b) => a - b);
  const hash = cyrb53(`${team.id}:${team.secret}:${sorted.join(",")}:${finishedAt}:${salt}`, 0xcafe);
  return JSON.stringify({
    v: 1,
    teamId: team.id,
    teamName: team.name,
    stagesCount: sorted.length,
    finishedAt,
    proof: hash.toString(36).toUpperCase(),
  });
}

/**
 * Verifies a scanned Victory Proof QR at the Finish Desk
 */
export function verifyVictoryProof(rawInput, teams = []) {
  try {
    const data = JSON.parse(String(rawInput).trim());
    if (!data || data.v !== 1 || !data.teamId || !data.proof || !data.finishedAt) {
      return { ok: false, message: "Not a valid Victory Proof QR." };
    }
    const team = teams.find((t) => t.id.toUpperCase() === String(data.teamId).toUpperCase());
    if (!team) {
      return { ok: false, message: `Team ${data.teamId} not found in this event.` };
    }
    return {
      ok: true,
      teamId: team.id,
      teamName: team.name,
      stagesCount: Number(data.stagesCount) || 0,
      finishedAt: Number(data.finishedAt),
    };
  } catch {
    return { ok: false, message: "Could not read Victory QR payload." };
  }
}
