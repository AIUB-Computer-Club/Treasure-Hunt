/**
 * Multi-Event Admin & Game Operations Store
 * Supports reusable ACC Treasure Hunt Events (one active at a time),
 * dynamic Missions (custom + auto-create "Mission n", duplicate-name guard),
 * Riddle Bank (1 point per riddle), Allocation Matrix, CSV Participant Pool,
 * Game Master Clock, Single-Device Bindings, and Finish Desk Verifications.
 */

import { generateSecret } from "./crypto.js";

export function createDefaultMissions(count = 5) {
  const n = Math.max(1, Number(count) || 5);
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `Mission ${i + 1}`,
    order: i + 1,
  }));
}

/**
 * Adds a custom mission with case-insensitive duplicate name prevention.
 */
export function addCustomMission(missions = [], rawName = "") {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, message: "Mission name cannot be empty." };
  }
  const lower = name.toLowerCase();
  if (missions.some((m) => m.name.trim().toLowerCase() === lower)) {
    return { ok: false, message: `Mission "${name}" already exists. Duplicate names are not allowed.` };
  }
  const nextId = missions.length ? Math.max(...missions.map((m) => Number(m.id) || 0)) + 1 : 1;
  const nextOrder = missions.length ? Math.max(...missions.map((m) => Number(m.order) || 0)) + 1 : 1;
  const mission = { id: nextId, name, order: nextOrder };
  return { ok: true, mission, missions: [...missions, mission] };
}

/**
 * Auto-creates `count` missions using "Mission n" format, skipping any numbers
 * whose "Mission n" name already exists (case-insensitive).
 */
export function autoCreateMissions(missions = [], countToAdd = 1) {
  const count = Math.max(1, Math.min(20, Number(countToAdd) || 1));
  const existingLower = new Set(missions.map((m) => m.name.trim().toLowerCase()));
  let nextId = missions.length ? Math.max(...missions.map((m) => Number(m.id) || 0)) + 1 : 1;
  let nextOrder = missions.length ? Math.max(...missions.map((m) => Number(m.order) || 0)) + 1 : 1;

  const created = [];
  let n = 1;
  while (created.length < count) {
    const candidate = `Mission ${n}`;
    if (!existingLower.has(candidate.toLowerCase())) {
      existingLower.add(candidate.toLowerCase());
      created.push({ id: nextId++, name: candidate, order: nextOrder++ });
    }
    n += 1;
  }

  return {
    created,
    missions: [...missions, ...created],
  };
}

export const initialRiddleBank = [
  {
    id: "RID-101",
    missionId: 1,
    title: "Quiet Pages",
    location: "Central Library, 3rd Floor",
    content: "Thousands of stories live in quiet halls. Find where knowledge sleeps on shelves without a sound.",
    answer: "LIBRARY",
  },
  {
    id: "RID-102",
    missionId: 1,
    title: "Official Stamp",
    location: "Permit Office, Ground Floor",
    content: "Before any game or event can fly, official signatures must not pass by. Find the desk of permits.",
    answer: "PERMIT OFFICE",
  },
  {
    id: "RID-103",
    missionId: 1,
    title: "Turf & Trophy",
    location: "Sports Office",
    content: "Where footballs rest and jerseys wait, seek permission before entering the field of play.",
    answer: "SPORTS OFFICE",
  },
  {
    id: "RID-201",
    missionId: 2,
    title: "Motion Anagram",
    location: "Animation Lab",
    content: "Unscramble this word to reveal where static drawings turn to life: [ N - O - I - T - A - M - I - N - A ]",
    answer: "ANIMATION",
  },
  {
    id: "RID-202",
    missionId: 2,
    title: "Cyber Anagram",
    location: "Computer Lab 4",
    content: "Unscramble this shield against digital threats: [ R - E - B - Y - C ]",
    answer: "CYBER",
  },
  {
    id: "RID-203",
    missionId: 2,
    title: "Festival Word",
    location: "Student Lounge",
    content: "Rearrange the celebration of games and glory: [ L - A - V - I - N - R - A - C ]",
    answer: "CARNIVAL",
  },
  {
    id: "RID-301",
    missionId: 3,
    title: "Pillar Math Cipher",
    location: "Building D Corridor",
    content: "Take the room number of Robotics Lab [504], subtract the number of blue pillars outside Building D [6]. Enter the resulting 3-digit access code.",
    answer: "498",
  },
  {
    id: "RID-302",
    missionId: 3,
    title: "Elevator Shift Cipher",
    location: "Annex Elevators",
    content: "Multiply the total number of elevators in Building B by the top floor number. Enter the numeric result.",
    answer: "24",
  },
  {
    id: "RID-401",
    missionId: 4,
    title: "Club Booth Deduction",
    location: "Main Auditorium Lobby",
    content: "Four clubs sit in row: ACC, CS, Robotech, IEEE. ACC is immediately left of IEEE. Robotech is between ACC and CS. Which club is in Booth #3?",
    answer: "CS",
  },
  {
    id: "RID-402",
    missionId: 4,
    title: "Binary Logic Gate",
    location: "Hardware Lab",
    content: "If Input A is HIGH, and Input B is LOW, what is the output of an XOR gate? (Enter HIGH or LOW)",
    answer: "HIGH",
  },
  {
    id: "RID-501",
    missionId: 5,
    title: "The Ultimate Secret Word",
    location: "Final Control Desk",
    content: "I am the soul of this festival, the 5th generation of intelligence. Report my exact name to the Finish Desk judges to stop the clock!",
    answer: "JARVIS 5.0",
  },
];

