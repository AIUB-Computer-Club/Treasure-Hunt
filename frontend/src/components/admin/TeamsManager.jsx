import React, { useState, useEffect, useRef } from "react";
import { jsPDF } from "jspdf";
import {
  parseParticipantsCsv,
  diffParticipants,
  generateTeamsFromPool,
  autoPlaceUnassigned,
  exportTeamsCsv,
} from "../../core/csvTeams.js";
import { generateSecret } from "../../core/crypto.js";

export function TeamsManager({ event, updateEvent, notify }) {
  const teams = event.teams || [];
  const participants = event.participants || [];
  const deviceBindings = event.deviceBindings || {};

  const activePool = participants.filter((p) => p.status !== "removed");
  const removedPool = participants.filter((p) => p.status === "removed");
  const unassignedPool = activePool.filter((p) => !p.teamId);

  // CSV Import Modal state
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvMode, setCsvMode] = useState("upsert"); // 'upsert' | 'replace'
  const [csvParsed, setCsvParsed] = useState(null);
  const [contestFilter, setContestFilter] = useState("ALL");

  // Team Generator controls
  const [teamSize, setTeamSize] = useState(4);
  const [remainderRule, setRemainderRule] = useState("distribute");
  const [prefix, setPrefix] = useState("THT-");
  const [previewTeams, setPreviewTeams] = useState(null);

  // Manual Add / Edit Team modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState({
    id: "",
    name: "",
    password: "team123",
    memberCount: 4,
    members: [
      { id: "", name: "" },
      { id: "", name: "" },
      { id: "", name: "" },
      { id: "", name: "" },
    ],
  });
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [editForm, setEditForm] = useState(null);

  // Bulk select & safe delete state
  const [selectedTeamIds, setSelectedTeamIds] = useState(() => new Set());
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const backupInputRef = useRef(null);

  useEffect(() => {
    setSelectedTeamIds((prev) => {
      const valid = new Set(teams.map((t) => t.id));
      const next = new Set();
      prev.forEach((id) => {
        if (valid.has(id)) next.add(id);
      });
      return next;
    });
  }, [teams]);

  const applyParsedCsv = (text) => {
    setCsvText(text);
    const parsed = parseParticipantsCsv(text);
    setCsvParsed(parsed);
    if (parsed.contests && parsed.contests.length > 1) {
      const treasureMatch = parsed.contests.find((c) => c.toLowerCase().includes("treasure"));
      setContestFilter(treasureMatch || "ALL");
    } else {
      setContestFilter("ALL");
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      applyParsedCsv(String(reader.result || ""));
    };
    reader.readAsText(file);
  };

  const filteredCsvRows = csvParsed
    ? contestFilter === "ALL"
      ? csvParsed.valid
      : csvParsed.valid.filter((r) => (r.contest || "") === contestFilter)
    : [];

  const currentDiff = csvParsed ? diffParticipants(participants, filteredCsvRows, csvMode) : null;

  const confirmCsvSync = () => {
    if (!currentDiff) return;
    updateEvent((prev) => {
      // If replace mode removed anyone from a team, also clean them from team.members
      const removedIds = new Set(currentDiff.removed.map((r) => r.id.toLowerCase()));
      const updatedTeams = (prev.teams || []).map((t) => ({
        ...t,
        members: (t.members || []).filter((m) => !removedIds.has(m.id.toLowerCase())),
      }));
      return {
        ...prev,
        participants: currentDiff.nextPool,
        teams: updatedTeams,
      };
    });
    notify(`CSV synced: ${currentDiff.added.length} new, ${currentDiff.updated.length} updated, ${currentDiff.removed.length} removed.`);
    setCsvModalOpen(false);
    setCsvParsed(null);
    setCsvText("");
  };

  const handleRestoreParticipant = (pid) => {
    updateEvent((prev) => ({
      ...prev,
      participants: (prev.participants || []).map((p) =>
        p.id === pid ? { ...p, status: "active", isNew: true, teamId: null } : p
      ),
    }));
    notify("Participant restored to Unassigned Pool.");
  };

  const handleShufflePreview = () => {
    if (activePool.length === 0) {
      notify("Upload or add participants first.");
      return;
    }
    const generated = generateTeamsFromPool({
      participants,
      teamSize,
      remainderRule,
      prefix,
      startNumber: 1,
    });
    setPreviewTeams(generated);
  };

  const handleConfirmGeneratedTeams = () => {
    if (!previewTeams) return;
    if (teams.length > 0 && !window.confirm("Replace existing teams with this newly shuffled lineup? (Printed QRs for old teams will be invalidated.)")) {
      return;
    }
    updateEvent((prev) => ({
      ...prev,
      teams: previewTeams.teams,
      participants: previewTeams.participants,
      deviceBindings: {},
      allocations: {},
    }));
    setPreviewTeams(null);
    notify(`Created ${previewTeams.teams.length} randomized teams!`);
  };

  const handleAutoPlaceUnassigned = () => {
    if (unassignedPool.length === 0) return;
    const res = autoPlaceUnassigned({
      participants,
      existingTeams: teams,
      teamSize,
      prefix,
    });
    updateEvent((prev) => ({
      ...prev,
      teams: res.teams,
      participants: res.participants,
    }));
    notify(
      res.newTeamIds.length > 0
        ? `Placed ${unassignedPool.length} unassigned participants! New teams: ${res.newTeamIds.join(", ")}`
        : `Topped up existing teams with ${unassignedPool.length} unassigned participants!`
    );
  };

  const handleExportCsv = () => {
    const csv = exportTeamsCsv(teams);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(event.title || "teams").replace(/\s+/g, "_")}_teams.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Teams & credentials CSV exported.");
  };

  const handleUnbind = async (teamId) => {
    if (!window.confirm(`Unbind phone for team ${teamId}? This allows them to log in on a replacement device.`)) return;
    try {
      await fetch("/api/admin.php?action=unbind-device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: event.id, teamId }),
      });
    } catch {}
    updateEvent((prev) => {
      const copy = { ...(prev.deviceBindings || {}) };
      delete copy[teamId];
      return { ...prev, deviceBindings: copy };
    });
    notify(`Device unbound for ${teamId}. Ready for new phone.`);
  };

  const validateUniqueMemberIds = (memberRows, teamId, excludeTeamId = null) => {
    const resolved = memberRows.map((m, i) => ({
      id: (m.id || "").trim() || `${teamId}-M${i + 1}`,
      name: (m.name || "").trim() || `Member ${i + 1}`,
    }));
    const seen = new Set();
    for (const m of resolved) {
      const key = m.id.toLowerCase();
      if (seen.has(key)) {
        return { ok: false, message: `Duplicate Student ID "${m.id}" in this team.` };
      }
      seen.add(key);
    }
    for (const other of teams) {
      if (excludeTeamId && other.id === excludeTeamId) continue;
      for (const om of other.members || []) {
        if (seen.has((om.id || "").toLowerCase())) {
          return { ok: false, message: `Student ID "${om.id}" is already assigned to ${other.name} (${other.id}).` };
        }
      }
    }
    return { ok: true, resolved };
  };

  const handleManualCreate = (e) => {
    e.preventDefault();
    const id = form.id.trim();
    if (!id) return notify("Team ID is required.");
    if (teams.some((t) => t.id.toLowerCase() === id.toLowerCase())) {
      return notify("That Team ID already exists.");
    }
    const count = Math.max(1, Math.min(10, Number(form.memberCount) || 4));
    const check = validateUniqueMemberIds(form.members.slice(0, count), id);
    if (!check.ok) return notify(check.message);

    const members = check.resolved.map((m) => ({
      id: m.id,
      name: m.name,
      pin: String(Math.floor(1000 + Math.random() * 9000)),
    }));
    const newTeam = {
      id,
      name: form.name.trim() || id,
      password: form.password.trim() || "team123",
      completed: [],
      members,
      riddleOverrides: {},
      secret: generateSecret(),
    };
    updateEvent((prev) => ({ ...prev, teams: [...(prev.teams || []), newTeam] }));
    notify(`Team ${newTeam.id} registered.`);
    setShowAddModal(false);
    setForm({
      id: "",
      name: "",
      password: "team123",
      memberCount: 4,
      members: [
        { id: "", name: "" },
        { id: "", name: "" },
        { id: "", name: "" },
        { id: "", name: "" },
      ],
    });
  };

  const openEditModal = (team) => {
    const members = team.members || [];
    const count = Math.max(1, members.length || 1);
    setEditingTeamId(team.id);
    setEditForm({
      id: team.id,
      name: team.name || team.id,
      password: team.password || "team123",
      memberCount: count,
      members: Array.from({ length: count }, (_, i) => ({
        id: members[i]?.id || "",
        name: members[i]?.name || "",
      })),
    });
  };

  const handleSaveEdit = (e) => {
    e.preventDefault();
    if (!editingTeamId || !editForm) return;
    const count = Math.max(1, Math.min(10, Number(editForm.memberCount) || 1));
    const check = validateUniqueMemberIds(editForm.members.slice(0, count), editingTeamId, editingTeamId);
    if (!check.ok) return notify(check.message);

    updateEvent((prev) => ({
      ...prev,
      teams: (prev.teams || []).map((t) => {
        if (t.id !== editingTeamId) return t;
        const existingMembers = t.members || [];
        const updatedMembers = check.resolved.map((m, i) => ({
          id: m.id,
          name: m.name,
          pin: existingMembers[i]?.pin || String(Math.floor(1000 + Math.random() * 9000)),
        }));
        return {
          ...t,
          name: editForm.name.trim() || t.id,
          password: editForm.password.trim() || "team123",
          members: updatedMembers,
        };
      }),
    }));

    notify(`Team ${editingTeamId} updated.`);
    setEditingTeamId(null);
    setEditForm(null);
  };

  const handleDeleteTeam = (team) => {
    if (!window.confirm(`Delete team "${team.name}" (${team.id})? Its allocations and progress will be removed, and any CSV members will return to the Unassigned Pool.`)) {
      return;
    }

    updateEvent((prev) => {
      const nextAllocs = { ...(prev.allocations || {}) };
      delete nextAllocs[team.id];
      const nextBindings = { ...(prev.deviceBindings || {}) };
      delete nextBindings[team.id];
      const nextSnapshots = { ...(prev.printedSnapshots || {}) };
      delete nextSnapshots[team.id];
      const nextPenalties = { ...(prev.penalties || {}) };
      delete nextPenalties[team.id];
      const nextFinishes = { ...(prev.verifiedFinishes || {}) };
      delete nextFinishes[team.id];

      return {
        ...prev,
        teams: (prev.teams || []).filter((t) => t.id !== team.id),
        participants: (prev.participants || []).map((p) =>
          p.teamId === team.id ? { ...p, teamId: null } : p
        ),
        allocations: nextAllocs,
        deviceBindings: nextBindings,
        printedSnapshots: nextSnapshots,
        penalties: nextPenalties,
        verifiedFinishes: nextFinishes,
      };
    });

    notify(`Team ${team.id} deleted.`);
  };

  const toggleSelectTeam = (teamId) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const selectAllTeams = () => setSelectedTeamIds(new Set(teams.map((t) => t.id)));
  const clearTeamSelection = () => setSelectedTeamIds(new Set());

  const handleConfirmBulkDelete = (e) => {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE" || selectedTeamIds.size === 0) return;
    const toDelete = new Set(selectedTeamIds);

    updateEvent((prev) => {
      const nextAllocs = { ...(prev.allocations || {}) };
      const nextBindings = { ...(prev.deviceBindings || {}) };
      const nextSnapshots = { ...(prev.printedSnapshots || {}) };
      const nextPenalties = { ...(prev.penalties || {}) };
      const nextFinishes = { ...(prev.verifiedFinishes || {}) };

      toDelete.forEach((tid) => {
        delete nextAllocs[tid];
        delete nextBindings[tid];
        delete nextSnapshots[tid];
        delete nextPenalties[tid];
        delete nextFinishes[tid];
      });

      return {
        ...prev,
        teams: (prev.teams || []).filter((t) => !toDelete.has(t.id)),
        participants: (prev.participants || []).map((p) =>
          p.teamId && toDelete.has(p.teamId) ? { ...p, teamId: null } : p
        ),
        allocations: nextAllocs,
        deviceBindings: nextBindings,
        printedSnapshots: nextSnapshots,
        penalties: nextPenalties,
        verifiedFinishes: nextFinishes,
      };
    });

    notify(`Deleted ${toDelete.size} team${toDelete.size === 1 ? "" : "s"}.`);
    setSelectedTeamIds(new Set());
    setShowBulkDeleteModal(false);
    setDeleteConfirmText("");
  };

  const loadLogoForPdf = (src) =>
    new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth || 200;
          c.height = img.naturalHeight || 80;
          c.getContext("2d").drawImage(img, 0, 0);
          resolve({
            dataUrl: c.toDataURL("image/png"),
            width: c.width,
            height: c.height,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

  const handleExportGroupingPdf = async () => {
    if (teams.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);

    try {
      const toPdfSafe = (str) =>
        String(str || "")
          .replace(/[\u2018\u2019]/g, "'")
          .replace(/[\u201C\u201D]/g, '"')
          .replace(/[\u2013\u2014]/g, "-")
          .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");

      const logo =
        (await loadLogoForPdf("/brand/jarvis-logo.jpg")) ||
        (event.logoDataUrl ? await loadLogoForPdf(event.logoDataUrl) : null);

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true,
      });

      const pageW = 210;
      const marginX = 12;
      const headerBottomY = 23.5;
      const gapX = 6;
      const gapY = 3.5;
      const colW = (pageW - marginX * 2 - gapX) / 2; // 90 mm
      const rowH = 42.3;

      const pages = [];
      for (let i = 0; i < teams.length; i += 12) {
        pages.push(teams.slice(i, i + 12));
      }

      const rawTitle = toPdfSafe((event.title || "JARVIS 5.0").toUpperCase());
      const headerTitle = rawTitle.includes("TREASURE")
        ? rawTitle
        : `${rawTitle} - TREASURE HUNT`;

      pages.forEach((pageTeams, pageIdx) => {
        if (pageIdx > 0) doc.addPage("a4", "portrait");

        let textX = marginX;
        if (logo && logo.height > 0) {
          const logoH = 10.5;
          const logoW = Math.min(34, (logo.width / logo.height) * logoH);
          doc.addImage(logo.dataUrl, "PNG", marginX, 8, logoW, logoH, undefined, "FAST");
          textX = marginX + logoW + 3.5;
        }

        // Header
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(192, 90, 32);
        doc.text("SEGMENT: TREASURE HUNT · TEAM GROUPING ROSTER", textX, 11.5);

        doc.setFontSize(13.5);
        doc.setTextColor(15, 23, 42);
        doc.text(headerTitle, textX, 17.5);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Page ${pageIdx + 1} of ${pages.length} · ${teams.length} Teams`,
          pageW - marginX,
          17.5,
          { align: "right" }
        );

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.4);
        doc.line(marginX, 20.8, pageW - marginX, 20.8);

        pageTeams.forEach((team, slot) => {
          const col = slot % 2;
          const row = Math.floor(slot / 2);
          const x = marginX + col * (colW + gapX);
          const y = headerBottomY + row * (rowH + gapY);

          // Card border & background
          doc.setFillColor(250, 251, 253);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.35);
          doc.rect(x, y, colW, rowH, "FD");

          // Compact dark header bar
          const barH = 7.2;
          doc.setFillColor(23, 19, 16);
          doc.rect(x, y, colW, barH, "F");

          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.5);
          doc.setTextColor(253, 199, 19);
          doc.text(toPdfSafe(team.id), x + 2.5, y + 4.8);

          const idWidth = doc.getTextWidth(toPdfSafe(team.id));
          doc.setTextColor(255, 255, 255);
          const safeName = toPdfSafe(team.name);
          const clippedName = safeName.length > 26 ? `${safeName.slice(0, 25)}...` : safeName;
          doc.text(` · ${clippedName}`, x + 2.5 + idWidth, y + 4.8);

          doc.setFont("helvetica", "normal");
          doc.setFontSize(7.5);
          doc.setTextColor(201, 188, 168);
          doc.text(`${(team.members || []).length}`, x + colW - 2.5, y + 4.8, { align: "right" });

          // Compact single-line member rows (100% Ctrl+F searchable)
          const members = team.members || [];
          const maxShow = Math.min(members.length, 7);
          const lineStep = members.length > 5 ? 4.7 : 5.6;
          doc.setFont("helvetica", "normal");
          doc.setFontSize(members.length > 5 ? 7.5 : 8.2);
          doc.setTextColor(15, 23, 42);

          for (let i = 0; i < maxShow; i++) {
            const m = members[i];
            const my = y + barH + 5 + i * lineStep;
            const line = toPdfSafe(`${i + 1}. ${m.name} (${m.id})`);
            const fitted = line.length > 48 ? `${line.slice(0, 47)}...` : line;
            doc.text(fitted, x + 2.5, my);
          }
          if (members.length > maxShow) {
            doc.setTextColor(100, 116, 139);
            doc.setFontSize(7);
            doc.text(`+${members.length - maxShow} more`, x + 2.5, y + rowH - 2);
          }
        });
      });

      const safeSlug =
        (event.title || "event")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "event";
      const filename = `${safeSlug}-team-grouping.pdf`;
      doc.save(filename);
      notify(`Downloaded ${filename} (${pages.length} compact searchable A4 page${pages.length === 1 ? "" : "s"}).`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportTeamsBackup = () => {
    if (teams.length === 0) return;
    const payload = {
      version: 1,
      eventTitle: event.title || "",
      exportedAt: new Date().toISOString(),
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        password: t.password || "team123",
        secret: t.secret,
        members: t.members || [],
      })),
      participants,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeSlug = (event.title || "teams").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    a.href = url;
    a.download = `${safeSlug}-teams-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${teams.length} teams backup (.json).`);
  };

  const handleRestoreTeamsBackup = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (!Array.isArray(parsed.teams) || parsed.teams.length === 0) {
          notify("Invalid backup file: no teams found.");
          return;
        }
        const ok = window.confirm(
          `Restore ${parsed.teams.length} team(s) from "${file.name}"?\n\nThis replaces current teams, clears test completions & device locks, and restores all original Team IDs, Passwords, QR Secrets, and Members.`
        );
        if (!ok) return;

        const restoredTeams = parsed.teams.map((t) => ({
          id: String(t.id),
          name: String(t.name || t.id),
          password: String(t.password || "team123"),
          secret: String(t.secret || generateSecret()),
          members: Array.isArray(t.members) ? t.members : [],
          completed: [],
          riddleOverrides: {},
        }));

        updateEvent((prev) => ({
          ...prev,
          teams: restoredTeams,
          ...(Array.isArray(parsed.participants) ? { participants: parsed.participants } : {}),
          deviceBindings: {},
          verifiedFinishes: {},
          penalties: {},
          printedSnapshots: {},
        }));
        notify(`Restored ${restoredTeams.length} teams from backup!`);
      } catch {
        notify("Could not read backup file. Make sure it is a valid Teams Backup .json file.");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="teams-manager-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">PARTICIPANTS, CSV & DEVICE LOCK</span>
          <h1>Participants & Teams</h1>
          <p>Import solo registrations via CSV, auto-generate random teams, and manage single-device bindings.</p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "nowrap", flexShrink: 0 }}>
          <button className="outline-btn" onClick={() => setCsvModalOpen(true)}>
            📤 Import CSV
          </button>
          <button
            className="outline-btn"
            onClick={handleExportGroupingPdf}
            disabled={teams.length === 0 || isExportingPdf}
            title="Download compact, Ctrl+F searchable A4 PDF for participants"
          >
            {isExportingPdf ? "Generating PDF..." : "📄 Team Grouping PDF"}
          </button>
          <button className="primary-btn" onClick={() => setShowAddModal(true)}>
            + Add Team
          </button>
        </div>
      </div>

      {/* Team Generator & Pool Summary Card */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <div className="card-heading" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div>
            <span className="eyebrow">SOLO POOL: {activePool.length} ACTIVE · {unassignedPool.length} UNASSIGNED</span>
            <h2>Random Team Generator</h2>
          </div>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ fontSize: "10px", fontWeight: 700, color: "#64748b" }}>
              Size:
              <input
                type="number"
                min="2"
                max="10"
                value={teamSize}
                onChange={(e) => setTeamSize(Number(e.target.value) || 4)}
                className="token-input"
                style={{ width: "54px", marginLeft: "6px", padding: "6px" }}
              />
            </label>
            <select
              value={remainderRule}
              onChange={(e) => setRemainderRule(e.target.value)}
              className="verify-team-select"
              style={{ width: "auto", margin: 0, padding: "6px 10px", fontSize: "11px" }}
            >
              <option value="distribute">Distribute remainders evenly</option>
              <option value="separate">Keep smaller final team</option>
            </select>
            <input
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="token-input"
              style={{ width: "70px", padding: "6px 8px" }}
              title="Team ID prefix"
            />
            <button className="outline-btn" onClick={handleShufflePreview}>
              🔀 Shuffle All & Preview
            </button>
            {unassignedPool.length > 0 && teams.length > 0 && (
              <button className="primary-btn" onClick={handleAutoPlaceUnassigned}>
                ➕ Auto-Place {unassignedPool.length} Unassigned
              </button>
            )}
          </div>
        </div>

        {previewTeams && (
          <div className="glance-alert warning-box" style={{ marginTop: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <b>Preview: {previewTeams.teams.length} Randomized Teams</b>
                <p style={{ margin: "4px 0 0" }}>
                  {previewTeams.teams.map((t) => `${t.id} (${t.members.length})`).join(" · ")}
                </p>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button className="primary-btn" onClick={handleConfirmGeneratedTeams}>
                  ✓ Confirm & Create Teams
                </button>
                <button className="outline-btn" onClick={() => setPreviewTeams(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {removedPool.length > 0 && (
          <div style={{ marginTop: "12px", paddingTop: "10px", borderTop: "1px solid #f1f5f9", fontSize: "11px", color: "#64748b" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <b>Removed ({removedPool.length})</b>
              <button
                type="button"
                className="outline-btn btn-small"
                onClick={() => setShowRemoved((v) => !v)}
              >
                {showRemoved ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                className="text-button-danger"
                style={{ fontSize: "10px" }}
                onClick={() => {
                  updateEvent((prev) => ({
                    ...prev,
                    participants: (prev.participants || []).filter((p) => p.status !== "removed"),
                  }));
                  setShowRemoved(false);
                  notify(`Cleared ${removedPool.length} removed participant(s).`);
                }}
              >
                Clear Removed
              </button>
            </div>
            {showRemoved && (
              <div style={{ marginTop: "8px", maxHeight: "140px", overflowY: "auto", lineHeight: 1.7 }}>
                {removedPool.map((p) => (
                  <span key={p.id} style={{ marginRight: "10px" }}>
                    {p.name} ({p.id}){" "}
                    <button className="text-button" onClick={() => handleRestoreParticipant(p.id)}>
                      Restore
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bulk Selection & Backup Tools Bar */}
      <div
        className="card"
        style={{
          marginBottom: "16px",
          padding: "12px 18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {teams.length > 0 && (
            <>
              <button
                type="button"
                className={`filter-btn ${selectedTeamIds.size === teams.length ? "active" : ""}`}
                onClick={selectedTeamIds.size === teams.length ? clearTeamSelection : selectAllTeams}
              >
                {selectedTeamIds.size === teams.length
                  ? `✓ All Selected (${teams.length})`
                  : `Select All Teams (${teams.length})`}
              </button>
              {selectedTeamIds.size > 0 && (
                <button type="button" className="filter-btn" onClick={clearTeamSelection}>
                  Clear ({selectedTeamIds.size})
                </button>
              )}
              <button
                type="button"
                className="outline-btn btn-small"
                style={{
                  borderColor: selectedTeamIds.size > 0 ? "#fca5a5" : undefined,
                  color: selectedTeamIds.size > 0 ? "#b91c1c" : undefined,
                  background: selectedTeamIds.size > 0 ? "#fef2f2" : undefined,
                }}
                disabled={selectedTeamIds.size === 0}
                onClick={() => {
                  setDeleteConfirmText("");
                  setShowBulkDeleteModal(true);
                }}
              >
                🗑️ Delete Selected ({selectedTeamIds.size})
              </button>
            </>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="outline-btn btn-small"
            onClick={handleExportTeamsBackup}
            disabled={teams.length === 0}
            title="Save full teams backup (.json) before a test run so you can restore the exact same teams later"
          >
            💾 Export Backup
          </button>
          <button
            type="button"
            className="outline-btn btn-small"
            onClick={() => backupInputRef.current?.click()}
            title="Restore teams from a previously exported .json backup"
          >
            📂 Restore Backup
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={handleRestoreTeamsBackup}
          />
          <button
            type="button"
            className="outline-btn btn-small"
            onClick={handleExportCsv}
            disabled={teams.length === 0}
          >
            📥 Credentials CSV
          </button>
        </div>
      </div>

      {/* Teams Grid */}
      <div className="teams-cards-grid">
        {teams.map((t) => {
          const binding = deviceBindings[t.id];
          const isSelected = selectedTeamIds.has(t.id);
          return (
            <div
              className="card team-mgmt-card"
              key={t.id}
              style={isSelected ? { borderColor: "#f29140", boxShadow: "0 0 0 2px #f2914033" } : undefined}
            >
              <div className="team-mgmt-top">
                <div className="team-mgmt-title">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectTeam(t.id)}
                    title={`Select ${t.id}`}
                    style={{ accentColor: "#ed683c", width: "16px", height: "16px", cursor: "pointer", flexShrink: 0 }}
                  />
                  <span className="team-mini-avatar" style={{ flexShrink: 0 }}>{t.name[0]}</span>
                  <h3>{t.name}</h3>
                </div>
                <div className="team-mgmt-actions">
                  <span className="count-pill">{(t.members || []).length} MEMBERS</span>
                  <button
                    type="button"
                    className="outline-btn btn-small"
                    onClick={() => openEditModal(t)}
                    title={`Edit ${t.name}`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-button-danger"
                    style={{ fontSize: "10px", padding: "4px 6px" }}
                    onClick={() => handleDeleteTeam(t)}
                    title={`Delete ${t.name}`}
                  >
                    Delete
                  </button>
                </div>
              </div>

              <div className="team-creds-line">
                ID: <code>{t.id}</code> · PW: <code>{t.password}</code>
              </div>

              <div className="mgmt-members-list">
                {(t.members || []).map((m, idx) => (
                  <span className="member-chip" key={m.id || idx} title={`ID: ${m.id}`}>
                    <i>{idx + 1}.</i> {m.name} <i>({m.id})</i>
                  </span>
                ))}
              </div>

              <div className="device-lock-bar">
                <div className="device-lock-info">
                  <span className="device-lock-icon">{binding ? "🔒" : "⚪"}</span>
                  <div>
                    <strong className={binding ? "text-green" : "text-muted"}>
                      {binding ? "Phone Bound" : "Unbound (Ready to Pair)"}
                    </strong>
                    <small>{binding ? `${binding.model || "Device"} (${binding.deviceId})` : "Will lock to the first phone that signs in"}</small>
                  </div>
                </div>

                {binding && (
                  <button className="outline-btn btn-small" onClick={() => handleUnbind(t.id)}>
                    Unbind Phone
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* CSV Upload & Diff Preview Modal */}
      {csvModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">SOLO REGISTRATIONS</span>
                <h2>Import / Update Participants CSV</h2>
              </div>
              <button className="close-btn" onClick={() => setCsvModalOpen(false)}>✕</button>
            </div>

            <label>Upload CSV File (Supports Form Exports: ID, First/Last Name or Name, Email, Phone, Contest)</label>
            <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} style={{ marginBottom: "12px" }} />

            <label>Or Paste CSV Content</label>
            <textarea
              className="riddle-edit"
              value={csvText}
              onChange={(e) => applyParsedCsv(e.target.value)}
              placeholder={"ID,Name - First Name,Name - Last Name,Email,Phone,Contest\n25-62869-2,Parthib Datta,Ray,parthib@gmail.com,01316524859,Treasure Hunting"}
            />

            {csvParsed?.contests?.length > 1 && (
              <div style={{ marginTop: "10px" }}>
                <label>Filter by Contest Column</label>
                <select
                  className="verify-team-select"
                  style={{ margin: 0 }}
                  value={contestFilter}
                  onChange={(e) => setContestFilter(e.target.value)}
                >
                  <option value="ALL">All Contests ({csvParsed.valid.length})</option>
                  {csvParsed.contests.map((c) => (
                    <option key={c} value={c}>
                      {c} ({csvParsed.valid.filter((r) => r.contest === c).length})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: "flex", gap: "16px", margin: "12px 0", fontSize: "11px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", margin: 0 }}>
                <input type="radio" checked={csvMode === "upsert"} onChange={() => setCsvMode("upsert")} />
                <b>Add or update</b> (safe — keeps existing)
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", margin: 0 }}>
                <input type="radio" checked={csvMode === "replace"} onChange={() => setCsvMode("replace")} />
                <b>Replace list</b> (marks missing as Removed)
              </label>
            </div>

            {currentDiff && (
              <div className="team-glance-box">
                <div className="glance-row">
                  <span>🟢 New Participants:</span>
                  <b>{currentDiff.added.length}</b>
                </div>
                <div className="glance-row">
                  <span>🔵 Updated:</span>
                  <b>{currentDiff.updated.length}</b>
                </div>
                <div className="glance-row">
                  <span>⚪ Removed:</span>
                  <b>{currentDiff.removed.length}</b>
                </div>
                <div className="glance-row">
                  <span>🔴 Rejected Rows:</span>
                  <b>{csvParsed.rejected.length}</b>
                </div>
                {filteredCsvRows.length > 0 && (
                  <div style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px solid #e2e8f0", fontSize: "10px", color: "#475569" }}>
                    <b>Sample detected:</b>{" "}
                    {filteredCsvRows.slice(0, 2).map((r) => `${r.id} (${r.name})`).join(" · ")}
                  </div>
                )}
              </div>
            )}

            <div className="token-line modal-actions">
              <button className="primary-btn" onClick={confirmCsvSync} disabled={!currentDiff}>
                ✓ Confirm CSV Sync
              </button>
              <button className="outline-btn" onClick={() => setCsvModalOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Team Modal */}
      {showAddModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">MANUAL REGISTRATION</span>
                <h2>Add Team</h2>
              </div>
              <button className="close-btn" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <form onSubmit={handleManualCreate}>
              <div className="verify-fields">
                <div>
                  <label>Team ID</label>
                  <input value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="e.g. THT-004" required />
                </div>
                <div>
                  <label>Team Name</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Code Breakers" required />
                </div>
                <div>
                  <label>Password</label>
                  <input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="team123" />
                </div>
                <div>
                  <label>Member Count</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={form.memberCount}
                    onChange={(e) => {
                      const count = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                      setForm({
                        ...form,
                        memberCount: count,
                        members: Array.from({ length: count }, (_, i) => form.members[i] || { id: "", name: "" }),
                      });
                    }}
                  />
                </div>
              </div>
              <label>Members (Student ID is unique · Names can repeat)</label>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "6px" }}>
                {form.members.map((m, i) => (
                  <div key={i} className="verify-fields" style={{ margin: 0, gap: "8px" }}>
                    <input
                      value={m.id}
                      onChange={(e) => {
                        const copy = [...form.members];
                        copy[i] = { ...copy[i], id: e.target.value };
                        setForm({ ...form, members: copy });
                      }}
                      placeholder={`Student ID (e.g. 23-5000${i + 1}-1)`}
                    />
                    <input
                      value={m.name}
                      onChange={(e) => {
                        const copy = [...form.members];
                        copy[i] = { ...copy[i], name: e.target.value };
                        setForm({ ...form, members: copy });
                      }}
                      placeholder={`Member ${i + 1} Name`}
                    />
                  </div>
                ))}
              </div>
              <div className="token-line modal-actions">
                <button className="primary-btn" type="submit">Create Team</button>
                <button className="outline-btn" type="button" onClick={() => setShowAddModal(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Edit Team Modal */}
      {editingTeamId && editForm && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">UPDATE TEAM · {editForm.id}</span>
                <h2>Edit Team</h2>
              </div>
              <button
                className="close-btn"
                onClick={() => {
                  setEditingTeamId(null);
                  setEditForm(null);
                }}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="verify-fields">
                <div>
                  <label>Team ID (Locked)</label>
                  <input value={editForm.id} disabled style={{ background: "#f8fafc", color: "#64748b" }} />
                </div>
                <div>
                  <label>Team Name</label>
                  <input
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    placeholder="e.g. Code Breakers"
                    required
                  />
                </div>
                <div>
                  <label>Password</label>
                  <input
                    value={editForm.password}
                    onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                    placeholder="team123"
                    required
                  />
                </div>
                <div>
                  <label>Member Count</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={editForm.memberCount}
                    onChange={(e) => {
                      const count = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                      setEditForm({
                        ...editForm,
                        memberCount: count,
                        members: Array.from({ length: count }, (_, i) => editForm.members[i] || { id: "", name: "" }),
                      });
                    }}
                  />
                </div>
              </div>
              <label>Members (Student ID is unique · Names can repeat)</label>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "6px" }}>
                {editForm.members.map((m, i) => (
                  <div key={i} className="verify-fields" style={{ margin: 0, gap: "8px" }}>
                    <input
                      value={m.id}
                      onChange={(e) => {
                        const copy = [...editForm.members];
                        copy[i] = { ...copy[i], id: e.target.value };
                        setEditForm({ ...editForm, members: copy });
                      }}
                      placeholder={`Student ID (e.g. 23-5000${i + 1}-1)`}
                    />
                    <input
                      value={m.name}
                      onChange={(e) => {
                        const copy = [...editForm.members];
                        copy[i] = { ...copy[i], name: e.target.value };
                        setEditForm({ ...editForm, members: copy });
                      }}
                      placeholder={`Member ${i + 1} Name`}
                    />
                  </div>
                ))}
              </div>
              <div className="token-line modal-actions">
                <button className="primary-btn" type="submit">Save Changes</button>
                <button
                  className="outline-btn"
                  type="button"
                  onClick={() => {
                    setEditingTeamId(null);
                    setEditForm(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Bulk Delete Teams Confirmation Modal */}
      {showBulkDeleteModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow" style={{ color: "#b91c1c" }}>DANGEROUS ACTION</span>
                <h2>
                  Delete {selectedTeamIds.size === teams.length ? `All ${teams.length}` : selectedTeamIds.size} Selected Team{selectedTeamIds.size === 1 ? "" : "s"}?
                </h2>
              </div>
              <button className="close-btn" onClick={() => setShowBulkDeleteModal(false)}>✕</button>
            </div>
            <div className="warning-box" style={{ background: "#fef2f2", borderColor: "#fecaca", color: "#991b1b" }}>
              <b>Warning: This cannot be undone!</b>
              <p>
                Deleting these teams will permanently wipe their allocations, printed QR snapshots, device locks, mission progress, penalties, and finish verifications.
              </p>
              <small style={{ color: "#991b1b" }}>
                Any CSV-imported participants in these teams will return to the Unassigned Pool.
              </small>
            </div>
            <form onSubmit={handleConfirmBulkDelete}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 700, marginBottom: "6px" }}>
                Type <code>DELETE</code> to confirm:
              </label>
              <input
                className="token-input"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Type DELETE"
                autoFocus
              />
              <div className="token-line modal-actions">
                <button
                  type="submit"
                  className="primary-btn"
                  style={{ background: "#dc2626", boxShadow: "none" }}
                  disabled={deleteConfirmText.trim().toUpperCase() !== "DELETE"}
                >
                  Permanently Delete {selectedTeamIds.size} Team{selectedTeamIds.size === 1 ? "" : "s"}
                </button>
                <button
                  type="button"
                  className="outline-btn"
                  onClick={() => setShowBulkDeleteModal(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
