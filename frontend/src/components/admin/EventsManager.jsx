import React, { useState } from "react";
import {
  createEventRecord,
  createDefaultMissions,
  compressImageToDataUrl,
} from "../../core/adminStore.js";

export function EventsManager({
  store,
  setStore,
  editingEvent,
  notify,
}) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState({
    title: "",
    subtitle: "INTRA ACC CARNIVAL",
    logoDataUrl: "/brand/acc-logo.png",
    cloneFromId: "",
  });

  const events = store.events || [];
  const activeEvent = events.find((e) => e.id === store.activeEventId) || null;

  const handleLogoFile = async (e, onDone) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 240);
      onDone(dataUrl);
      notify("Event logo compressed & ready for offline caching.");
    } catch {
      notify("Could not process logo image.");
    }
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return notify("Event title is required.");

    const source = events.find((ev) => ev.id === form.cloneFromId);
    const newEvent = createEventRecord({
      title: form.title,
      subtitle: form.subtitle,
      logoDataUrl: form.logoDataUrl,
      status: "draft",
      missions: source ? source.missions.map((m) => ({ ...m })) : createDefaultMissions(5),
      riddleBank: source ? source.riddleBank.map((r) => ({ ...r })) : [],
    });

    try {
      const res = await fetch("/api/admin.php?action=save-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: newEvent }),
      });
      const body = await res.json().catch(() => ({}));
      const saved = body?.ok && body.event ? body.event : newEvent;
      setStore((prev) => ({
        ...prev,
        events: [...prev.events, saved],
        editingEventId: saved.id,
      }));
      notify(`Draft event "${saved.title}" created & saved to database.`);
    } catch {
      setStore((prev) => ({
        ...prev,
        events: [...prev.events, newEvent],
        editingEventId: newEvent.id,
      }));
      notify(`Draft event "${newEvent.title}" created locally.`);
    }
    setShowCreateModal(false);
    setForm({ title: "", subtitle: "INTRA ACC CARNIVAL", logoDataUrl: "/brand/acc-logo.png", cloneFromId: "" });
  };

  const handleOpenInAdmin = (eventId) => {
    setStore((prev) => ({ ...prev, editingEventId: eventId }));
    const ev = events.find((x) => x.id === eventId);
    notify(`Now editing "${ev?.title}".`);
  };

  const handleActivate = async (eventId) => {
    if (activeEvent && activeEvent.gameClock?.status === "running") {
      notify("Cannot switch active event while a game clock is running! Pause or reset the clock first.");
      return;
    }
    try {
      await fetch("/api/admin.php?action=activate-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId }),
      });
    } catch {}
    setStore((prev) => ({
      ...prev,
      activeEventId: eventId,
      editingEventId: eventId,
      events: prev.events.map((ev) => ({
        ...ev,
        status: ev.id === eventId ? "active" : ev.status === "active" ? "archived" : ev.status,
      })),
    }));
    const ev = events.find((x) => x.id === eventId);
    notify(`🟢 "${ev?.title}" is now the LIVE active event for contestants!`);
  };

  const handleDeactivate = async () => {
    if (activeEvent?.gameClock?.status === "running") {
      notify("Pause or reset the running game clock before deactivating.");
      return;
    }
    try {
      await fetch("/api/admin.php?action=deactivate-events", { method: "POST" });
    } catch {}
    setStore((prev) => ({
      ...prev,
      activeEventId: null,
      events: prev.events.map((ev) =>
        ev.id === prev.activeEventId ? { ...ev, status: "archived" } : ev
      ),
    }));
    notify("Event deactivated. Contestants now see the standby screen.");
  };

  const handleUpdateBranding = (field, value) => {
    if (!editingEvent) return;
    setStore((prev) => ({
      ...prev,
      events: prev.events.map((ev) =>
        ev.id === editingEvent.id ? { ...ev, [field]: value } : ev
      ),
    }));
  };

  return (
    <div className="events-manager-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">MULTI-EVENT PLATFORM</span>
          <h1>Events & Branding</h1>
          <p>Create reusable events, customize contestant-facing logo & title, and keep one event active at a time.</p>
        </div>
        <button className="primary-btn" onClick={() => setShowCreateModal(true)}>
          + Create New Event
        </button>
      </div>

      {/* Currently Selected Event Branding Card */}
      {editingEvent && (
        <div className="card" style={{ marginBottom: "20px" }}>
          <div className="card-heading">
            <div>
              <span className="eyebrow">CURRENTLY EDITING ({editingEvent.status.toUpperCase()})</span>
              <h2>Contestant-Facing Branding: {editingEvent.title}</h2>
            </div>
            <img
              src={editingEvent.logoDataUrl || "/brand/acc-logo.png"}
              alt={editingEvent.title}
              style={{ height: "44px", width: "auto", borderRadius: "8px", objectFit: "contain", background: "#fff", padding: "4px", border: "1px solid #e2e8f0" }}
            />
          </div>
          <div className="verify-fields">
            <div>
              <label>Event Title (Shown to Contestants)</label>
              <input
                value={editingEvent.title}
                onChange={(e) => handleUpdateBranding("title", e.target.value)}
              />
            </div>
            <div>
              <label>Event Subtitle</label>
              <input
                value={editingEvent.subtitle}
                onChange={(e) => handleUpdateBranding("subtitle", e.target.value)}
              />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label>Upload Event Logo (Auto-compressed for offline phones)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleLogoFile(e, (url) => handleUpdateBranding("logoDataUrl", url))}
              />
            </div>
          </div>
        </div>
      )}

      {/* Events List */}
      <div className="card matrix-table-card">
        <div className="table-scroll">
          <table className="allocation-table">
            <thead>
              <tr>
                <th>EVENT</th>
                <th>MISSIONS</th>
                <th>TEAMS</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => {
                const isEditing = ev.id === store.editingEventId;
                const isActive = ev.id === store.activeEventId;
                return (
                  <tr key={ev.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <img
                          src={ev.logoDataUrl || "/brand/acc-logo.png"}
                          alt=""
                          style={{ width: "32px", height: "32px", borderRadius: "6px", objectFit: "contain", border: "1px solid #e2e8f0" }}
                        />
                        <div>
                          <strong>{ev.title}</strong>
                          <small>{ev.subtitle}</small>
                        </div>
                      </div>
                    </td>
                    <td>{(ev.missions || []).length}</td>
                    <td>{(ev.teams || []).length}</td>
                    <td>
                      <span className={`table-status ${isActive ? "playing" : ""}`}>
                        {isActive ? "🟢 ACTIVE" : ev.status === "archived" ? "📦 Archived" : "📝 Draft"}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {!isEditing && (
                          <button className="outline-btn btn-small" onClick={() => handleOpenInAdmin(ev.id)}>
                            Open in Admin
                          </button>
                        )}
                        {isActive ? (
                          <button className="outline-btn btn-small" onClick={handleDeactivate}>
                            Deactivate
                          </button>
                        ) : (
                          <button className="primary-btn btn-small" onClick={() => handleActivate(ev.id)}>
                            Activate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow">NEW EVENT</span>
                <h2>Create Treasure Hunt Event</h2>
              </div>
              <button className="close-btn" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateEvent}>
              <label>Event Title</label>
              <input
                className="token-input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. CS Fest 2027 Treasure Hunt"
                required
                style={{ marginBottom: "12px" }}
              />

              <label>Subtitle</label>
              <input
                className="token-input"
                value={form.subtitle}
                onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                placeholder="e.g. INTRA ACC CARNIVAL"
                style={{ marginBottom: "12px" }}
              />

              <label>Event Logo (Optional)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleLogoFile(e, (url) => setForm({ ...form, logoDataUrl: url }))}
                style={{ marginBottom: "12px" }}
              />

              <label>Clone Missions & Riddles From (Optional)</label>
              <select
                className="verify-team-select"
                value={form.cloneFromId}
                onChange={(e) => setForm({ ...form, cloneFromId: e.target.value })}
              >
                <option value="">Start fresh (Default Mission 1–5, empty bank)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    Clone from: {ev.title} ({(ev.missions || []).length} missions, {(ev.riddleBank || []).length} riddles)
                  </option>
                ))}
              </select>

              <div className="token-line modal-actions">
                <button className="primary-btn" type="submit">Create Draft Event</button>
                <button className="outline-btn" type="button" onClick={() => setShowCreateModal(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
