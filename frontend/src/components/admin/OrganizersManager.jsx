import React, { useEffect, useState } from "react";

export function OrganizersManager({ currentUsername, notify }) {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");

  const loadAdmins = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin.php?action=admins");
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setAdmins(data.admins || []);
      } else {
        notify(data.error || "Could not load organizer accounts.");
      }
    } catch {
      notify("Offline or server unreachable.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!username.trim() || password.length < 6) {
      notify("Username and password (min 6 characters) are required.");
      return;
    }
    try {
      const res = await fetch("/api/admin.php?action=create-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password, role }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        notify(`Organizer "${username.trim()}" (${role}) saved.`);
        setUsername("");
        setPassword("");
        setRole("operator");
        loadAdmins();
      } else {
        notify(data.error || "Failed to save organizer.");
      }
    } catch {
      notify("Network error while saving organizer.");
    }
  };

  const handleDelete = async (admin) => {
    if (!window.confirm(`Delete organizer "${admin.username}"?`)) return;
    try {
      const res = await fetch("/api/admin.php?action=delete-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: admin.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        notify(`Organizer "${admin.username}" deleted.`);
        loadAdmins();
      } else {
        notify(data.error || "Failed to delete organizer.");
      }
    } catch {
      notify("Network error while deleting organizer.");
    }
  };

  return (
    <div className="organizers-manager-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">ACCESS CONTROL</span>
          <h1>Organizer Accounts</h1>
          <p>Create or update Super Admin and Desk Operator accounts for your event crew.</p>
        </div>
        <span className="stage-chip">{admins.length} ACCOUNTS</span>
      </div>

      <div className="dashboard-grid">
        <section className="card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">CREATE / UPDATE</span>
              <h2>Add Organizer Account</h2>
            </div>
          </div>
          <form onSubmit={handleCreate}>
            <label>Username</label>
            <input
              className="token-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. desk1"
              required
              style={{ marginBottom: "12px" }}
            />

            <label>Password (min 6 characters)</label>
            <input
              type="password"
              className="token-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter strong password"
              minLength={6}
              required
              style={{ marginBottom: "12px" }}
            />

            <label>Role</label>
            <select
              className="verify-team-select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="operator">📋 Desk Operator (Radar & Finish Verification only)</option>
              <option value="super">⚡ Super Admin (Full Control)</option>
            </select>

            <button className="primary-btn full-btn" type="submit">
              Save Organizer Account →
            </button>
          </form>
        </section>

        <section className="card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">REGISTERED CREW</span>
              <h2>Active Organizers</h2>
            </div>
          </div>

          {loading ? (
            <p style={{ fontSize: "12px", color: "#64748b" }}>Loading accounts...</p>
          ) : admins.length === 0 ? (
            <p style={{ fontSize: "12px", color: "#64748b" }}>No accounts loaded.</p>
          ) : (
            <div className="finish-log-list">
              {admins.map((a) => (
                <div className="finish-log-row" key={a.id}>
                  <div className="finish-info">
                    <strong>{a.username}</strong>
                    <small>{a.role === "super" ? "⚡ Super Admin" : "📋 Desk Operator"}</small>
                  </div>
                  {a.username !== currentUsername ? (
                    <button className="text-button-danger" onClick={() => handleDelete(a)}>
                      Delete
                    </button>
                  ) : (
                    <span className="status-badge success">You</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
