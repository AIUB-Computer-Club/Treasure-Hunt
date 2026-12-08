import React, { useState } from "react";
import {
  checkRiddleSharing,
  autoDistributeRiddles,
} from "../../core/adminStore.js";

export function AllocationMatrix({ event, updateEvent, notify }) {
  const [assignModal, setAssignModal] = useState(null); // { teamId, mission }
  const [selectedRiddleId, setSelectedRiddleId] = useState("");
  const [pendingWarning, setPendingWarning] = useState(null);

  const missions = event.missions || [];
  const finalMissionId = missions[missions.length - 1]?.id;
  const teams = event.teams || [];
  const riddleBank = event.riddleBank || [];
  const allocations = event.allocations || {};

  const openAssignModal = (teamId, mission) => {
    const currentRiddleId = allocations[teamId]?.[mission.id] || "";
    setSelectedRiddleId(currentRiddleId);
    setPendingWarning(null);
    setAssignModal({ teamId, mission });
  };

  const handleSelectRiddleChange = (riddleId) => {
    setSelectedRiddleId(riddleId);
    if (!riddleId || !assignModal || Number(assignModal.mission.id) === Number(finalMissionId)) {
      setPendingWarning(null);
      return;
    }
    const check = checkRiddleSharing(allocations, assignModal.teamId, assignModal.mission.id, riddleId);
    if (check.isShared) {
      const otherNames = check.sharedWith.map((id) => {
        const t = teams.find((team) => team.id === id);
        return t ? `${t.name} (${id})` : id;
      });
      setPendingWarning({
        riddleId,
        otherTeams: otherNames,
      });
    } else {
      setPendingWarning(null);
    }
  };

  const commitAssignment = () => {
    if (!assignModal) return;
    const { teamId, mission } = assignModal;

    updateEvent((prev) => {
      const teamMissions = { ...(prev.allocations?.[teamId] || {}) };
      if (selectedRiddleId) {
        teamMissions[mission.id] = selectedRiddleId;
      } else {
        delete teamMissions[mission.id];
      }
      return {
        ...prev,
        allocations: {
          ...prev.allocations,
          [teamId]: teamMissions,
        },
      };
    });

    notify(`${mission.name} updated for Team ${teamId}.`);
    setAssignModal(null);
    setPendingWarning(null);
  };

  const handleAutoDistribute = () => {
    if (!window.confirm("Auto-distribute unique riddles from the bank across all teams?")) return;
    const newAlloc = autoDistributeRiddles(teams, riddleBank, missions);
    updateEvent((prev) => ({ ...prev, allocations: newAlloc }));
    notify("🪄 Riddles auto-distributed across all teams!");
  };

  return (
    <div className="matrix-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">ROUTE & RIDDLE ASSIGNMENT</span>
          <h1>Mission Allocation Matrix</h1>
          <p>Bind riddles to teams for each mission. Shared riddles are flagged with warning indicators.</p>
        </div>
        <button className="outline-btn" onClick={handleAutoDistribute}>
          🪄 Auto-Distribute Unique Riddles
        </button>
      </div>

      <div className="card matrix-table-card">
        <div className="table-scroll">
          <table className="allocation-table">
            <thead>
              <tr>
                <th>TEAM</th>
                {missions.map((m) => (
                  <th key={m.id}>{m.name.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => {
                const teamAllocs = allocations[t.id] || {};
                return (
                  <tr key={t.id}>
                    <td className="team-cell">
                      <strong>{t.name}</strong>
                      <small>{t.id}</small>
                    </td>
                    {missions.map((m) => {
                      const ridId = teamAllocs[m.id];
                      const riddle = riddleBank.find((r) => r.id === ridId);
                      const isFinal = Number(m.id) === Number(finalMissionId);
                      const check = !isFinal && ridId
                        ? checkRiddleSharing(allocations, t.id, m.id, ridId)
                        : { isShared: false };

                      return (
                        <td key={m.id} className="matrix-slot-cell" onClick={() => openAssignModal(t.id, m)}>
                          {riddle ? (
                            <div className={`matrix-chip ${check.isShared ? "chip-shared" : "chip-unique"}`}>
                              <span className="chip-title">{riddle.title}</span>
                              <small>{riddle.location}</small>
                              {isFinal && (
                                <span className="shared-badge" style={{ color: "#166534" }}>
                                  🏆 Shared Final
                                </span>
                              )}
                              {check.isShared && (
                                <span className="shared-badge" title={`Shared with ${check.sharedWith.join(", ")}`}>
                                  ⚠️ Shared ({check.sharedWith.length})
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="matrix-chip-empty">+ Assign {m.name}</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {assignModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">ASSIGN CHALLENGE</span>
                <h2>{assignModal.mission.name} for {assignModal.teamId}</h2>
              </div>
              <button className="close-btn" onClick={() => setAssignModal(null)}>✕</button>
            </div>

            <label>Select Riddle for {assignModal.mission.name}</label>
            <select
              className="verify-team-select"
              value={selectedRiddleId}
              onChange={(e) => handleSelectRiddleChange(e.target.value)}
            >
              <option value="">-- No Riddle Assigned (Empty) --</option>
              {riddleBank
                .filter((r) => Number(r.missionId) === Number(assignModal.mission.id))
                .map((r) => {
                  const isFinal = Number(assignModal.mission.id) === Number(finalMissionId);
                  const check = !isFinal
                    ? checkRiddleSharing(allocations, assignModal.teamId, assignModal.mission.id, r.id)
                    : { isShared: false };
                  return (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.location}) {isFinal ? "[🏆 Shared Final]" : check.isShared ? `[⚠️ Shared with ${check.sharedWith.length} team(s)]` : "[✓ Unique]"}
                    </option>
                  );
                })}
            </select>

            {pendingWarning && (
              <div className="glance-alert warning-box">
                <b>⚠️ SHARED RIDDLE WARNING</b>
                <p>
                  This riddle is already assigned to: <b>{pendingWarning.otherTeams.join(", ")}</b> for {assignModal.mission.name}.
                </p>
                <small>Teams allocated the same riddle may encounter each other or copy answers at the location.</small>
              </div>
            )}

            <div className="token-line modal-actions">
              <button className="primary-btn" onClick={commitAssignment}>
                {pendingWarning ? "Confirm Shared Allocation" : "Save Assignment"}
              </button>
              <button className="outline-btn" onClick={() => setAssignModal(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
