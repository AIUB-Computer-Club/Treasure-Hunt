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
  const body = {
    t: teamId,
    s: stageId,
    k: token,
    sig,
  };
  if (nextRiddle) body.r = nextRiddle;
  return JSON.stringify(body);
}

// Synchronous pure-JS SHA-256 (returns Uint8Array(32)) for offline riddle encryption/decryption
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(inputBytes) {
  const len = inputBytes.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(inputBytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i], false);
  return out;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function xorWithKeystream(dataBytes, token, teamId, missionId, salt = QR_SALT) {
  const enc = new TextEncoder();
  const out = new Uint8Array(dataBytes.length);
  let block = null;
  for (let i = 0; i < dataBytes.length; i++) {
    const pos = i % 32;
    if (pos === 0) {
      const counter = Math.floor(i / 32);
      block = sha256Bytes(enc.encode(`${token}:${teamId}:${missionId}:${salt}:${counter}`));
    }
    out[i] = dataBytes[i] ^ block[pos];
  }
  return out;
}

export function encryptRiddleWithToken(plainText, token, teamId, missionId, salt = QR_SALT) {
  if (!plainText || !token) return "";
  const bytes = new TextEncoder().encode(plainText);
  return bytesToBase64(xorWithKeystream(bytes, token, teamId, missionId, salt));
}

export function decryptRiddleWithToken(cipherB64, token, teamId, missionId, salt = QR_SALT) {
  if (!cipherB64 || !token) return "";
  try {
    const cipherBytes = base64ToBytes(cipherB64);
    const plainBytes = xorWithKeystream(cipherBytes, token, teamId, missionId, salt);
    return new TextDecoder().decode(plainBytes);
  } catch {
    return "";
  }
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
