import React, { useEffect, useMemo, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { QRCodeCanvas } from "qrcode.react";
import { createVictoryProof } from "./core/crypto.js";
import { scoreFor, processScan } from "./core/stateMachine.js";
import { enqueueScan, flushQueue, loadQueue } from "./core/syncQueue.js";
import { AdminPortal } from "./components/admin/AdminPortal.jsx";
import { loadStore, saveStore } from "./core/adminStore.js";

function App() {
  const [store, setStore] = useState(loadStore);
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("acc_auth_user")) || null; } catch { return null; }
  });
  const [page, setPage] = useState(() => (user?.role === "admin" ? "admin" : "dashboard"));
  const [toast, setToast] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [adminMode, setAdminMode] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== "undefined" ? navigator.onLine : true));
  const [pendingSyncCount, setPendingSyncCount] = useState(() => loadQueue().filter((s) => !s.synced).length);
  const [unlockBanner, setUnlockBanner] = useState("");
  const [clockNow, setClockNow] = useState(() => Date.now());

  useEffect(() => saveStore(store), [store]);
  useEffect(() => {
    if (user) localStorage.setItem("acc_auth_user", JSON.stringify(user));
    else localStorage.removeItem("acc_auth_user");
  }, [user]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const activeEvent = store.events.find((e) => e.id === store.activeEventId) || null;
  const editingEvent = store.events.find((e) => e.id === store.editingEventId) || activeEvent || store.events[0] || null;
  const saveTimerRef = useRef(null);

  const loadAdminFromServer = async () => {
    if (saveTimerRef.current) return;
    try {
      const res = await fetch("/api/admin.php?action=bootstrap");
      if (!res.ok) return;
      const body = await res.json();
      if (saveTimerRef.current) return;
      if (body?.ok && Array.isArray(body.events)) {
        setStore((prev) => {
          const prevSnapById = new Map(
            prev.events.map((pe) => [pe.id, pe.printedSnapshots || {}])
          );
          const mergedEvents = body.events.map((be) => ({
            ...be,
            printedSnapshots:
              Object.keys(be.printedSnapshots || {}).length > 0
                ? be.printedSnapshots
                : prevSnapById.get(be.id) || {},
          }));
          return {
            events: mergedEvents,
            activeEventId: body.activeEventId || null,
            editingEventId:
              mergedEvents.some((e) => e.id === prev.editingEventId)
                ? prev.editingEventId
                : body.activeEventId || mergedEvents[0]?.id || null,
          };
        });
      }
    } catch {
      // Offline: keep cached store
    }
  };

  const loadGameFromServer = async () => {
    try {
      const res = await fetch("/api/game.php");
      if (!res.ok) return;
      const body = await res.json();
      if (!body?.ok) return;
      if (!body.activeEvent) {
        setStore((prev) => ({
          ...prev,
          activeEventId: null,
          events: prev.events.map((e) => (e.status === "active" ? { ...e, status: "archived" } : e)),
        }));
        return;
      }
      const srvEv = body.activeEvent;
      setStore((prev) => {
        const existingEv = prev.events.find((e) => e.id === srvEv.id);
        const pendingQueue = loadQueue().filter((q) => !q.synced);
        const isStandbyReset =
          srvEv.gameClock?.status === "idle" &&
          (srvEv.teams || []).every((st) => (st.completed || []).length === 0);
        const mergedTeams = (srvEv.teams || []).map((srvTeam) => {
          const localTeam = existingEv?.teams?.find((t) => t.id === srvTeam.id);
          if (!localTeam || isStandbyReset) return srvTeam;
          const pendingStages = pendingQueue
            .filter((q) => q.teamId === srvTeam.id)
            .map((q) => q.stageId);
          const mergedCompleted = Array.from(
            new Set([...(srvTeam.completed || []), ...pendingStages])
          );
          return {
            ...srvTeam,
            completed: mergedCompleted,
            riddleOverrides: {
              ...(localTeam.riddleOverrides || {}),
              ...(srvTeam.riddleOverrides || {}),
            },
            finishedAt: localTeam.finishedAt || srvTeam.finishedAt,
          };
        });
        const mergedEv = existingEv
          ? {
              ...existingEv,
              ...srvEv,
              teams: mergedTeams.length ? mergedTeams : srvEv.teams,
            }
          : srvEv;
        const merged = existingEv
          ? prev.events.map((e) => (e.id === srvEv.id ? mergedEv : e))
          : [...prev.events, mergedEv];
        return {
          ...prev,
          activeEventId: srvEv.id,
          events: merged,
        };
      });
    } catch {
      // Offline: keep cached activeEvent
    }
  };

  const scheduleSaveEvent = (ev) => {
    if (!ev || user?.role !== "admin" || user?.adminRole !== "super") return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/admin.php?action=save-event", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: ev }),
        });
        const body = await res.json().catch(() => ({}));
        saveTimerRef.current = null;
        if (res.ok && body?.ok && body.event) {
          // Sync any newly assigned DB mission IDs back quietly
          setStore((prev) => ({
            ...prev,
            events: prev.events.map((x) => (x.id === body.event.id ? body.event : x)),
          }));
        }
      } catch {
        saveTimerRef.current = null;
        // Ignore transient offline error
      }
    }, 500);
  };

  const updateEventById = (eventId, updater) => {
    setStore((prev) => {
      let updatedEv = null;
      const nextEvents = prev.events.map((ev) => {
        if (ev.id !== eventId) return ev;
        updatedEv = typeof updater === "function" ? updater(ev) : updater;
        return updatedEv;
      });
      if (updatedEv) scheduleSaveEvent(updatedEv);
      return { ...prev, events: nextEvents };
    });
  };

  const notify = (message) => setToast(message);

  // Background Opportunistic Sync
  const triggerSync = async () => {
    if (!navigator.onLine) {
      notify("Offline: Scans are saved safely on this device.");
      return;
    }
    const res = await flushQueue("/api/sync.php");
    setPendingSyncCount(loadQueue().filter((s) => !s.synced).length);
    if (res.count > 0) {
      notify(`Synced ${res.count} checkpoint(s) with leaderboard.`);
    }
  };

  const refreshSession = async () => {
    try {
      const meRes = await fetch("/api/auth.php?action=me");
      if (meRes.ok) {
        const me = await meRes.json();
        if (me?.ok && me.user) {
          if (me.user.type === "admin") {
            setUser({ role: "admin", adminRole: me.user.role, username: me.user.username });
            loadAdminFromServer();
          } else if (me.user.type === "team") {
            setUser({ role: "team", teamId: me.user.teamId });
            loadGameFromServer();
          }
          return;
        }
      }
      const rt = localStorage.getItem("acc_refresh_token");
      if (!rt) {
        loadGameFromServer();
        return;
      }
      const rfRes = await fetch("/api/auth.php?action=refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (rfRes.ok) {
        const rf = await rfRes.json();
        if (rf?.ok && rf.user) {
          if (rf.refreshToken) localStorage.setItem("acc_refresh_token", rf.refreshToken);
          if (rf.user.type === "admin") {
            setUser({ role: "admin", adminRole: rf.user.role, username: rf.user.username });
            loadAdminFromServer();
          } else if (rf.user.type === "team") {
            setUser({ role: "team", teamId: rf.user.teamId });
            loadGameFromServer();
          }
        }
      } else if (rfRes.status === 401) {
        localStorage.removeItem("acc_refresh_token");
        setUser(null);
        loadGameFromServer();
      }
    } catch {
      // Offline: keep remembered localStorage user until back online
    }
  };

  useEffect(() => {
    refreshSession();
  }, []);

  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); refreshSession(); triggerSync(); };
    const handleOffline = () => { setIsOnline(false); };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const interval = setInterval(() => { if (navigator.onLine) triggerSync(); }, 25000);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearInterval(interval);
    };
  }, []);

  const currentTeam = activeEvent?.teams?.find((t) => t.id === user?.teamId) || null;

  const getDeviceId = () => {
    let id = localStorage.getItem("acc_device_uuid");
    if (!id) {
      id = `DEV-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      localStorage.setItem("acc_device_uuid", id);
    }
    return id;
  };

  const login = async (event) => {
    event.preventDefault();
    if (adminMode) {
      try {
        const res = await fetch("/api/auth.php?action=admin-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: loginId.trim(), password }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.ok) {
          if (body.refreshToken) localStorage.setItem("acc_refresh_token", body.refreshToken);
          setUser({ role: "admin", adminRole: body.user.role, username: body.user.username });
          setPage("admin");
          setPassword("");
          loadAdminFromServer();
        } else {
          notify(body.error || "Incorrect admin credentials.");
        }
      } catch {
        notify("Cannot reach authentication server (/api/auth.php).");
      }
      return;
    }

    if (!activeEvent) {
      notify("No active Treasure Hunt right now.");
      return;
    }

    // Request camera permission immediately inside the login tap gesture (required by iOS Safari & avoids mid-race popups on Android)
    let cameraPermPromise = null;
    if (navigator.mediaDevices?.getUserMedia) {
      cameraPermPromise = navigator.mediaDevices
        .getUserMedia({ video: { facingMode: { ideal: "environment" } } })
        .then((stream) => {
          stream.getTracks().forEach((t) => t.stop());
          return { ok: true };
        })
        .catch((err) => ({ ok: false, name: err?.name || "" }));
    }

    try {
      const res = await fetch("/api/auth.php?action=team-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: loginId.trim(),
          password,
          deviceId: getDeviceId(),
          deviceModel: navigator.platform || "Mobile Browser",
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) {
        if (body.refreshToken) localStorage.setItem("acc_refresh_token", body.refreshToken);
        setUser({ role: "team", teamId: body.user.teamId });
        setPage("dashboard");
        setPassword("");
        loadGameFromServer();
        if (cameraPermPromise) {
          const camRes = await cameraPermPromise;
          if (!camRes.ok) {
            notify("Camera permission blocked. On iPhone, open in Safari (not Messenger/WhatsApp) and allow Camera.");
          }
        }
      } else {
        notify(body.error || "Team ID or password is incorrect.");
      }
    } catch {
      notify("Cannot reach authentication server (/api/auth.php).");
    }
  };

  const logout = () => {
    fetch("/api/auth.php?action=logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem("acc_refresh_token");
    setUser(null);
    setPage("dashboard");
    setAdminMode(false);
    setLoginId("");
    setPassword("");
  };

  useEffect(() => {
    if (!user) return;
    const poll = setInterval(() => {
      if (!navigator.onLine || document.visibilityState === "hidden") return;
      if (user.role === "admin") loadAdminFromServer();
      else if (user.role === "team") loadGameFromServer();
    }, 5000);
    return () => clearInterval(poll);
  }, [user?.role]);

  const setTeamReady = async (isReady) => {
    if (!activeEvent || !currentTeam) return;
    const optimisticAt = isReady ? Date.now() : null;
    updateEventById(activeEvent.id, (ev) => ({
      ...ev,
      teams: (ev.teams || []).map((t) =>
        t.id === currentTeam.id ? { ...t, readyAt: optimisticAt } : t
      ),
    }));
    try {
      const res = await fetch("/api/game.php?action=set-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ready: isReady }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.ok) {
        updateEventById(activeEvent.id, (ev) => ({
          ...ev,
          teams: (ev.teams || []).map((t) =>
            t.id === currentTeam.id ? { ...t, readyAt: body.readyAt } : t
          ),
        }));
      }
    } catch {
      notify("Offline: ready status will sync once reconnected.");
    }
  };

  // Build player-facing stages from activeEvent missions + allocations + riddleBank
  const playerStagesFor = (ev, team) => {
    if (!ev) return [];
    const missions = ev.missions || [];
    const bank = ev.riddleBank || [];
    const teamAllocs = team ? ev.allocations?.[team.id] || {} : {};
    return missions.map((m) => {
      const ridId = teamAllocs[m.id];
      const riddleObj = bank.find((r) => r.id === ridId);
      return {
        id: m.id,
        name: m.name,
        location: riddleObj?.location || m.name,
        riddle: riddleObj?.content || `Complete ${m.name} by scanning the checkpoint QR code.`,
      };
    });
  };

  const completeStage = (scannedToken) => {
    if (!activeEvent || !currentTeam) return { ok: false, message: "Please log in again." };
    const stages = playerStagesFor(activeEvent, currentTeam);
    const result = processScan({
      rawInput: scannedToken,
      team: currentTeam,
      stages,
      allTeams: activeEvent.teams || [],
    });

    if (!result.ok) return result;

    updateEventById(activeEvent.id, (ev) => ({
      ...ev,
      teams: (ev.teams || []).map((t) => (t.id === currentTeam.id ? result.updatedTeam : t)),
    }));

    if (result.scanRecord) {
      enqueueScan(result.scanRecord);
      setPendingSyncCount(loadQueue().filter((s) => !s.synced).length);
    }

    if (navigator.onLine) {
      triggerSync();
    }

    return result;
  };

  const leaderboardEvent = user?.role === "admin" ? editingEvent : activeEvent;
  const currentScoreFor = (team) =>
    scoreFor(team, leaderboardEvent?.missions || [], leaderboardEvent?.penalties || {});
  const leaderboard = useMemo(() => {
    const teams = leaderboardEvent?.teams || [];
    return [...teams].sort(
      (a, b) => currentScoreFor(b) - currentScoreFor(a) || (b.completed?.length || 0) - (a.completed?.length || 0)
    );
  }, [leaderboardEvent]);

  const isAdmin = user?.role === "admin";
  const gameClock = activeEvent?.gameClock;
  useEffect(() => {
    if (!user || isAdmin || gameClock?.status !== "running") return;
    const t = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [user, isAdmin, gameClock?.status]);

  if (!user) {
    return (
      <Login
        activeEvent={activeEvent}
        adminMode={adminMode}
        setAdminMode={setAdminMode}
        loginId={loginId}
        setLoginId={setLoginId}
        password={password}
        setPassword={setPassword}
        login={login}
        toast={toast}
      />
    );
  }

  const brandTitle = isAdmin ? "Treasure Hunt" : activeEvent?.title || "Treasure Hunt";
  const brandSubtitle = isAdmin ? "ACC ORGANIZER" : activeEvent?.subtitle || "AIUB COMPUTER CLUB";
  const brandLogo = isAdmin ? "/brand/acc-logo.png" : activeEvent?.logoDataUrl || "/brand/acc-logo.png";

  let countdownDisplay = "";
  if (!isAdmin && gameClock && (gameClock.status === "running" || gameClock.status === "paused")) {
    const durSec = Math.max(1, Number(gameClock.durationMinutes) || 60) * 60;
    let elapsed = 0;
    if (gameClock.status === "running" && gameClock.startedAt) {
      elapsed = Math.floor((clockNow - gameClock.startedAt) / 1000) - (gameClock.pauseElapsedSeconds || 0);
    } else if (gameClock.status === "paused" && gameClock.pausedAt && gameClock.startedAt) {
      elapsed = Math.floor((gameClock.pausedAt - gameClock.startedAt) / 1000) - (gameClock.pauseElapsedSeconds || 0);
    }
    const rem = Math.max(0, durSec - Math.max(0, elapsed));
    countdownDisplay = `${String(Math.floor(rem / 60)).padStart(2, "0")}:${String(rem % 60).padStart(2, "0")}`;
  }

  const topbarStatusLabel = !activeEvent
    ? "STANDBY"
    : gameClock?.status === "idle"
    ? "STANDBY"
    : gameClock?.status === "paused"
    ? "PAUSED"
    : gameClock?.status === "finished"
    ? "ENDED"
    : "LIVE";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <img src={brandLogo} alt={brandTitle} />
          </div>
          <div>
            <b>{brandTitle}</b>
            <small>{brandSubtitle}</small>
          </div>
        </div>
        <div className="side-label">{isAdmin ? "ORGANIZER" : "PLAYER MENU"}</div>
        {isAdmin ? (
          <>
            <SideButton active={page === "admin"} onClick={() => setPage("admin")} icon="⚡">
              Dashboard
            </SideButton>
            <SideButton active={page === "leaderboard"} onClick={() => setPage("leaderboard")} icon="♛">
              Leaderboard
            </SideButton>
          </>
        ) : (
          <>
            <SideButton
              active={page === "dashboard"}
              onClick={() => setPage("dashboard")}
              icon="⌂"
            >
              Dashboard
            </SideButton>
            <SideButton
              active={page === "scan"}
              onClick={() => {
                setUnlockBanner("");
                setPage("scan");
              }}
              icon="▦"
            >
              Scan QR code
            </SideButton>
          </>
        )}
        <div className="sidebar-bottom">
          <div className="help-card">
            <span>✦</span>
            <b>Need a hint?</b>
            <small>Visit the event control desk for help.</small>
          </div>
          <button className="nav-item logout" onClick={logout}>
            <span>↪</span> Log out
          </button>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand">
            <img src={brandLogo} alt="" style={{ height: "18px", verticalAlign: "middle", marginRight: "6px" }} />
            <b>{brandTitle}</b>
          </div>
          <div className="event-label">
            <span className="live-dot"></span> {topbarStatusLabel}
            {countdownDisplay && <span className="player-timer-pill">⏱ {countdownDisplay}</span>}
          </div>
          <button
            className={`sync-pill ${isOnline ? (pendingSyncCount > 0 ? "syncing" : "online") : "offline"}`}
            onClick={triggerSync}
            title="Click to sync offline scans"
          >
            <span className="dot"></span>
            {isOnline ? (pendingSyncCount > 0 ? `Sync (${pendingSyncCount})` : "Synced") : `Offline (${pendingSyncCount})`}
          </button>
          <div className="profile">
            <div className="avatar">{isAdmin ? "A" : currentTeam?.name?.[0] || "T"}</div>
            <div>
              <b>{isAdmin ? "Organizer" : currentTeam?.name || "Guest"}</b>
              <small>{isAdmin ? "Admin account" : currentTeam?.id || ""}</small>
            </div>
          </div>
          <button className="topbar-logout" onClick={logout} title="Log out">↪</button>
        </header>
        <div className="content">
          {isAdmin ? (
            page === "leaderboard" ? (
              <Leaderboard
                eventId={editingEvent?.id}
                teams={leaderboard}
                scoreFor={currentScoreFor}
                missions={editingEvent?.missions || []}
              />
            ) : (
              <AdminPortal
                user={user}
                store={store}
                setStore={setStore}
                editingEvent={editingEvent}
                updateEditingEvent={(updater) => editingEvent && updateEventById(editingEvent.id, updater)}
                notify={notify}
              />
            )
          ) : !activeEvent ? (
            <div className="card empty-state-card">
              <span>⏳</span>
              <h2>No Active Treasure Hunt</h2>
              <p>There is no active event right now. Please check back with the ACC Control Desk.</p>
            </div>
          ) : page === "scan" ? (
            <Scanner
              stages={playerStagesFor(activeEvent, currentTeam)}
              currentTeam={currentTeam}
              completeStage={completeStage}
              onScanSuccess={(res) => {
                setUnlockBanner(res.message);
                setPage("dashboard");
                window.scrollTo?.({ top: 0, behavior: "smooth" });
              }}
              setPage={setPage}
            />
          ) : (
            <Dashboard
              team={currentTeam}
              stages={playerStagesFor(activeEvent, currentTeam)}
              score={currentScoreFor(currentTeam)}
              gameClock={activeEvent.gameClock}
              unlockBanner={unlockBanner}
              onDismissBanner={() => setUnlockBanner("")}
              onToggleReady={setTeamReady}
              setPage={(nextPage) => {
                if (nextPage === "scan") setUnlockBanner("");
                setPage(nextPage);
              }}
            />
          )}
        </div>
        {!isAdmin && activeEvent && (
          <nav className="mobile-bottom-nav" aria-label="Player navigation">
            <button
              type="button"
              className={`mobile-nav-btn ${page !== "scan" ? "active" : ""}`}
              onClick={() => setPage("dashboard")}
            >
              <span>⌂</span>
              <small>Dashboard</small>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${page === "scan" ? "active" : ""}`}
              onClick={() => {
                setUnlockBanner("");
                setPage("scan");
              }}
            >
              <span>▦</span>
              <small>Scan QR</small>
            </button>
          </nav>
        )}
        {toast && <div className="toast">{toast}</div>}
      </main>
    </div>
  );
}

