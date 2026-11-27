import React, { useEffect, useMemo, useState } from "react";
import { Html5QrcodeScanner } from "html5-qrcode";
import { QRCodeCanvas } from "qrcode.react";

const initialStages = [
  { id: 1, name: "Library", riddle: "Thousands of stories live here, but silence is the rule. Find the place where knowledge fills the shelves.", location: "Library", points: 10 },
  { id: 2, name: "Permit Office", riddle: "Before an official activity can begin, permission is often needed. Find the office that helps make it possible.", location: "Permit Office", points: 10 },
  { id: 3, name: "Animation Lab", riddle: "Where still images come alive and imagination becomes motion, your next clue is waiting.", location: "Animation Lab", points: 10 },
  { id: 4, name: "Sports Office", riddle: "Before the game begins, permission matters. Find the office connected with sports and football activities.", location: "Sports Office", points: 10 },
  { id: 5, name: "Final Control Desk", riddle: "Your final destination is where the organizers are waiting to verify the treasure.", location: "Final Control Desk", points: 10 },
];
const generateSecret = () => Math.random().toString(36).slice(2,8).toUpperCase() + Math.random().toString(36).slice(2,6).toUpperCase();
// Deterministic one-way hash (cyrb53) so a round's token never reveals the pattern for any other round —
// even knowing your own secret and every round number, you can't compute another round's token from it.
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
const tokenFor = (team, stage) => cyrb53(`${team.secret}:${stage.id}:jarvis5-qr-salt`, 0x4a52).toString(36).toUpperCase().padStart(10,"0").slice(-10);
const riddleFor = (team, stage) => team.riddleOverrides?.[stage.id] ?? stage.riddle;
const stagesFor = (stages, team) => stages.filter(s => !s.teamId || s.teamId === team.id);
const nextStageFor = (stages, team) => stagesFor(stages, team).slice().sort((a,b)=>a.id-b.id).find(s => !team.completed.includes(s.id)) || null;
const demoMembers = [
  { id: "T001-M1", name: "Ayesha Rahman", pin: "1001" },
  { id: "T001-M2", name: "Nafis Ahmed", pin: "1002" },
  { id: "T001-M3", name: "Maliha Islam", pin: "1003" },
  { id: "T001-M4", name: "Samin Hasan", pin: "1004" },
  { id: "T001-M5", name: "Raisa Khan", pin: "1005" },
];
const seedTeams = [
  { id: "THT-001", name: "The Clue Crew", password: "team123", completed: [], members: demoMembers, riddleOverrides: {}, secret: generateSecret() },
  { id: "THT-002", name: "Campus Explorers", password: "team123", completed: [], members: demoMembers.map((m,i)=>({...m,id:`T002-M${i+1}`})), riddleOverrides: {}, secret: generateSecret() },
  { id: "THT-003", name: "The Brainy Bunch", password: "team123", completed: [], members: demoMembers.map((m,i)=>({...m,id:`T003-M${i+1}`})), riddleOverrides: {}, secret: generateSecret() },
];
const seed = () => ({ teams: seedTeams, stages: initialStages, penalties: {} });
function readData() {
  try {
    const parsed = JSON.parse(localStorage.getItem("campusQuestData"));
    if (!parsed) return seed();
    parsed.teams = parsed.teams.map(t => t.secret ? t : {...t, secret: generateSecret()});
    return parsed;
  } catch { return seed(); }
}
function saveData(data) { localStorage.setItem("campusQuestData", JSON.stringify(data)); }
function Icon({ children }) { return <span className="icon">{children}</span>; }

