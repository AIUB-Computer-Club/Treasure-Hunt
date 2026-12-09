/**
 * CSV Participant Parser, Non-Destructive Diff Engine & Random Team Generator
 * Modeled after Recportal's CSV workflow for solo-registered treasure hunt participants.
 */

import { generateSecret } from "./crypto.js";

/**
 * Parses a single CSV line respecting quoted fields and escaped quotes.
 */
function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses raw CSV text into valid participant rows and rejected rows.
 * Auto-detects Student ID / ID, Name, Email, Phone columns.
 */
export function parseParticipantsCsv(csvText) {
  if (!csvText || typeof csvText !== "string") {
    return { valid: [], rejected: [], headers: [] };
  }

  const lines = csvText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { valid: [], rejected: [], headers: [], contests: [] };
  }

  const rawHeaders = parseCsvLine(lines[0]);
  const lowerHeaders = rawHeaders.map((h) => h.trim().toLowerCase());

  const findCol = (patterns, fallbackIdx = -1, excludePatterns = []) => {
    const isExcluded = (h) => excludePatterns.some((ex) => h.includes(ex));
    for (const p of patterns) {
      const exactIdx = lowerHeaders.findIndex((h) => !isExcluded(h) && h === p);
      if (exactIdx !== -1) return exactIdx;
    }
    for (const p of patterns) {
      const subIdx = lowerHeaders.findIndex((h) => !isExcluded(h) && h.includes(p));
      if (subIdx !== -1) return subIdx;
    }
    return fallbackIdx;
  };

  const hasHeaderRow = lowerHeaders.some(
    (h) => h.includes("name") || h.includes("id") || h.includes("email") || h.includes("student")
  );

  const startRow = hasHeaderRow ? 1 : 0;
  const idIdx = hasHeaderRow
    ? findCol(
        ["student id", "student_id", "aiub id", "aiub_id", "university id", "id", "roll"],
        0,
        ["submission", "entry", "response", "serial", "row"]
      )
    : 0;
  const firstNameIdx = hasHeaderRow ? findCol(["first name", "firstname", "given name"], -1) : -1;
  const lastNameIdx = hasHeaderRow ? findCol(["last name", "lastname", "surname"], -1) : -1;
  const nameIdx = hasHeaderRow ? findCol(["full name", "name", "participant"], 1) : 1;
  const emailIdx = hasHeaderRow ? findCol(["email", "mail"], -1) : -1;
  const phoneIdx = hasHeaderRow ? findCol(["phone", "mobile", "contact"], -1) : -1;
  const contestIdx = hasHeaderRow ? findCol(["contest", "segment", "category"], -1) : -1;

  const valid = [];
  const rejected = [];
  const seenIds = new Set();
  const contestSet = new Set();

  for (let i = startRow; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const id = (cols[idIdx] || "").trim();
    const fullName =
      firstNameIdx >= 0 || lastNameIdx >= 0
        ? [
            firstNameIdx >= 0 ? cols[firstNameIdx] : "",
            lastNameIdx >= 0 ? cols[lastNameIdx] : "",
          ]
            .map((s) => (s || "").trim())
            .filter(Boolean)
            .join(" ")
        : (cols[nameIdx] || "").trim();
    const email = emailIdx >= 0 ? (cols[emailIdx] || "").trim() : "";
    const phone = phoneIdx >= 0 ? (cols[phoneIdx] || "").trim() : "";
    const contest = contestIdx >= 0 ? (cols[contestIdx] || "").trim() : "";

    if (!id) {
      rejected.push({ row: i + 1, raw: lines[i], reason: "Missing ID" });
      continue;
    }

    const normId = id.toLowerCase();
    if (seenIds.has(normId)) {
      rejected.push({ row: i + 1, raw: lines[i], id, reason: "Duplicate ID in CSV" });
      continue;
    }

    seenIds.add(normId);
    if (contest) contestSet.add(contest);
    valid.push({
      id,
      name: fullName || id,
      email,
      phone,
      ...(contest ? { contest } : {}),
    });
  }

  return { valid, rejected, headers: rawHeaders, contests: Array.from(contestSet) };
}

/**
 * Computes non-destructive diff between existing participant pool and newly parsed CSV rows.
 * mode: 'upsert' ("Add or update") | 'replace' ("Replace list")
 */
export function diffParticipants(existingPool = [], parsedRows = [], mode = "upsert") {
  const existingById = new Map(existingPool.map((p) => [p.id.toLowerCase(), p]));
  const incomingIds = new Set(parsedRows.map((r) => r.id.toLowerCase()));

  const added = [];
  const updated = [];
  const removed = [];
  const nextPool = [];

  for (const row of parsedRows) {
    const prev = existingById.get(row.id.toLowerCase());
    if (!prev) {
      const entry = {
        ...row,
        status: "active",
        isNew: true,
        teamId: null,
      };
      added.push(entry);
      nextPool.push(entry);
    } else {
      const changed =
        prev.name !== row.name ||
        (row.email && prev.email !== row.email) ||
        (row.phone && prev.phone !== row.phone) ||
        prev.status === "removed";
      const entry = {
        ...prev,
        name: row.name,
        email: row.email || prev.email || "",
        phone: row.phone || prev.phone || "",
        status: "active",
        isNew: prev.status === "removed" ? true : Boolean(prev.isNew),
      };
      if (changed) updated.push(entry);
      nextPool.push(entry);
    }
  }

  for (const prev of existingPool) {
    if (incomingIds.has(prev.id.toLowerCase())) continue;
    if (mode === "replace") {
      const entry = {
        ...prev,
        status: "removed",
        teamId: null,
      };
      if (prev.status !== "removed") removed.push(entry);
      nextPool.push(entry);
    } else {
      // upsert preserves existing participants not in the partial CSV
      nextPool.push(prev);
    }
  }

  return {
    added,
    updated,
    removed,
    nextPool,
  };
}

