import React, { useState } from "react";
import { addCustomMission, autoCreateMissions } from "../../core/adminStore.js";

export function RiddleBank({ event, updateEvent, notify }) {
  const missions = event.missions || [];
  const riddles = event.riddleBank || [];

  const [selectedMissionId, setSelectedMissionId] = useState(0); // 0 = all
  const [customMissionName, setCustomMissionName] = useState("");
  const [autoCount, setAutoCount] = useState(1);
  const [missionError, setMissionError] = useState("");

  const [showRiddleModal, setShowRiddleModal] = useState(false);
  const [editingRiddleId, setEditingRiddleId] = useState(null);
  const [riddleError, setRiddleError] = useState("");
  const [form, setForm] = useState({
    title: "",
    missionId: missions[0]?.id || 1,
    location: "",
    content: "",
  });

  const handleAddCustomMission = (e) => {
    e.preventDefault();
    const res = addCustomMission(missions, customMissionName);
    if (!res.ok) {
      setMissionError(res.message);
      notify(res.message);
      return;
    }
    setMissionError("");
    updateEvent((prev) => ({ ...prev, missions: res.missions }));
    setCustomMissionName("");
    notify(`Mission "${res.mission.name}" created.`);
  };

  const handleAutoCreateMissions = () => {
    const res = autoCreateMissions(missions, autoCount);
    setMissionError("");
    updateEvent((prev) => ({ ...prev, missions: res.missions }));
    const names = res.created.map((m) => m.name).join(", ");
    notify(`Auto-created: ${names}`);
  };

  const handleDeleteMission = (mission) => {
    if (missions.length <= 1) {
      notify("At least 1 mission is required.");
      return;
    }
    if (!window.confirm(`Delete "${mission.name}"? Any team allocations for this mission will be cleared.`)) return;

    updateEvent((prev) => {
      const nextMissions = prev.missions.filter((m) => m.id !== mission.id);
      const nextAllocs = {};
      for (const [tid, tMap] of Object.entries(prev.allocations || {})) {
        const copy = { ...tMap };
        delete copy[mission.id];
        nextAllocs[tid] = copy;
      }
      return {
        ...prev,
        missions: nextMissions,
        allocations: nextAllocs,
      };
    });

    if (selectedMissionId === mission.id) setSelectedMissionId(0);
    notify(`Mission "${mission.name}" removed.`);
  };

  const filtered = riddles.filter(
    (r) => selectedMissionId === 0 || Number(r.missionId) === Number(selectedMissionId)
  );

  const normalizeRiddle = (str) => String(str || "").trim().replace(/\s+/g, " ").toLowerCase();

  const openCreateRiddle = () => {
    setEditingRiddleId(null);
    setRiddleError("");
    setForm({
      title: "",
      missionId: selectedMissionId || missions[0]?.id || 1,
      location: "",
      content: "",
    });
    setShowRiddleModal(true);
  };

  const openEditRiddle = (r) => {
    setEditingRiddleId(r.id);
    setRiddleError("");
    setForm({
      title: r.title || "",
      missionId: Number(r.missionId) || missions[0]?.id || 1,
      location: r.location || "",
      content: r.content || "",
    });
    setShowRiddleModal(true);
  };

  const handleSaveRiddle = (e) => {
    e.preventDefault();
    const content = form.content.trim();
    const location = form.location.trim();
    if (!content || !location) {
      setRiddleError("Riddle text and Answer Location are required.");
      return;
    }

    const normIncoming = normalizeRiddle(content);
    const duplicate = riddles.find(
      (r) => r.id !== editingRiddleId && normalizeRiddle(r.content) === normIncoming
    );
    if (duplicate) {
      const msg = "Duplicate riddle detected — this exact riddle already exists in the Riddle Bank.";
      setRiddleError(msg);
      notify(msg);
      return;
    }

    const fallbackTitle = content.length > 36 ? `${content.slice(0, 35)}…` : content;
    const resolvedTitle = form.title.trim() || fallbackTitle;

    if (editingRiddleId) {
      updateEvent((prev) => ({
        ...prev,
        riddleBank: (prev.riddleBank || []).map((r) =>
          r.id === editingRiddleId
            ? {
                ...r,
                missionId: Number(form.missionId),
                title: resolvedTitle,
                location,
                content,
              }
            : r
        ),
      }));
      notify("Riddle updated.");
    } else {
      const nextId = `RID-${Date.now().toString().slice(-5)}`;
      const newRiddle = {
        id: nextId,
        missionId: Number(form.missionId),
        title: resolvedTitle,
        location,
        content,
        answer: "",
      };
      updateEvent((prev) => ({
        ...prev,
        riddleBank: [...(prev.riddleBank || []), newRiddle],
      }));
      notify("Riddle added to bank.");
    }

    setRiddleError("");
    setEditingRiddleId(null);
    setShowRiddleModal(false);
  };

  const handleDeleteRiddle = (id) => {
    if (!window.confirm("Delete this riddle from the Riddle Bank?")) return;
    updateEvent((prev) => ({
      ...prev,
      riddleBank: (prev.riddleBank || []).filter((r) => r.id !== id),
    }));
    notify("Riddle deleted.");
  };

  return (
    <div className="riddle-bank-container">
      {/* Section A: Dynamic Mission Builder */}
      <div className="card" style={{ marginBottom: "22px" }}>
        <div className="card-heading" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <span className="eyebrow">STEP 1 · MISSION STRUCTURE ({missions.length} MISSIONS)</span>
            <h2>Missions</h2>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <form onSubmit={handleAddCustomMission} style={{ display: "flex", gap: "6px" }}>
              <input
                className="token-input"
                style={{ width: "180px", padding: "8px 10px" }}
                value={customMissionName}
                onChange={(e) => {
                  setCustomMissionName(e.target.value);
                  setMissionError("");
                }}
                placeholder="Custom mission name..."
              />
              <button className="primary-btn" type="submit" style={{ padding: "8px 12px" }}>
                + Add Custom
              </button>
            </form>
            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type="number"
                min="1"
                max="15"
                value={autoCount}
                onChange={(e) => setAutoCount(e.target.value)}
                className="token-input"
                style={{ width: "54px", padding: "8px 6px", textAlign: "center" }}
                title="Number of 'Mission n' slots to auto-create"
              />
              <button
                type="button"
                className="outline-btn"
                onClick={handleAutoCreateMissions}
                title="Auto-create missions formatted as 'Mission n' without duplicates"
              >
                ⚡ Auto-Create "Mission n"
              </button>
            </div>
          </div>
        </div>

        {missionError && (
          <div className="inline-toast" style={{ marginTop: "10px" }}>
            {missionError}
          </div>
        )}

        <div className="missions-pill-list">
          {missions.map((m, idx) => (
            <div className="mission-pill-item" key={m.id}>
              <span className="mission-order">#{idx + 1}</span>
              <b>{m.name}</b>
              <button
                type="button"
                className="mission-del-btn"
                onClick={() => handleDeleteMission(m)}
                title={`Remove ${m.name}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Section B: Riddle Bank */}
      <div className="page-intro">
        <div>
          <span className="eyebrow">STEP 2 · PUZZLE REPOSITORY</span>
          <h1>Riddle Bank</h1>
          <p>Create challenges and assign them to any mission (1 point per solved riddle).</p>
        </div>
        <button className="primary-btn" onClick={openCreateRiddle}>
          + Add New Challenge
        </button>
      </div>

      <div className="mission-filter-tabs">
        <button
          className={`filter-tab ${selectedMissionId === 0 ? "active" : ""}`}
          onClick={() => setSelectedMissionId(0)}
        >
          All ({riddles.length})
        </button>
        {missions.map((m) => {
          const count = riddles.filter((r) => Number(r.missionId) === Number(m.id)).length;
          return (
            <button
              key={m.id}
              className={`filter-tab ${Number(selectedMissionId) === Number(m.id) ? "active" : ""}`}
              onClick={() => setSelectedMissionId(m.id)}
            >
              {m.name} ({count})
            </button>
          );
        })}
      </div>

      <div className="riddle-grid">
        {filtered.map((r) => {
          const missionMeta = missions.find((m) => Number(m.id) === Number(r.missionId));
          return (
            <div className="card riddle-item-card" key={r.id}>
              <div className="riddle-card-top">
                <span className="category-pill">
                  {missionMeta ? missionMeta.name : `Unassigned (Mission #${r.missionId})`}
                </span>
                <span className="points-tag">1 PT</span>
              </div>
              <h3>{r.title || `📍 ${r.location}`}</h3>
              <div className="riddle-location">
                <span>📍 Answer / QR Spot:</span> <b>{r.location}</b>
              </div>
              <p className="riddle-body-preview">{r.content}</p>
              <div className="riddle-card-actions">
                <small className="riddle-id-tag">{r.id}</small>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <button
                    type="button"
                    className="outline-btn btn-small"
                    onClick={() => openEditRiddle(r)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-button-danger"
                    onClick={() => handleDeleteRiddle(r.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {showRiddleModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">{editingRiddleId ? "UPDATE CHALLENGE" : "NEW CHALLENGE"}</span>
                <h2>{editingRiddleId ? "Edit Riddle" : "Add to Riddle Bank"}</h2>
              </div>
              <button
                className="close-btn"
                onClick={() => {
                  setShowRiddleModal(false);
                  setEditingRiddleId(null);
                  setRiddleError("");
                }}
              >
                ✕
              </button>
            </div>
            {riddleError && (
              <div className="inline-toast" style={{ marginBottom: "12px" }}>
                {riddleError}
              </div>
            )}
            <form onSubmit={handleSaveRiddle}>
              <div className="verify-fields">
                <div>
                  <label>Short Title (Optional)</label>
                  <input
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Leave blank to auto-fill from riddle"
                  />
                </div>
                <div>
                  <label>Target Mission</label>
                  <select
                    value={form.missionId}
                    onChange={(e) => setForm({ ...form, missionId: Number(e.target.value) })}
                  >
                    {missions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label>Riddle / Challenge Content (Shown to Players)</label>
              <textarea
                className="riddle-edit"
                style={{ marginBottom: "14px" }}
                value={form.content}
                onChange={(e) => {
                  setForm({ ...form, content: e.target.value });
                  setRiddleError("");
                }}
                placeholder="Write the clue whose answer is the location below..."
                required
              />

              <label>Riddle Answer Location (Where players find this mission&apos;s QR — printed on ✂ cut-off strip)</label>
              <textarea
                className="riddle-edit"
                style={{ minHeight: "52px" }}
                value={form.location}
                onChange={(e) => {
                  setForm({ ...form, location: e.target.value });
                  setRiddleError("");
                }}
                placeholder="e.g. Annex 4, 3rd Floor — under the notice board edge beside Room 4302"
                required
              />

              <div className="token-line modal-actions">
                <button className="primary-btn" type="submit">
                  {editingRiddleId ? "Save Changes" : "Save to Bank"}
                </button>
                <button
                  className="outline-btn"
                  type="button"
                  onClick={() => {
                    setShowRiddleModal(false);
                    setEditingRiddleId(null);
                    setRiddleError("");
                  }}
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