function App() {
  const [data, setData] = useState(readData);
  const [user, setUser] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("campusQuestUser")) || null; } catch { return null; }
  });
  const [page, setPage] = useState("dashboard");
  const [toast, setToast] = useState("");
  const [loginId, setLoginId] = useState("THT-001");
  const [password, setPassword] = useState("team123");
  const [adminMode, setAdminMode] = useState(false);

  useEffect(() => saveData(data), [data]);
  useEffect(() => { if (user) sessionStorage.setItem("campusQuestUser", JSON.stringify(user)); else sessionStorage.removeItem("campusQuestUser"); }, [user]);
  useEffect(() => { if (!toast) return; const t=setTimeout(()=>setToast(""),2600); return ()=>clearTimeout(t); }, [toast]);

  const currentTeam = data.teams.find(t => t.id === user?.teamId);
  const notify = (message) => setToast(message);
  const login = (event) => {
    event.preventDefault();
    if (adminMode) {
      if (loginId === "admin" && password === "admin12345") { setUser({ role: "admin" }); setPage("admin"); }
      else notify("Incorrect admin credentials.");
      return;
    }
    const team = data.teams.find(t => t.id.toLowerCase() === loginId.trim().toLowerCase() && t.password === password);
    if (!team) return notify("Team ID or password is incorrect.");
    setUser({ role: "team", teamId: team.id }); setPage("dashboard");
  };
  const logout = () => { setUser(null); setPage("dashboard"); setAdminMode(false); };
  const updateTeam = (teamId, updater) => setData(old => ({...old, teams: old.teams.map(t => t.id === teamId ? updater(t) : t)}));
  const completeStage = (token) => {
    if (!currentTeam) return { ok:false, message:"Please log in again." };
    const normalized = token.trim().toLowerCase();
    let owner=null, stage=null;
    for (const t of data.teams) for (const s of stagesFor(data.stages, t)) {
      if (tokenFor(t,s).toLowerCase()===normalized) { owner=t; stage=s; break; }
    }
    if (!stage) return { ok:false, message:"That QR code is not recognized." };
    if (owner.id !== currentTeam.id) return { ok:false, message:"This QR code belongs to another team." };
    if (currentTeam.completed.includes(stage.id)) return { ok:false, message:"Your team has already completed this checkpoint." };
    const expectedNext = nextStageFor(data.stages, currentTeam);
    if (!expectedNext || stage.id !== expectedNext.id) return { ok:false, message:"This is not your next checkpoint. Follow the riddles in order." };
    updateTeam(currentTeam.id, t => ({...t, completed:[...t.completed,stage.id]}));
    return { ok:true, message:`Checkpoint ${stage.id} completed! +${stage.points} points.` };
  };
  const addStage = (stage) => {
    const name = stage.name.trim();
    if (!name) return { ok:false, message:"Location name is required." };
    const nextId = data.stages.length ? Math.max(...data.stages.map(s=>s.id))+1 : 1;
    const assignedTeamId = stage.teamId?.trim() || undefined;
    const newStage = { id:nextId, name, location: stage.location?.trim() || name, riddle: stage.riddle.trim(), points: Math.max(1, Number(stage.points)||10), teamId: assignedTeamId };
    setData(old => ({...old, stages:[...old.stages, newStage]}));
    return { ok:true, stage:newStage };
  };
  const deleteStage = (stageId) => {
    setData(old => ({
      ...old,
      stages: old.stages.filter(s=>s.id!==stageId),
      teams: old.teams.map(t=>{
        const { [stageId]:_r, ...riddleOverrides } = t.riddleOverrides||{};
        return {...t, completed:t.completed.filter(id=>id!==stageId), riddleOverrides};
      }),
    }));
  };
  const addTeam = (team) => {
    const id = team.id.trim();
    if (!id) return { ok:false, message:"Team ID is required." };
    if (data.teams.some(t=>t.id.toLowerCase()===id.toLowerCase())) return { ok:false, message:"That team ID already exists." };
    const memberCount = Math.max(1, Math.min(10, Number(team.memberCount)||5));
    const members = Array.from({length:memberCount},(_,i)=>({ id:`${id}-M${i+1}`, name:team.memberNames?.[i]?.trim() || `Member ${i+1}`, pin:String(Math.floor(1000+Math.random()*9000)) }));
    const newTeam = { id, name: team.name.trim()||id, password: team.password.trim()||"team123", completed:[], members, riddleOverrides:{}, secret: generateSecret() };
    setData(old => ({...old, teams:[...old.teams, newTeam]}));
    return { ok:true, team:newTeam };
  };
  const setTeamRiddle = (teamId, stageId, riddle) => {
    updateTeam(teamId, t => ({...t, riddleOverrides:{...(t.riddleOverrides||{}), [stageId]: riddle}}));
  };
  const deleteTeam = (teamId) => {
    setData(old => {
      const { [teamId]:_pen, ...penalties } = old.penalties;
      return { ...old, teams: old.teams.filter(t=>t.id!==teamId), penalties };
    });
  };
  const scoreFor = (team) => team.completed.reduce((sum,id)=>sum+(data.stages.find(s=>s.id===id)?.points||0),0) - (data.penalties[team.id]||0);
  const leaderboard = useMemo(()=>[...data.teams].sort((a,b)=>scoreFor(b)-scoreFor(a)||b.completed.length-a.completed.length),[data]);
  const resetDemo = () => { const fresh=seed();setData(fresh);notify("Demo progress has been reset."); };

  if (!user) return <Login adminMode={adminMode} setAdminMode={setAdminMode} loginId={loginId} setLoginId={setLoginId} password={password} setPassword={setPassword} login={login} toast={toast}/>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><img src="/brand/jarvis-logo.jpg" alt="Jarvis 5.0 logo"/></div><div><b>Jarvis 5.0</b><small>INTRA ACC CARNIVAL</small></div></div>
      <div className="side-label">{user.role === "admin" ? "ORGANIZER" : "PLAYER MENU"}</div>
      {user.role === "admin" ? <>
        <SideButton active={page==="admin"} onClick={()=>setPage("admin")} icon="▦">Overview</SideButton>
        <SideButton active={page==="checkpoints"} onClick={()=>setPage("checkpoints")} icon="⌗">Checkpoints & QR</SideButton>
        <SideButton active={page==="teams"} onClick={()=>setPage("teams")} icon="♟">Teams</SideButton>
        <SideButton active={page==="leaderboard"} onClick={()=>setPage("leaderboard")} icon="♛">Leaderboard</SideButton>
      </> : <>
        <SideButton active={page==="dashboard"} onClick={()=>setPage("dashboard")} icon="⌂">Dashboard</SideButton>
        <SideButton active={page==="scan"} onClick={()=>setPage("scan")} icon="▦">Scan QR code</SideButton>
        <SideButton active={page==="leaderboard"} onClick={()=>setPage("leaderboard")} icon="♛">Leaderboard</SideButton>
      </>}
      <div className="sidebar-bottom"><div className="help-card"><span>✦</span><b>Need a hint?</b><small>Visit the event control desk for help.</small></div><button className="nav-item logout" onClick={logout}><span>↪</span> Log out</button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="mobile-brand"><img src="/brand/jarvis-logo.jpg" alt="" style={{height:"18px",verticalAlign:"middle",marginRight:"6px"}}/><b>Jarvis 5.0</b></div><div className="event-label"><span className="live-dot"></span> EVENT IN PROGRESS</div><div className="profile"><div className="avatar">{user.role==="admin"?"A":currentTeam?.name?.[0]||"T"}</div><div><b>{user.role==="admin"?"Organizer":currentTeam?.name}</b><small>{user.role==="admin"?"Admin account":currentTeam?.id}</small></div></div><button className="topbar-logout" onClick={logout} title="Log out">↪</button></header>
      <div className="content">
        {user.role==="admin" ? (
          page==="checkpoints" ? <Checkpoints data={data} setData={setData} notify={notify} addStage={addStage} deleteStage={deleteStage} setTeamRiddle={setTeamRiddle}/> :
          page==="teams" ? <Teams data={data} notify={notify} addTeam={addTeam} deleteTeam={deleteTeam} updateTeam={updateTeam}/> :
          page==="leaderboard" ? <Leaderboard teams={leaderboard} scoreFor={scoreFor} stages={data.stages}/> :
          <Admin data={data} leaderboard={leaderboard} scoreFor={scoreFor} setPage={setPage} resetDemo={resetDemo}/>
        ) : (
          page==="scan" ? <Scanner data={data} currentTeam={currentTeam} completeStage={completeStage} notify={notify} setPage={setPage}/> :
          page==="leaderboard" ? <Leaderboard teams={leaderboard} scoreFor={scoreFor} stages={data.stages}/> :
          <Dashboard team={currentTeam} stages={currentTeam?stagesFor(data.stages,currentTeam):[]} score={scoreFor(currentTeam)} setPage={setPage}/>
        )}
      </div>
      {toast && <div className="toast">{toast}</div>}
    </main>
  </div>;
}
function SideButton({active,onClick,icon,children}) { return <button className={`nav-item ${active?"active":""}`} onClick={onClick}><span>{icon}</span>{children}</button>; }

