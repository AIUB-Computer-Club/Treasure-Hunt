import { describe, it, expect } from "vitest";
import {
  parseParticipantsCsv,
  diffParticipants,
  generateTeamsFromPool,
  autoPlaceUnassigned,
  exportTeamsCsv,
} from "../../frontend/src/core/csvTeams.js";

describe("CSV Participant Parser & Random Team Generator", () => {
  it("parses CSV with headers and flags missing/duplicate IDs", () => {
    const csv = [
      "Student ID,Name,Email",
      "23-10001-1,Ayesha Rahman,ayesha@aiub.edu",
      "23-10002-1,Nafis Ahmed,nafis@aiub.edu",
      ",Missing Id Person,x@aiub.edu",
      "23-10001-1,Duplicate Person,dup@aiub.edu",
    ].join("\n");

    const parsed = parseParticipantsCsv(csv);
    expect(parsed.valid).toHaveLength(2);
    expect(parsed.rejected).toHaveLength(2);
    expect(parsed.valid[0].id).toBe("23-10001-1");
  });

  it("combines split First/Last Name columns and extracts form ID, Phone, Contest", () => {
    const csv = [
      "Submission,Submission Time,Name - First Name,Name - Last Name,ID,Email,Phone,Contest",
      "91,Dec 8 2026,Parthib Datta,Ray,25-62869-2,parthibdattaray7@gmail.com,01316524859,Treasure Hunting",
      "90,Dec 8 2026,Prottoy,Roy,23-53570-3,prottoyroy900@gmail.com,01853519511,Treasure Hunting",
    ].join("\n");

    const parsed = parseParticipantsCsv(csv);
    expect(parsed.valid).toHaveLength(2);
    expect(parsed.valid[0]).toEqual({
      id: "25-62869-2",
      name: "Parthib Datta Ray",
      email: "parthibdattaray7@gmail.com",
      phone: "01316524859",
      contest: "Treasure Hunting",
    });
    expect(parsed.contests).toEqual(["Treasure Hunting"]);
  });

  it("ignores Submission ID column in favor of AIUB/Student ID column", () => {
    const csv = [
      "Submission ID,Name - First Name,Name - Last Name,AIUB ID,Email",
      "91,Parthib Datta,Ray,25-62869-2,parthib@gmail.com",
    ].join("\n");

    const parsed = parseParticipantsCsv(csv);
    expect(parsed.valid).toHaveLength(1);
    expect(parsed.valid[0].id).toBe("25-62869-2");
    expect(parsed.valid[0].name).toBe("Parthib Datta Ray");
  });

  it("supports non-destructive 'upsert' and 'replace' diff modes", () => {
    const existing = [
      { id: "23-1", name: "Alice", status: "active", isNew: false, teamId: "THT-001" },
      { id: "23-2", name: "Bob", status: "active", isNew: false, teamId: "THT-001" },
    ];
    const incoming = [
      { id: "23-1", name: "Alice Updated", email: "", phone: "" },
      { id: "23-3", name: "Charlie", email: "", phone: "" },
    ];

    const upsert = diffParticipants(existing, incoming, "upsert");
    expect(upsert.added).toHaveLength(1);
    expect(upsert.updated).toHaveLength(1);
    expect(upsert.removed).toHaveLength(0);
    // Bob is preserved in upsert mode
    expect(upsert.nextPool.find((p) => p.id === "23-2")?.status).toBe("active");
    // Alice keeps her teamId
    expect(upsert.nextPool.find((p) => p.id === "23-1")?.teamId).toBe("THT-001");

    const replace = diffParticipants(existing, incoming, "replace");
    expect(replace.removed).toHaveLength(1);
    expect(replace.nextPool.find((p) => p.id === "23-2")?.status).toBe("removed");
  });

  it("generates randomized teams of size 4 and distributes remainders evenly", () => {
    const participants = Array.from({ length: 10 }, (_, i) => ({
      id: `ID-${i + 1}`,
      name: `Student ${i + 1}`,
      status: "active",
      teamId: null,
    }));

    const res = generateTeamsFromPool({
      participants,
      teamSize: 4,
      remainderRule: "distribute",
      prefix: "THT-",
      startNumber: 1,
    });

    // 10 participants with size 4 and distribute -> 2 teams of 5
    expect(res.teams).toHaveLength(2);
    expect(res.teams[0].members).toHaveLength(5);
    expect(res.teams[1].members).toHaveLength(5);
    expect(res.participants.every((p) => p.teamId !== null)).toBe(true);
  });

  it("auto-places unassigned latecomers without breaking existing teams", () => {
    const existingTeams = [
      { id: "THT-001", name: "Team 01", password: "pw1", secret: "SEC1", members: [{ id: "1", name: "A" }, { id: "2", name: "B" }, { id: "3", name: "C" }] },
    ];
    const participants = [
      { id: "1", name: "A", status: "active", teamId: "THT-001" },
      { id: "2", name: "B", status: "active", teamId: "THT-001" },
      { id: "3", name: "C", status: "active", teamId: "THT-001" },
      { id: "4", name: "D", status: "active", teamId: null },
      { id: "5", name: "E", status: "active", teamId: null },
      { id: "6", name: "F", status: "active", teamId: null },
    ];

    const res = autoPlaceUnassigned({
      participants,
      existingTeams,
      teamSize: 4,
      prefix: "THT-",
    });

    // 1 latecomer tops up THT-001 to 4, remaining 2 form THT-002
    expect(res.teams).toHaveLength(2);
    expect(res.teams[0].secret).toBe("SEC1");
    expect(res.teams[0].members).toHaveLength(4);
    expect(res.teams[1].id).toBe("THT-002");
    expect(res.teams[1].members).toHaveLength(2);
    expect(res.newTeamIds).toEqual(["THT-002"]);

    const csv = exportTeamsCsv(res.teams);
    expect(csv).toContain("THT-001");
    expect(csv).toContain("THT-002");
  });
});