/**
 * Fisher-Yates shuffle (returns new array)
 */
export function shuffleArray(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeTeamCredentials(index, prefix = "THT-", startNumber = 1) {
  const num = startNumber + index;
  const padded = String(num).padStart(3, "0");
  const id = `${prefix}${padded}`;
  const pw = `team${Math.floor(1000 + Math.random() * 9000)}`;
  return { id, name: `Team ${String(num).padStart(2, "0")}`, password: pw };
}

/**
 * Generates randomized teams from active participants.
 * remainderRule: 'distribute' (spread leftovers evenly) | 'separate' (smaller final team)
 */
export function generateTeamsFromPool({
  participants = [],
  teamSize = 4,
  remainderRule = "distribute",
  prefix = "THT-",
  startNumber = 1,
  rng = Math.random,
}) {
  const active = participants.filter((p) => p.status !== "removed");
  const size = Math.max(2, Math.min(10, Number(teamSize) || 4));
  if (active.length === 0) {
    return { teams: [], participants };
  }

  const shuffled = shuffleArray(active, rng);
  let numTeams = Math.floor(shuffled.length / size);
  const remainder = shuffled.length % size;

  if (numTeams === 0) {
    numTeams = 1;
  } else if (remainder > 0 && remainderRule === "separate") {
    numTeams += 1;
  }

  const buckets = Array.from({ length: numTeams }, () => []);
  if (remainderRule === "distribute" && shuffled.length >= size) {
    // Round-robin distribution keeps team sizes within +-1
    shuffled.forEach((p, idx) => {
      buckets[idx % numTeams].push(p);
    });
  } else {
    shuffled.forEach((p, idx) => {
      const bucketIdx = Math.min(numTeams - 1, Math.floor(idx / size));
      buckets[bucketIdx].push(p);
    });
  }

  const teamAssignmentMap = new Map();
  const teams = buckets.map((group, idx) => {
    const { id, name, password } = makeTeamCredentials(idx, prefix, startNumber);
    const members = group.map((p, mIdx) => {
      teamAssignmentMap.set(p.id.toLowerCase(), id);
      return {
        id: p.id,
        name: p.name,
        pin: String(1000 + ((idx * 10 + mIdx) % 9000)),
      };
    });
    return {
      id,
      name,
      password,
      completed: [],
      members,
      riddleOverrides: {},
      secret: generateSecret(),
    };
  });

  const updatedParticipants = participants.map((p) => {
    if (p.status === "removed") return { ...p, teamId: null };
    const assigned = teamAssignmentMap.get(p.id.toLowerCase()) || null;
    return { ...p, teamId: assigned, isNew: false };
  });

  return { teams, participants: updatedParticipants };
}

/**
 * Places unassigned active participants into under-sized existing teams first,
 * then creates new sequential teams for leftovers without modifying existing teams' IDs or secrets.
 */
export function autoPlaceUnassigned({
  participants = [],
  existingTeams = [],
  teamSize = 4,
  prefix = "THT-",
  rng = Math.random,
}) {
  const size = Math.max(2, Math.min(10, Number(teamSize) || 4));
  const unassigned = shuffleArray(
    participants.filter((p) => p.status !== "removed" && !p.teamId),
    rng
  );

  if (unassigned.length === 0) {
    return { teams: existingTeams, participants, newTeamIds: [] };
  }

  const teamsCopy = existingTeams.map((t) => ({
    ...t,
    members: [...(t.members || [])],
  }));
  const assignedMap = new Map();

  // 1. Top up existing under-sized teams
  for (const team of teamsCopy) {
    while (team.members.length < size && unassigned.length > 0) {
      const p = unassigned.shift();
      team.members.push({
        id: p.id,
        name: p.name,
        pin: String(Math.floor(1000 + Math.random() * 9000)),
      });
      assignedMap.set(p.id.toLowerCase(), team.id);
    }
  }

  // 2. Create new sequential teams for remaining unassigned participants
  const newTeamIds = [];
  let maxNum = 0;
  for (const t of teamsCopy) {
    const match = t.id.match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, Number(match[1]));
  }

  while (unassigned.length > 0) {
    maxNum += 1;
    const { id, name, password } = makeTeamCredentials(0, prefix, maxNum);
    const chunk = unassigned.splice(0, size);
    const members = chunk.map((p) => {
      assignedMap.set(p.id.toLowerCase(), id);
      return {
        id: p.id,
        name: p.name,
        pin: String(Math.floor(1000 + Math.random() * 9000)),
      };
    });
    teamsCopy.push({
      id,
      name,
      password,
      completed: [],
      members,
      riddleOverrides: {},
      secret: generateSecret(),
    });
    newTeamIds.push(id);
  }

  const updatedParticipants = participants.map((p) => {
    const newTid = assignedMap.get(p.id.toLowerCase());
    return newTid ? { ...p, teamId: newTid, isNew: false } : p;
  });

  return {
    teams: teamsCopy,
    participants: updatedParticipants,
    newTeamIds,
  };
}

/**
 * Exports teams and credentials as CSV string
 */
export function exportTeamsCsv(teams = []) {
  const header = ["Team ID", "Team Name", "Password", "Members"].join(",");
  const rows = teams.map((t) => {
    const memberStr = (t.members || []).map((m) => `${m.name} (${m.id})`).join("; ");
    const escape = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
    return [escape(t.id), escape(t.name), escape(t.password), escape(memberStr)].join(",");
  });
  return [header, ...rows].join("\n");
}
