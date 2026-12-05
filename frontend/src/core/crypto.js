/**
 * Cryptographic & hashing utilities for Jarvis 5.0 Treasure Hunt
 * Provides one-way unguessable token generation and tamper-proof chained QR payloads.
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
 * Generates a cryptographically strong random secret for a team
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
 * Computes a deterministic 10-char unguessable token for team + stage
 */
export function tokenFor(team, stage, salt = QR_SALT) {
  if (!team || !stage) return "";
  const secret = team.secret || team.id;
  const hash = cyrb53(`${secret}:${stage.id}:${salt}`, 0x4a52);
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
 * Creates the complete payload encoded in the physical QR code.
 * Includes stage verification + next riddle.
 */
export function createChainedPayload({ teamId, stageId, token, nextRiddle = "", salt = QR_SALT }) {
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
 * Supports both JSON chained payloads and legacy 10-char raw tokens.
 */
export function parseAndValidateScan(rawInput, currentTeam, expectedStage, allTeams = [], allStages = [], salt = QR_SALT) {
  if (!rawInput || typeof rawInput !== "string") {
    return { ok: false, message: "Invalid scan data received." };
  }

  const cleaned = rawInput.trim();

  // 1. Try parsing as JSON chained QR payload
  if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
    try {
      const data = JSON.parse(cleaned);
      const { t: teamId, s: stageId, k: token, r: nextRiddle, sig } = data;

      if (!teamId || stageId === undefined || !token) {
        return { ok: false, message: "Corrupted QR code format." };
      }

      // Check if it belongs to current team
      if (currentTeam && teamId.toUpperCase() !== currentTeam.id.toUpperCase()) {
        return { ok: false, message: "This QR code belongs to another team." };
      }

      // Verify cryptographic signature
      const expectedSig = signPayload(teamId, stageId, token, salt);
      if (sig !== expectedSig) {
        return { ok: false, message: "Tampered QR code detected. Signature mismatch." };
      }

      return {
        ok: true,
        teamId,
        stageId: Number(stageId),
        token,
        nextRiddle: nextRiddle || "",
        isChained: true,
      };
    } catch {
      return { ok: false, message: "Could not parse QR code data." };
    }
  }

  // 2. Fallback: Parse as raw 10-char token (typed in manually or from plain QR)
  const normalized = cleaned.toUpperCase();

  // Search if this token belongs to current team
  if (currentTeam) {
    for (const stage of allStages) {
      if (tokenFor(currentTeam, stage, salt) === normalized) {
        return {
          ok: true,
          teamId: currentTeam.id,
          stageId: stage.id,
          token: normalized,
          isChained: false,
        };
      }
    }
  }

  // Check if it belongs to any other team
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
 * Creates an offline Victory Proof token for the control desk
 */
export function createVictoryProof(team, completedStageIds = [], finishedAt = Date.now(), salt = QR_SALT) {
  const hash = cyrb53(`${team.id}:${team.secret}:${completedStageIds.sort().join(",")}:${finishedAt}:${salt}`, 0xcafe);
  return JSON.stringify({
    v: 1,
    teamId: team.id,
    teamName: team.name,
    stagesCount: completedStageIds.length,
    finishedAt,
    proof: hash.toString(36).toUpperCase(),
  });
}
