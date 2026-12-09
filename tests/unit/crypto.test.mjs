import { describe, it, expect } from "vitest";
import {
  cyrb53,
  generateSecret,
  tokenFor,
  sharedTokenFor,
  createChainedPayload,
  parseAndValidateScan,
  createVictoryProof,
  verifyVictoryProof,
  encryptRiddleWithToken,
  decryptRiddleWithToken,
} from "../../frontend/src/core/crypto.js";

describe("Core Crypto Utilities", () => {
  it("computes deterministic 53-bit hashes with cyrb53", () => {
    const hash1 = cyrb53("AIUB-ACC-JARVIS5");
    const hash2 = cyrb53("AIUB-ACC-JARVIS5");
    expect(hash1).toBe(hash2);
    expect(typeof hash1).toBe("number");
  });

  it("generates 10-character random team secrets", () => {
    const s1 = generateSecret();
    const s2 = generateSecret();
    expect(s1).toHaveLength(10);
    expect(s2).toHaveLength(10);
    expect(s1).not.toBe(s2);
  });

  it("generates unguessable 10-char stage tokens that do NOT leak round numbers", () => {
    const team = { id: "THT-001", secret: "TESTSECRET1" };
    const stage1 = { id: 1 };
    const stage2 = { id: 2 };

    const token1 = tokenFor(team, stage1);
    const token2 = tokenFor(team, stage2);

    expect(token1).toHaveLength(10);
    expect(token2).toHaveLength(10);
    expect(token1).not.toBe(token2);
    expect(token2.endsWith("-R2")).toBe(false);
    expect(token2.slice(0, 8)).not.toBe(token1.slice(0, 8));
  });

  it("creates and verifies signed chained QR payloads", () => {
    const team = { id: "THT-001", secret: "TESTSECRET1" };
    const stage = { id: 1 };
    const token = tokenFor(team, stage);
    const nextRiddle = "Go to the library 3rd floor yellow pillar";

    const payload = createChainedPayload({
      teamId: team.id,
      stageId: stage.id,
      token,
      nextRiddle,
    });

    const parsed = parseAndValidateScan(payload, team, stage);
    expect(parsed.ok).toBe(true);
    expect(parsed.teamId).toBe("THT-001");
    expect(parsed.stageId).toBe(1);
    expect(parsed.token).toBe(token);
    expect(parsed.nextRiddle).toBe(nextRiddle);
  });

  it("keeps compact QR payloads under 65 bytes and encrypts/decrypts long Bangla riddles offline", () => {
    const banglaRiddle =
      "প্রথমে সংখ্যার জটটা খোলো—এমন তিনটি ক্ষুদ্রতম স্বাভাবিক সংখ্যা আছে, যাদের যোগফল আর গুণফল হুবহু সমান; সেই ফলাফলই তোমার পরের ভবনের পরিচয়। আর ভবনের ওই সংখ্যার মৌলিক উৎপাদকগুলোর (prime factors) মধ্যে যেটি সবচেয়ে ছোট, তত তলাতেই থেমে যাও।";
    const compactPayload = createChainedPayload({
      teamId: "THT-001",
      stageId: 1,
      token: "ABC1234567",
    });
    expect(compactPayload.length).toBeLessThan(65);

    const cipher = encryptRiddleWithToken(banglaRiddle, "ABC1234567", "THT-001", 2);
    expect(cipher).not.toContain("প্রথমে");
    expect(decryptRiddleWithToken(cipher, "ABC1234567", "THT-001", 2)).toBe(banglaRiddle);
    expect(decryptRiddleWithToken(cipher, "WRONGTKN99", "THT-001", 2)).not.toBe(banglaRiddle);
  });

  it("accepts signed shared 'ALL' final QR payloads for any team and rejects tampered signatures", () => {
    const teamA = { id: "THT-001", secret: "SECRETAAAAA" };
    const teamB = { id: "THT-002", secret: "SECRETBBBBB" };
    const finalStage = { id: 3 };
    const sharedTok = sharedTokenFor(finalStage);

    expect(sharedTok).toHaveLength(10);

    const sharedPayload = createChainedPayload({
      teamId: "ALL",
      stageId: finalStage.id,
      token: sharedTok,
      nextRiddle: "",
    });

    const resA = parseAndValidateScan(sharedPayload, teamA, finalStage);
    const resB = parseAndValidateScan(sharedPayload, teamB, finalStage);
    expect(resA.ok).toBe(true);
    expect(resA.isShared).toBe(true);
    expect(resB.ok).toBe(true);
    expect(resB.isShared).toBe(true);

    const tampered = JSON.stringify({
      t: "ALL",
      s: 3,
      k: sharedTok,
      r: "",
      sig: "FORGED_SIG",
    });
    const bad = parseAndValidateScan(tampered, teamA, finalStage);
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain("Tampered QR code");
  });

  it("rejects tampered chained payloads where signature is invalid", () => {
    const team = { id: "THT-001", secret: "TESTSECRET1" };
    const stage = { id: 1 };
    const token = tokenFor(team, stage);

    const tampered = JSON.stringify({
      t: "THT-001",
      s: 1,
      k: token,
      r: "Hacked clue",
      sig: "FORGED_SIGNATURE",
    });

    const parsed = parseAndValidateScan(tampered, team, stage);
    expect(parsed.ok).toBe(false);
    expect(parsed.message).toContain("Tampered QR code");
  });

  it("rejects per-team QR codes belonging to a different team", () => {
    const teamA = { id: "THT-001", secret: "SECRETAAAAA" };
    const teamB = { id: "THT-002", secret: "SECRETBBBBB" };
    const stage = { id: 1 };
    const tokenA = tokenFor(teamA, stage);

    const payloadA = createChainedPayload({
      teamId: teamA.id,
      stageId: stage.id,
      token: tokenA,
      nextRiddle: "Next location",
    });

    const parsed = parseAndValidateScan(payloadA, teamB, stage);
    expect(parsed.ok).toBe(false);
    expect(parsed.message).toContain("belongs to another team");
  });

  it("generates and verifies Victory Proof for Control Desk", () => {
    const team = { id: "THT-001", name: "Cyber Knights", secret: "SECRETAAAAA" };
    const completed = [1, 2, 3, 4, 5];
    const proof = createVictoryProof(team, completed, 1700000000);

    const data = JSON.parse(proof);
    expect(data.teamId).toBe("THT-001");
    expect(data.stagesCount).toBe(5);
    expect(typeof data.proof).toBe("string");

    const verified = verifyVictoryProof(proof, [team]);
    expect(verified.ok).toBe(true);
    expect(verified.teamId).toBe("THT-001");
  });
});