function Login({adminMode,setAdminMode,loginId,setLoginId,password,setPassword,login,toast}) {
  return <div className="login-screen"><div className="login-left"><div className="login-logos"><img src="/brand/aiub-logo.png" alt="AIUB logo"/><span></span><img src="/brand/acc-logo.png" alt="AIUB Computer Club logo"/></div><div className="login-copy"><div style={{background:"#fff",display:"table",padding:"7px 12px",borderRadius:"12px",marginBottom:"4px"}}><img src="/brand/jarvis-logo.jpg" alt="Jarvis 5.0" className="jarvis-badge-logo"/></div><span className="eyebrow light">THE CAMPUS IS YOUR PLAYGROUND</span><h1>Think fast.<br/><em>Find the treasure.</em></h1><p>Follow the clues, explore your campus and work together to reach the final checkpoint.</p><div className="login-features"><span><i>✦</i>5 rounds</span><span><i>♟</i>Team challenge</span><span><i>♛</i>Live leaderboard</span></div></div><div className="login-footer"><img src="/brand/acc-logo.png" alt=""/> Organized by AIUB Computer Club</div></div><div className="login-right"><div className="login-form-wrap"><div className="form-top"><span className="eyebrow">WELCOME BACK</span><h2>{adminMode?"Organizer login":"Team login"}</h2><p>Enter your credentials to continue your adventure.</p></div>{toast&&<div className="inline-toast">{toast}</div>}<form onSubmit={login}><label>{adminMode?"Username":"Team ID"}</label><input value={loginId} onChange={e=>setLoginId(e.target.value)} placeholder={adminMode?"admin":"e.g. THT-001"}/><label>Password</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter password"/><button className="primary-btn full-btn">{adminMode?"Sign in as organizer":"Enter the game"} <span>→</span></button></form><div className="demo-credentials"><b>DEMO CREDENTIALS</b><p>{adminMode?"Username: admin · Password: admin12345":"Team: THT-001 · Password: team123"}</p></div><button className="text-button" onClick={()=>{setAdminMode(!adminMode);setLoginId(adminMode?"THT-001":"admin");setPassword(adminMode?"team123":"admin12345");}}>{adminMode?"← Back to team login":"Organizer? Sign in here"}</button></div></div></div>;
}
function Dashboard({team,stages,score,setPage}) {
  if(!team) return <div className="panel">Team not found. Please log out and sign in again.</div>;
  const total=stages.length, done=team.completed.length, next=[...stages].sort((a,b)=>a.id-b.id).find(s=>!team.completed.includes(s.id));
  return <>
    <div className="page-intro"><div><span className="eyebrow">YOUR MISSION STARTS HERE</span><h1>Welcome, {team.name.split(" ")[0]} <span className="wave">✦</span></h1><p>Stay sharp, work together and follow every clue to the treasure.</p></div><div className="team-pill"><span className="team-icon">♟</span><div><small>YOUR TEAM</small><b>{team.id}</b></div></div></div>
    <div className="stat-grid"><Stat icon="⌖" label="Current stage" value={`${Math.min(done+1,total)} / ${total}`} detail="Keep moving forward"/><Stat icon="✓" label="Completed" value={`${done} / ${total}`} detail="Checkpoints cleared"/><Stat icon="♛" label="Your points" value={score} detail="Total earned points"/></div>
    <div className="dashboard-grid"><section className="card next-card"><div className="card-heading"><div><span className="eyebrow">UP NEXT</span><h2>{next?"Your next clue":"Treasure completed!"}</h2></div><span className="clue-icon">✧</span></div>{next?<><div className="riddle-text">{riddleFor(team,next)}</div><div className="clue-meta"><span>♛ {next.points} points</span></div><button className="primary-btn" onClick={()=>setPage("scan")}>Scan checkpoint QR <span>→</span></button></>:<div className="success-note">All checkpoints cleared. Visit the control desk for final verification.</div>}</section>
      <section className="card team-card"><div className="card-heading"><div><span className="eyebrow">THE CREW</span><h2>Your team members</h2></div><span className="count-pill">{String(team.members.length).padStart(2,"0")} MEMBERS</span></div><div className="member-list">{team.members.map((m,i)=><div className="member-row" key={m.id}><div className={`member-avatar color-${i+1}`}>{m.name.split(" ").map(x=>x[0]).join("").slice(0,2)}</div><div className="member-info"><b>{m.name}</b><small>{m.id}</small></div><span className="member-check">{team.completed.length>i?"✓":"•"}</span></div>)}</div></section></div>
    <section className="card progress-card"><div className="card-heading"><div><span className="eyebrow">YOUR JOURNEY</span><h2>Checkpoint progress</h2></div><b className="progress-percent">{Math.round(done/total*100)}%</b></div><div className="progress-bar"><span style={{width:`${done/total*100}%`}}/></div></section>
  </>;
}
function Stat({icon,label,value,detail}) { return <div className="stat-card"><div className="stat-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{detail}</small></div>; }

function Scanner({data,currentTeam,completeStage,notify,setPage}) {
  const [manualToken,setManualToken]=useState("");
  const [scanResult,setScanResult]=useState(null);
  const [camera,setCamera]=useState(false);
  useEffect(()=>{
    if(!camera)return;
    const scanner=new Html5QrcodeScanner("qr-reader",{fps:10,qrbox:{width:230,height:230},rememberLastUsedCamera:true},false);
    scanner.render(decoded=>{
      setManualToken(decoded.includes("token=")?new URL(decoded).searchParams.get("token"):decoded);
      setCamera(false);scanner.clear().catch(()=>{});
    },()=>{});
    return ()=>{scanner.clear().catch(()=>{});};
  },[camera]);
  const submit=()=>{
    const token=manualToken.includes("token=")?new URL(manualToken).searchParams.get("token"):manualToken;
    const result=completeStage(token);setScanResult(result);
  };
  const myStages=currentTeam?stagesFor(data.stages,currentTeam):[];
  const doneCount=currentTeam?.completed.length||0;
  return <><div className="page-intro"><div><span className="eyebrow">CHECKPOINT VALIDATION</span><h1>Scan & discover</h1><p>Scan the QR code at your current location to unlock the next clue.</p></div><div className="stage-chip">STAGE {String(Math.min(doneCount+1,myStages.length||1)).padStart(2,"0")} / {String(myStages.length).padStart(2,"0")}</div></div>
    <div className="scanner-layout"><section className="card scanner-main"><div className="scanner-title"><div className="scanner-icon">▦</div><div><h2>QR code scanner</h2><p>Point your camera at the checkpoint QR code.</p></div></div><div className="scanner-window">{camera?<div id="qr-reader"/>:<div className="scanner-placeholder"><div className="scan-frame"><span>▦</span></div><b>Ready to scan?</b><small>Allow camera access when your browser asks.</small><button className="primary-btn" onClick={()=>setCamera(true)}>Open camera scanner</button></div>}</div><div className="or-divider"><span>OR ENTER TOKEN MANUALLY</span></div><input className="token-input" value={manualToken} onChange={e=>setManualToken(e.target.value)} placeholder="Enter the checkpoint token from the QR code"/><button className="primary-btn full-btn" onClick={submit} disabled={!manualToken}>Verify checkpoint <span>→</span></button>{scanResult&&<div className={`scan-feedback ${scanResult.ok?"good":"bad"}`}>{scanResult.ok?"✓":"!"} {scanResult.message}{scanResult.ok&&<button onClick={()=>setPage("dashboard")}> View dashboard →</button>}</div>}</section><aside className="card scan-help"><span className="eyebrow">HOW IT WORKS</span><h2>Two simple steps</h2><div className="how-row"><span>01</span><div><b>Find the checkpoint</b><small>Use the riddle on your dashboard to locate the QR code.</small></div></div><div className="how-row"><span>02</span><div><b>Scan the QR code</b><small>Any team member can scan the code placed at the correct campus location.</small></div></div></aside></div></>;
}
function Leaderboard({teams,scoreFor,stages}) { return <><div className="page-intro"><div><span className="eyebrow">THE RACE TO THE TREASURE</span><h1>Leaderboard</h1><p>See how every team is performing in the hunt.</p></div><div className="stage-chip">LIVE RANKING</div></div><section className="card table-card"><div className="table-heading"><div><h2>Team standings</h2><p>Ranked by points and completed checkpoints.</p></div><span className="count-pill">{teams.length} TEAMS</span></div><div className="table-scroll"><table><thead><tr><th>RANK</th><th>TEAM</th><th>CHECKPOINTS</th><th>POINTS</th><th>STATUS</th></tr></thead><tbody>{teams.map((t,i)=>{const total=stagesFor(stages,t).length;return <tr key={t.id}><td><span className={`rank rank-${i+1}`}>{String(i+1).padStart(2,"0")}</span></td><td><b>{t.name}</b><small>{t.id}</small></td><td>{t.completed.length} / {total}</td><td><b>{scoreFor(t)}</b></td><td><span className={`table-status ${t.completed.length>=total?"finished":"playing"}`}>{t.completed.length>=total?"Completed":"In progress"}</span></td></tr>;})}</tbody></table></div></section></>; }
function Admin({data,leaderboard,scoreFor,setPage,resetDemo}) {
  const total=leaderboard.reduce((n,t)=>n+t.completed.length,0);
  return <><div className="page-intro"><div><span className="eyebrow">ORGANIZER CONTROL CENTER</span><h1>Game overview</h1><p>Monitor the treasure hunt and track team progress.</p></div><button className="outline-btn" onClick={resetDemo}>↻ Reset demo</button></div><div className="stat-grid"><Stat icon="♟" label="Registered teams" value={data.teams.length} detail="Demo teams loaded"/><Stat icon="⌗" label="Checkpoints" value={data.stages.length} detail="QR locations"/><Stat icon="✓" label="Completed scans" value={total} detail="Across all teams"/></div><div className="dashboard-grid"><section className="card"><div className="card-heading"><div><span className="eyebrow">QUICK ACTIONS</span><h2>Manage your game</h2></div></div><div className="admin-actions"><button onClick={()=>setPage("checkpoints")}><span>⌗</span><b>Checkpoints & QR codes</b><small>View tokens and QR codes</small><i>→</i></button><button onClick={()=>setPage("teams")}><span>♟</span><b>Teams</b><small>Register teams and PINs</small><i>→</i></button><button onClick={()=>setPage("leaderboard")}><span>♛</span><b>View leaderboard</b><small>Check team rankings</small><i>→</i></button></div></section><section className="card"><span className="eyebrow">EVENT SNAPSHOT</span><h2>Game configuration</h2><div className="config-row"><span>Game duration</span><b>90 minutes</b></div><div className="config-row"><span>Team size</span><b>5 members</b></div><div className="config-row"><span>Points per checkpoint</span><b>10 points</b></div><div className="config-row"><span>Game status</span><span className="table-status playing">Demo active</span></div></section></div><section className="card"><div className="card-heading"><div><span className="eyebrow">TEAM MONITOR</span><h2>Team progress</h2></div><button className="text-button" onClick={()=>setPage("leaderboard")}>See all standings →</button></div>{leaderboard.map(t=><div className="admin-team-row" key={t.id}><div className="team-mini-avatar">{t.name[0]}</div><div className="member-info"><b>{t.name}</b><small>{t.id}</small></div><div className="mini-progress"><span style={{width:`${t.completed.length/(stagesFor(data.stages,t).length||1)*100}%`}}/></div><b className="team-points">{scoreFor(t)} pts</b></div>)}</section></>;
}
function Checkpoints({data,setData,notify,addStage,deleteStage,setTeamRiddle}) {
  const [copied,setCopied]=useState("");
  const [form,setForm]=useState({name:"",riddle:"",points:10,teamId:""});
  const [teamId,setTeamId]=useState(data.teams[0]?.id||"");
  const [confirmId,setConfirmId]=useState(null);
  const [edits,setEdits]=useState({});
  const canvasRefs=React.useRef({});
  const team=data.teams.find(t=>t.id===teamId);
  useEffect(()=>{ setEdits({}); }, [teamId]);
  const riddleValue=(stage)=> edits[stage.id] ?? riddleFor(team,stage);
  const saveRiddle=(stage)=>{
    const value=riddleValue(stage).trim();
    if(!value) return;
    setTeamRiddle(team.id, stage.id, value);
    notify(`Riddle updated for ${team.id} · Round ${stage.id}.`);
  };
  const useDefaultRiddle=(stage)=>{
    setEdits(prev=>({...prev,[stage.id]:stage.riddle}));
    setTeamRiddle(team.id, stage.id, stage.riddle);
    notify(`Riddle reset to default for ${team.id} · Round ${stage.id}.`);
  };
  const copy=(token)=>{navigator.clipboard?.writeText(token);setCopied(token);notify("Token copied.");};
  const download=(stage,token)=>{
    const canvas=canvasRefs.current[stage.id];
    if(!canvas) return;
    const link=document.createElement("a");
    link.href=canvas.toDataURL("image/png");
    link.download=`${token}.png`;
    link.click();
  };
  const submit=(e)=>{
    e.preventDefault();
    const result=addStage(form);
    if(!result.ok){notify(result.message);return;}
    notify(form.teamId ? `Checkpoint "${result.stage.name}" added for ${form.teamId} only.` : `Checkpoint "${result.stage.name}" added for all teams.`);
    setForm({name:"",riddle:"",points:10,teamId:""});
  };
  const remove=(stage)=>{
    deleteStage(stage.id);
    notify(`Checkpoint "${stage.name}" removed.`);
    setConfirmId(null);
  };
  return <><div className="page-intro"><div><span className="eyebrow">GAME SETUP</span><h1>Checkpoints & QR codes</h1><p>Each team gets its own unique QR code per round — no two teams share a code.</p></div><span className="stage-chip">{String(team?stagesFor(data.stages,team).length:data.stages.length).padStart(2,"0")} ROUNDS{team?` FOR ${team.id}`:""}</span></div>
    <section className="card">
      <div className="card-heading"><div><span className="eyebrow">NEW ROUND</span><h2>Add a checkpoint</h2></div></div>
      <p style={{fontSize:"11px",color:"#8490a3",margin:"0 0 4px"}}>Choose "All teams" to create a round everyone gets. Pick one team to create a round that exists only for that team — it won't appear anywhere for other teams at all (not in their rounds list, QR grid, or progress count).</p>
      <form onSubmit={submit}>
        <div className="verify-fields">
          <div><label>Location name</label><input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Main Gate" required/></div>
          <div><label>Points</label><input type="number" min="1" value={form.points} onChange={e=>setForm({...form,points:e.target.value})}/></div>
          <div><label>Assign riddle to</label><select value={form.teamId} onChange={e=>setForm({...form,teamId:e.target.value})}><option value="">All teams (shared riddle)</option>{data.teams.map(t=><option value={t.id} key={t.id}>{t.name} · {t.id} only</option>)}</select></div>
          <div><label>Riddle</label><input value={form.riddle} onChange={e=>setForm({...form,riddle:e.target.value})} placeholder="Clue players must solve" required/></div>
        </div>
        <button className="primary-btn" type="submit">+ Add checkpoint</button>
      </form>
    </section>
    <section className="card">
      <div className="card-heading"><div><span className="eyebrow">PER-TEAM RIDDLES — EDITS BELOW ONLY AFFECT THIS TEAM</span><h2>Pick a team</h2></div><select value={teamId} onChange={e=>setTeamId(e.target.value)}>{data.teams.map(t=><option value={t.id} key={t.id}>{t.name} · {t.id}</option>)}</select></div>
    </section>
    {!team ? <div className="panel">Create a team first to generate its QR codes.</div> :
    <div className="checkpoint-grid">{stagesFor(data.stages,team).map((s,idx)=>{const token=tokenFor(team,s);const custom=riddleFor(team,s)!==s.riddle;return <div className="card checkpoint-card" key={s.id}><div className="checkpoint-card-top"><span className="eyebrow">ROUND {String(idx+1).padStart(2,"0")}{s.teamId && <em style={{marginLeft:"6px",color:"#8c97a9",fontWeight:400,fontStyle:"normal"}}>(exclusive)</em>}</span><span className="points-tag">+{s.points} PTS</span></div><h2>{s.location}</h2>
      <label style={{display:"block",fontSize:"10px",fontWeight:700,color:"#64718a",margin:"10px 0 6px"}}>Riddle for {team.name} {custom && <em style={{color:"#8c97a9",fontWeight:400}}>(custom)</em>}</label>
      <textarea value={riddleValue(s)} onChange={e=>setEdits(prev=>({...prev,[s.id]:e.target.value}))} className="riddle-edit"/>
      <div className="token-line"><button className="outline-btn" onClick={()=>saveRiddle(s)}>Save riddle</button>{custom && <button className="text-button" onClick={()=>useDefaultRiddle(s)}>Use default</button>}</div>
      <div className="fake-qr"><QRCodeCanvas ref={el=>canvasRefs.current[s.id]=el} value={token} size={132} level="H" includeMargin /></div><div className="token-line"><code>{token}</code><button onClick={()=>copy(token)}>{copied===token?"Copied":"Copy token"}</button></div>
      <div className="token-line">
        <button className="outline-btn" onClick={()=>download(s,token)}>⭳ Download PNG</button>
        {confirmId===s.id ? <span style={{display:"flex",gap:"8px"}}><button className="outline-btn" onClick={()=>remove(s)}>Confirm delete</button><button className="text-button" onClick={()=>setConfirmId(null)}>Cancel</button></span>
          : <button className="text-button" onClick={()=>setConfirmId(s.id)}>Delete checkpoint</button>}
      </div>
    </div>;})}</div>}</>;
}
function Teams({data,notify,addTeam,deleteTeam,updateTeam}) {
  const emptyForm={id:"",name:"",password:"team123",memberCount:5,memberNames:Array(5).fill("")};
  const [form,setForm]=useState(emptyForm);
  const [revealed,setRevealed]=useState(null);
  const [confirmId,setConfirmId]=useState(null);
  const [editId,setEditId]=useState(null);
  const [editForm,setEditForm]=useState(null);
  const setMemberCount=(value)=>{
    const count=Math.max(1,Math.min(10,Number(value)||1));
    const memberNames=Array.from({length:count},(_,i)=>form.memberNames[i]||"");
    setForm({...form,memberCount:value,memberNames});
  };
  const setMemberName=(i,value)=>{
    const memberNames=[...form.memberNames];
    memberNames[i]=value;
    setForm({...form,memberNames});
  };
  const submit=(e)=>{
    e.preventDefault();
    const result=addTeam(form);
    if(!result.ok){notify(result.message);return;}
    notify(`Team ${result.team.id} created.`);
    setRevealed(result.team);
    setForm(emptyForm);
  };
  const remove=(team)=>{
    deleteTeam(team.id);
    notify(`Team ${team.id} deleted.`);
    setConfirmId(null);
    if(revealed?.id===team.id) setRevealed(null);
  };
  const startEdit=(t)=>{
    setConfirmId(null);
    setEditId(t.id);
    setEditForm({name:t.name,password:t.password,memberCount:t.members.length,memberNames:t.members.map(m=>m.name)});
  };
  const cancelEdit=()=>{ setEditId(null); setEditForm(null); };
  const setEditMemberCount=(value)=>{
    const count=Math.max(1,Math.min(10,Number(value)||1));
    const memberNames=Array.from({length:count},(_,i)=>editForm.memberNames[i]||"");
    setEditForm({...editForm,memberCount:value,memberNames});
  };
  const setEditMemberName=(i,value)=>{
    const memberNames=[...editForm.memberNames];
    memberNames[i]=value;
    setEditForm({...editForm,memberNames});
  };
  const saveEdit=(team)=>{
    const name=editForm.name.trim();
    if(!name){notify("Team name is required.");return;}
    const count=Math.max(1,Math.min(10,Number(editForm.memberCount)||1));
    const members=Array.from({length:count},(_,i)=>{
      const existing=team.members[i];
      const memberName=editForm.memberNames[i]?.trim()||`Member ${i+1}`;
      return existing ? {...existing,name:memberName} : {id:`${team.id}-M${i+1}`,name:memberName,pin:String(Math.floor(1000+Math.random()*9000))};
    });
    updateTeam(team.id, t=>({...t,name,password:editForm.password.trim()||t.password,members}));
    notify(`Team ${team.id} updated.`);
    cancelEdit();
  };
  return <><div className="page-intro"><div><span className="eyebrow">GAME SETUP</span><h1>Teams</h1><p>Register teams and generate member PINs.</p></div><span className="stage-chip">{data.teams.length} TEAMS</span></div>
    <div className="dashboard-grid">
      <section className="card">
        <div className="card-heading"><div><span className="eyebrow">NEW TEAM</span><h2>Add a team</h2></div></div>
        <form onSubmit={submit}>
          <div className="verify-fields">
            <div><label>Team ID</label><input value={form.id} onChange={e=>setForm({...form,id:e.target.value})} placeholder="e.g. THT-004" required/></div>
            <div><label>Team name</label><input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Code Breakers" required/></div>
            <div><label>Password</label><input value={form.password} onChange={e=>setForm({...form,password:e.target.value})} placeholder="team123"/></div>
            <div><label>Number of members</label><input type="number" min="1" max="10" value={form.memberCount} onChange={e=>setMemberCount(e.target.value)}/></div>
          </div>
          <label>Member names</label>
          <div className="verify-fields">
            {form.memberNames.map((name,i)=><div key={i}><input value={name} onChange={e=>setMemberName(i,e.target.value)} placeholder={`Member ${i+1} name`}/></div>)}
          </div>
          <button className="primary-btn full-btn" type="submit">Create team <span>→</span></button>
        </form>
        {revealed && <div className="scan-feedback good">✓ Created {revealed.id} / {revealed.password}. Member PINs: {revealed.members.map(m=>`${m.id}:${m.pin}`).join(", ")}</div>}
      </section>
      <section className="card">
        <div className="card-heading"><div><span className="eyebrow">REGISTERED</span><h2>All teams</h2></div></div>
        {data.teams.map(t=><div key={t.id}>
          <div className="admin-team-row"><div className="team-mini-avatar">{t.name[0]}</div><div className="member-info"><b>{t.name}</b><small>{t.id} · {t.members.length} members</small></div>
          {confirmId===t.id ? <><button className="outline-btn" onClick={()=>remove(t)}>Confirm delete</button><button className="text-button" onClick={()=>setConfirmId(null)}>Cancel</button></>
            : editId===t.id ? <button className="text-button" onClick={cancelEdit}>Close</button>
            : <span style={{display:"flex",gap:"6px"}}><button className="text-button" onClick={()=>startEdit(t)}>Edit</button><button className="text-button" onClick={()=>setConfirmId(t.id)}>Delete</button></span>}
          </div>
          {editId===t.id && editForm && <div className="card" style={{background:"#fafbfe",margin:"0 0 14px"}}>
            <div className="verify-fields">
              <div><label>Team name</label><input value={editForm.name} onChange={e=>setEditForm({...editForm,name:e.target.value})}/></div>
              <div><label>Password</label><input value={editForm.password} onChange={e=>setEditForm({...editForm,password:e.target.value})}/></div>
              <div><label>Number of members</label><input type="number" min="1" max="10" value={editForm.memberCount} onChange={e=>setEditMemberCount(e.target.value)}/></div>
            </div>
            <label>Member names</label>
            <div className="verify-fields">
              {editForm.memberNames.map((name,i)=><div key={i}><input value={name} onChange={e=>setEditMemberName(i,e.target.value)} placeholder={`Member ${i+1} name`}/></div>)}
            </div>
            <div className="token-line"><button className="primary-btn" onClick={()=>saveEdit(t)}>Save changes</button><button className="text-button" onClick={cancelEdit}>Cancel</button></div>
          </div>}
        </div>)}
      </section>
    </div>
  </>;
}
export default App;