function SideButton({ active, onClick, icon, children }) {
  return (
    <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>
      <span>{icon}</span>
      {children}
    </button>
  );
}

function Login({ activeEvent, adminMode, setAdminMode, loginId, setLoginId, password, setPassword, login, toast }) {
  const eventLogo = activeEvent?.logoDataUrl || "/brand/acc-logo.png";
  const eventTitle = activeEvent?.title || "Treasure Hunt";
  const missionCount = activeEvent?.missions?.length || 0;

  return (
    <div className="login-screen">
      <div className="login-left">
        <div className="login-logos">
          <img src="/brand/aiub-logo.png" alt="AIUB logo" />
          <span></span>
          <img src="/brand/acc-logo.png" alt="AIUB Computer Club logo" />
        </div>
        <div className="login-copy">
          {activeEvent && (
            <div style={{ background: "#fff", display: "table", padding: "7px 12px", borderRadius: "12px", marginBottom: "8px" }}>
              <img src={eventLogo} alt={eventTitle} className="jarvis-badge-logo" />
            </div>
          )}
          <span className="eyebrow light">{activeEvent ? eventTitle.toUpperCase() : "AIUB COMPUTER CLUB"}</span>
          <h1>
            Think fast.
            <br />
            <em>Find the treasure.</em>
          </h1>
          <p>Follow the clues, explore your campus and work together to reach the final checkpoint.</p>
          <div className="login-features">
            <span><i>✦</i>{missionCount ? `${missionCount} missions` : "Campus hunt"}</span>
            <span><i>♟</i>Team challenge</span>
            <span><i>♛</i>Live leaderboard</span>
          </div>
        </div>
        <div className="login-footer">
          <img src="/brand/acc-logo.png" alt="" /> Organized by AIUB Computer Club
        </div>
      </div>
      <div className="login-right">
        <div className="login-form-wrap">
          <div className="form-top">
            <span className="eyebrow">WELCOME BACK</span>
            <h2>{adminMode ? "Organizer login" : "Team login"}</h2>
            <p>
              {adminMode
                ? "Sign in to manage events, missions, participants and live race progress."
                : activeEvent
                ? `Enter your team credentials for ${eventTitle}.`
                : "No active Treasure Hunt right now. Organizers can sign in below."}
            </p>
          </div>
          {toast && <div className="inline-toast">{toast}</div>}
          {(adminMode || activeEvent) ? (
            <form onSubmit={login}>
              <label>{adminMode ? "Username" : "Team ID"}</label>
              <input
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder={adminMode ? "Enter organizer username" : "e.g. THT-001"}
                autoComplete="username"
              />
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
              />
              <button className="primary-btn full-btn">
                {adminMode ? "Sign in as organizer" : "Enter the game"} <span>→</span>
              </button>
            </form>
          ) : (
            <div className="demo-credentials">
              <b>STANDBY</b>
              <p>Waiting for organizers to activate the next Treasure Hunt event.</p>
            </div>
          )}
          <button
            className="text-button"
            onClick={() => {
              setAdminMode(!adminMode);
              setLoginId("");
              setPassword("");
            }}
          >
            {adminMode ? "← Back to team login" : "Organizer? Sign in here"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Dashboard({ team, stages, score, gameClock, unlockBanner, onDismissBanner, onToggleReady, setPage }) {
  if (!team) return <div className="panel">Team not found. Please log out and sign in again.</div>;
  const total = stages.length;
  const done = (team.completed || []).length;
  const next = stages.find((s) => !(team.completed || []).includes(s.id));
  const isWaitingKickoff = gameClock?.status === "idle" && done === 0;
  const isFinished = total > 0 && done >= total;
  const isReady = Boolean(team.readyAt);
  const victoryProof = isFinished ? createVictoryProof(team, team.completed, team.finishedAt || Date.now()) : "";

  return (
    <>
      {unlockBanner && (
        <div className="unlock-banner">
          <span>🎉 {unlockBanner}</span>
          <button type="button" onClick={onDismissBanner} aria-label="Dismiss">✕</button>
        </div>
      )}
      <div className="page-intro">
        <div>
          <span className="eyebrow">YOUR MISSION STARTS HERE</span>
          <h1>
            Welcome, {team.name} <span className="wave">✦</span>
          </h1>
          <p>Stay sharp, work together and follow every clue to the treasure.</p>
        </div>
        <div className="team-pill">
          <span className="team-icon">♟</span>
          <div>
            <small>YOUR TEAM</small>
            <b>{team.id}</b>
          </div>
        </div>
      </div>
      <div className="stat-grid">
        <Stat icon="⌖" label="Mission" value={`${Math.min(done + 1, total)} / ${total}`} detail="Keep moving" />
        <Stat icon="✓" label="Cleared" value={`${done} / ${total}`} detail="Missions" />
        <Stat icon="♛" label="Points" value={score} detail="1 pt each" />
      </div>
      <div className="dashboard-grid">
        <section className="card next-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">UP NEXT</span>
              <h2>{isWaitingKickoff ? "Waiting for Kickoff" : next ? next.name : "Treasure completed!"}</h2>
            </div>
            <span className="clue-icon">{isWaitingKickoff ? "⏱" : "✧"}</span>
          </div>
          {isWaitingKickoff ? (
            <div>
              <div className="riddle-text">
                Your team is checked in! Mission 1 will unlock automatically here as soon as the organizers start the hunt.
              </div>
              <div
                style={{
                  marginTop: "14px",
                  padding: "14px 16px",
                  borderRadius: "12px",
                  background: isReady ? "#ecfdf5" : "#fffbeb",
                  border: `1px solid ${isReady ? "#a7f3d0" : "#fde68a"}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <b style={{ fontSize: "13px", color: isReady ? "#065f46" : "#92400e", display: "block" }}>
                    {isReady ? "✓ Team Ready!" : "Are all team members gathered?"}
                  </b>
                  <small style={{ fontSize: "11px", color: isReady ? "#047857" : "#b45309" }}>
                    {isReady
                      ? "Organizers can see you're ready. Hang tight for kickoff!"
                      : "Tap Ready so the organizers know your team is set to start."}
                  </small>
                </div>
                {isReady ? (
                  <button
                    type="button"
                    className="outline-btn btn-small"
                    onClick={() => onToggleReady?.(false)}
                  >
                    Not Ready Yet
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary-btn ready-cta-btn"
                    onClick={() => onToggleReady?.(true)}
                  >
                    ✓ Mark Team Ready
                  </button>
                )}
              </div>
            </div>
          ) : next ? (
            <>
              <div className="riddle-text">{team.riddleOverrides?.[next.id] ?? next.riddle}</div>
              <div className="clue-meta">
                <span>♛ 1 point</span>
              </div>
              <button className="primary-btn" onClick={() => setPage("scan")}>
                Scan checkpoint QR <span>→</span>
              </button>
            </>
          ) : (
            <div className="victory-card">
              <span>🏆</span>
              <h2>Treasure Hunt Complete!</h2>
              <p>Grab the physical treasure item (if you're first!) and bring this device showing your Victory QR to the Finish Desk!</p>
              <div className="victory-qr-wrap">
                <QRCodeCanvas value={victoryProof} size={160} level="H" includeMargin />
              </div>
              <div className="victory-note">
                OFFICIAL FINISH CODE: {team.id} · {done}/{total} CLEARED
              </div>
            </div>
          )}
        </section>
        <section className="card team-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">THE CREW</span>
              <h2>Your team members</h2>
            </div>
            <span className="count-pill">{String((team.members || []).length).padStart(2, "0")} MEMBERS</span>
          </div>
          <div className="member-list">
            {(team.members || []).map((m, i) => (
              <div className="member-row" key={m.id}>
                <div className={`member-avatar color-${(i % 5) + 1}`}>
                  {m.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}
                </div>
                <div className="member-info">
                  <b>{m.name}</b>
                  <small>{m.id}</small>
                </div>
                <span className="member-check">{done > i ? "✓" : "•"}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="card progress-card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">YOUR JOURNEY</span>
            <h2>Mission progress</h2>
          </div>
          <b className="progress-percent">{total > 0 ? Math.round((done / total) * 100) : 0}%</b>
        </div>
        <div className="progress-bar">
          <span style={{ width: `${total > 0 ? (done / total) * 100 : 0}%` }} />
        </div>
      </section>
    </>
  );
}

function Stat({ icon, label, value, detail }) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <i>{icon}</i>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function Scanner({ stages, currentTeam, completeStage, onScanSuccess, setPage }) {
  const [scanResult, setScanResult] = useState(null);
  const [camera, setCamera] = useState(false);
  const [starting, setStarting] = useState(false);
  const qrInstanceRef = useRef(null);
  const handledRef = useRef(false);
  const completeStageRef = useRef(completeStage);
  completeStageRef.current = completeStage;
  const onScanSuccessRef = useRef(onScanSuccess);
  onScanSuccessRef.current = onScanSuccess;

  const stopCamera = async () => {
    const inst = qrInstanceRef.current;
    qrInstanceRef.current = null;
    setCamera(false);
    setStarting(false);
    if (inst) {
      try {
        if (inst.isScanning) await inst.stop();
      } catch {}
      try {
        inst.clear();
      } catch {}
    }
  };

  useEffect(() => {
    return () => {
      const inst = qrInstanceRef.current;
      qrInstanceRef.current = null;
      if (inst) {
        try {
          if (inst.isScanning) inst.stop().then(() => inst.clear()).catch(() => {});
          else inst.clear();
        } catch {}
      }
    };
  }, []);

  const startCamera = async () => {
    if (starting || camera) return;
    setScanResult(null);
    setStarting(true);
    setCamera(true);
    handledRef.current = false;

    try {
      const qr = new Html5Qrcode("qr-reader", {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      qrInstanceRef.current = qr;

      const onDecoded = (decoded) => {
        if (handledRef.current) return;
        handledRef.current = true;
        let raw = decoded;
        try {
          if (decoded.includes("token=")) raw = new URL(decoded).searchParams.get("token") || decoded;
        } catch {}
        const result = completeStageRef.current(raw);
        stopCamera();
        if (result?.ok && onScanSuccessRef.current) {
          onScanSuccessRef.current(result);
        } else {
          setScanResult(result);
        }
      };

      const scanConfig = {
        fps: 12,
        qrbox: { width: 230, height: 230 },
        aspectRatio: 1.0,
      };

      try {
        await qr.start({ facingMode: "environment" }, scanConfig, onDecoded, () => {});
      } catch (envErr) {
        // Fallback if device has only front camera or rejects exact constraint
        const cams = await Html5Qrcode.getCameras().catch(() => []);
        if (cams.length > 0) {
          const back = cams.find((c) => /back|rear|environment/i.test(c.label)) || cams[cams.length - 1];
          await qr.start(back.id, scanConfig, onDecoded, () => {});
        } else {
          throw envErr;
        }
      }
      setStarting(false);
    } catch (err) {
      await stopCamera();
      const msg = String(err?.message || err || "");
      const isInAppOrDenied =
        /NotAllowedError|Permission|denied|not allowed/i.test(msg);
      setScanResult({
        ok: false,
        message: isInAppOrDenied
          ? "Camera permission blocked. On iPhone: open this link in Safari (not Messenger/WhatsApp in-app browser) and allow Camera in Settings."
          : `Could not open camera (${msg || "unknown error"}).`,
      });
    }
  };

  const doneCount = currentTeam?.completed?.length || 0;

  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">CHECKPOINT VALIDATION</span>
          <h1>Scan & discover</h1>
          <p>Scan the QR code at your current location to unlock the next clue.</p>
        </div>
        <div className="stage-chip">
          MISSION {String(Math.min(doneCount + 1, stages.length || 1)).padStart(2, "0")} / {String(stages.length).padStart(2, "0")}
        </div>
      </div>
      <div className="scanner-layout">
        <section className="card scanner-main">
          <div className="scanner-title">
            <div className="scanner-icon">▦</div>
            <div>
              <h2>QR code scanner</h2>
              <p>Point your camera at the checkpoint QR code.</p>
            </div>
          </div>
          <div className="scanner-window">
            <div
              id="qr-reader"
              style={{
                width: "100%",
                maxWidth: "360px",
                display: camera ? "block" : "none",
              }}
            />
            {!camera && (
              <div className="scanner-placeholder">
                <div className="scan-frame"><span>▦</span></div>
                <b>Ready to scan?</b>
                <small>Works 100% offline! On iPhone, use Safari for camera access.</small>
                <button className="primary-btn" onClick={startCamera} disabled={starting}>
                  {starting ? "Opening camera..." : "Open camera scanner"}
                </button>
              </div>
            )}
          </div>
          {camera && (
            <button className="outline-btn full-btn" type="button" onClick={stopCamera}>
              ✕ Close Camera
            </button>
          )}
          {scanResult && (
            <div className={`scan-feedback ${scanResult.ok ? "good" : "bad"}`}>
              {scanResult.ok ? "✓" : "!"} {scanResult.message}
              {scanResult.ok && <button onClick={() => setPage("dashboard")}> View dashboard →</button>}
            </div>
          )}
        </section>
        <aside className="card scan-help">
          <span className="eyebrow">HOW IT WORKS</span>
          <h2>Two simple steps</h2>
          <div className="how-row"><span>01</span><div><b>Find the checkpoint</b><small>Use the riddle on your dashboard to locate the QR code.</small></div></div>
          <div className="how-row"><span>02</span><div><b>Scan the QR code</b><small>Works completely offline. Next riddle is unlocked instantly upon scanning.</small></div></div>
        </aside>
      </div>
    </>
  );
}

function Leaderboard({ eventId, teams, scoreFor, missions }) {
  const [liveRows, setLiveRows] = useState(null);
  const [liveTotal, setLiveTotal] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  useEffect(() => {
    let active = true;
    const fetchLive = async () => {
      if (!navigator.onLine) return;
      try {
        const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : "";
        const res = await fetch(`/api/leaderboard.php${qs}`);
        if (!res.ok) return;
        const body = await res.json();
        if (active && body?.ok && Array.isArray(body.leaderboard)) {
          setLiveRows(body.leaderboard);
          setLiveTotal(body.totalMissions ?? missions.length);
          setLastUpdated(Date.now());
        }
      } catch {
        // Offline: keep fallback
      }
    };

    fetchLive();
    const timer = setInterval(fetchLive, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [eventId, missions.length]);

  const total = liveTotal ?? missions.length;
  const rows = liveRows
    ? liveRows
    : teams.map((t, i) => ({
        rank: i + 1,
        id: t.id,
        name: t.name,
        completedCount: (t.completed || []).length,
        totalMissions: missions.length,
        points: scoreFor(t),
      }));

  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">THE RACE TO THE TREASURE</span>
          <h1>Leaderboard</h1>
          <p>
            See how every team is performing in the hunt.
            {lastUpdated ? " · Auto-updating live every 5s" : ""}
          </p>
        </div>
        <div className="stage-chip">LIVE RANKING</div>
      </div>
      <section className="card table-card">
        <div className="table-heading">
          <div>
            <h2>Team standings</h2>
            <p>Ranked by points and completed missions.</p>
          </div>
          <span className="count-pill">{rows.length} TEAMS</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>RANK</th>
                <th>TEAM</th>
                <th>MISSIONS</th>
                <th>POINTS</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, i) => {
                const done = t.completedCount ?? 0;
                const rowTotal = t.totalMissions ?? total;
                const isDone = rowTotal > 0 && done >= rowTotal;
                return (
                  <tr key={t.id}>
                    <td><span className={`rank rank-${i + 1}`}>{String(t.rank ?? i + 1).padStart(2, "0")}</span></td>
                    <td><b>{t.name}</b><small>{t.id}</small></td>
                    <td>{done} / {rowTotal}</td>
                    <td><b>{t.points}</b></td>
                    <td>
                      <span className={`table-status ${isDone ? "finished" : "playing"}`}>
                        {isDone ? "Completed" : "In progress"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export default App;