const demoMembers = [
  { id: "23-50001-1", name: "Ayesha Rahman", pin: "1001" },
  { id: "23-50002-1", name: "Nafis Ahmed", pin: "1002" },
  { id: "23-50003-1", name: "Maliha Islam", pin: "1003" },
  { id: "23-50004-1", name: "Samin Hasan", pin: "1004" },
];

export function createSeedTeams() {
  return [
    { id: "THT-001", name: "The Clue Crew", password: "team123", completed: [], members: demoMembers, riddleOverrides: {}, secret: generateSecret() },
    { id: "THT-002", name: "Campus Explorers", password: "team123", completed: [], members: demoMembers.map((m, i) => ({ ...m, id: `23-5001${i}-1` })), riddleOverrides: {}, secret: generateSecret() },
    { id: "THT-003", name: "The Brainy Bunch", password: "team123", completed: [], members: demoMembers.map((m, i) => ({ ...m, id: `23-5002${i}-1` })), riddleOverrides: {}, secret: generateSecret() },
  ];
}

export function createEventRecord({
  id,
  title = "New Treasure Hunt",
  subtitle = "INTRA ACC CARNIVAL",
  logoDataUrl = "/brand/acc-logo.png",
  status = "draft",
  missions = createDefaultMissions(5),
  riddleBank = [],
  teams = [],
  participants = [],
  allocations = {},
}) {
  return {
    id: id || `EVT-${Date.now()}`,
    title: title.trim() || "Untitled Event",
    subtitle: subtitle.trim() || "AIUB COMPUTER CLUB",
    logoDataUrl: logoDataUrl || "/brand/acc-logo.png",
    status, // 'draft' | 'active' | 'archived'
    createdAt: Date.now(),
    missions,
    riddleBank,
    participants,
    teams,
    allocations,
    printedSnapshots: {},
    penalties: {},
    gameClock: {
      status: "idle",
      startedAt: null,
      durationMinutes: 60,
      pausedAt: null,
      pauseElapsedSeconds: 0,
    },
    deviceBindings: {},
    verifiedFinishes: {},
  };
}

export function seedStore() {
  const seedTeams = createSeedTeams();
  const seedParticipants = seedTeams.flatMap((t) =>
    t.members.map((m) => ({
      id: m.id,
      name: m.name,
      email: "",
      phone: "",
      status: "active",
      isNew: false,
      teamId: t.id,
    }))
  );

  const jarvisEvent = createEventRecord({
    id: "EVT-JARVIS-5",
    title: "Jarvis 5.0",
    subtitle: "INTRA ACC CARNIVAL",
    logoDataUrl: "/brand/jarvis-logo.jpg",
    status: "active",
    missions: createDefaultMissions(5),
    riddleBank: initialRiddleBank,
    teams: seedTeams,
    participants: seedParticipants,
    allocations: {
      "THT-001": { 1: "RID-101", 2: "RID-201", 3: "RID-301", 4: "RID-401", 5: "RID-501" },
      "THT-002": { 1: "RID-102", 2: "RID-202", 3: "RID-302", 4: "RID-402", 5: "RID-501" },
      "THT-003": { 1: "RID-103", 2: "RID-203", 3: "RID-301", 4: "RID-401", 5: "RID-501" },
    },
  });

  return {
    events: [jarvisEvent],
    activeEventId: jarvisEvent.id,
    editingEventId: jarvisEvent.id,
  };
}

const STORE_KEY = "acc_treasure_hunt_store_v3";

export function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return seedStore();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.events) || parsed.events.length === 0) {
      return seedStore();
    }
    return parsed;
  } catch {
    return seedStore();
  }
}

export function saveStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (err) {
    console.error("Failed to save store:", err);
  }
}

/**
 * Checks which other teams share a given riddle in the same mission slot
 */
export function checkRiddleSharing(allocations = {}, targetTeamId, missionId, riddleId) {
  const sharedWith = [];
  for (const [teamId, teamMissions] of Object.entries(allocations)) {
    if (teamId === targetTeamId) continue;
    if (teamMissions?.[missionId] === riddleId) {
      sharedWith.push(teamId);
    }
  }
  return {
    isShared: sharedWith.length > 0,
    sharedWith,
  };
}

/**
 * Auto-distributes unique riddles from the bank across all teams for all configured missions
 */
export function autoDistributeRiddles(teams = [], riddleBank = [], missions = []) {
  const newAllocations = {};
  for (const team of teams) {
    newAllocations[team.id] = {};
  }

  for (const mission of missions) {
    const candidates = riddleBank.filter((r) => Number(r.missionId) === Number(mission.id));
    if (candidates.length === 0) continue;

    teams.forEach((team, idx) => {
      const chosen = candidates[idx % candidates.length];
      newAllocations[team.id][mission.id] = chosen.id;
    });
  }

  return newAllocations;
}

/**
 * Computes a deterministic fingerprint of a team's current mission + riddle allocation
 * so QRPrintCenter can flag teams as "Reprint Needed" if edited after downloading.
 */
export function computeAllocationFingerprint(teamId, missions = [], allocations = {}, riddleBank = []) {
  const teamAllocs = allocations[teamId] || {};
  return missions
    .map((m) => {
      const ridId = teamAllocs[m.id] || "";
      const riddle = riddleBank.find((r) => r.id === ridId);
      return `${m.id}:${m.name}:${ridId}:${riddle?.content || ""}`;
    })
    .join("|");
}

/**
 * Converts an uploaded Event Logo File/Blob into a compressed data URL for offline caching.
 */
export function compressImageToDataUrl(file, maxSize = 240) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
