import React, { useState } from "react";
import { scoreFor } from "../../core/stateMachine.js";

export function LiveRadar({ event, onSelectForVerification }) {
  const [filter, setFilter] = useState("all");

  const teams = event.teams || [];
  const missions = event.missions || [];
  const verifiedFinishes = event.verifiedFinishes || {};
  const penalties = event.penalties || {};

  const teamList = teams.map((t) => {
    const total = missions.length;
    const done = (t.completed || []).length;
    const isFinished = (total > 0 && done >= total) || !!verifiedFinishes[t.id];
    const score = scoreFor(t, missions, penalties);
    const verification = verifiedFinishes[t.id] || null;

    return {
      team: t,
      done,
      total,
      score,
      isFinished,
      verification,
      percent: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    };
  });

  const filtered = teamList.filter((item) => {
    if (filter === "active") return !item.isFinished && item.done > 0;
    if (filter === "finished") return item.isFinished;
    return true;
  });

  const finishedCount = teamList.filter((t) => t.isFinished).length;
  const racingCount = teamList.filter((t) => !t.isFinished && t.done > 0).length;

  return (
    <div className="radar-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">REAL-TIME MONITOR</span>
          <h1>Live Team Radar</h1>
          <p>Watch team progress across all {missions.length} configured missions.</p>
        </div>
        <div className="radar-stat-pills">
          <span className="stat-pill"><b>{teams.length}</b> Teams</span>
          <span className="stat-pill text-orange"><b>{racingCount}</b> Racing</span>
          <span className="stat-pill text-green"><b>{finishedCount}</b> Finished</span>
        </div>
      </div>

      <div className="radar-filter-bar">
        <button className={`filter-btn ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>
          All Teams ({teams.length})
        </button>
        <button className={`filter-btn ${filter === "active" ? "active" : ""}`} onClick={() => setFilter("active")}>
          Racing ({racingCount})
        </button>
        <button className={`filter-btn ${filter === "finished" ? "active" : ""}`} onClick={() => setFilter("finished")}>
          Finished 🏆 ({finishedCount})
        </button>
      </div>

      {teams.length === 0 ? (
        <div className="card empty-state-card">
          <span>👥</span>
          <p>No teams registered in this event yet. Head to Participants & Teams to import a CSV and generate teams.</p>
        </div>
      ) : (
        <div className="radar-grid">
          {filtered.map(({ team, done, total, score, isFinished, verification, percent }) => (
            <div className={`card radar-team-card ${isFinished ? "team-finished" : ""}`} key={team.id}>
              <div className="radar-team-top">
                <div className="team-badge">
                  <span className="avatar-chip">{team.name[0]}</span>
                  <div>
                    <strong>{team.name}</strong>
                    <small>{team.id} · {(team.members || []).length} Members</small>
                  </div>
                </div>
                <div className="score-badge">
                  <b>{score} {score === 1 ? "PT" : "PTS"}</b>
                </div>
              </div>

              <div className="radar-mission-track">
                {missions.map((m, idx) => {
                  const isCleared = (team.completed || []).includes(m.id);
                  const isCurrent = !isCleared && done === idx;
                  return (
                    <div
                      key={m.id}
                      className={`mission-step ${isCleared ? "cleared" : isCurrent ? "active" : "locked"}`}
                      title={`${m.name}: ${isCleared ? "Cleared" : isCurrent ? "Currently Active" : "Locked"}`}
                    >
                      <span>{isCleared ? "✓" : idx + 1}</span>
                      <small>M{idx + 1}</small>
                    </div>
                  );
                })}
              </div>

              <div className="radar-card-footer">
                <div className="progress-mini">
                  <span style={{ width: `${percent}%` }}></span>
                </div>
                <div className="footer-meta">
                  <small>{done} / {total} Missions</small>
                  {isFinished ? (
                    <span className="status-badge success">
                      {verification ? `Verified (${verification.secretWord})` : "Finished"}
                    </span>
                  ) : (
                    <button
                      className="text-button"
                      onClick={() => onSelectForVerification(team.id)}
                    >
                      Verify Finish →
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
