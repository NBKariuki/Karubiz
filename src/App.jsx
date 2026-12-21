import { useState, useEffect, useCallback, useRef } from "react";
import { IDLE_MINUTES, ROLES, authIfNeeded, authRestore, authSignOut, can, fetchBalances, loadBiz, loadTeam } from "./lib";
import { GS } from "./styles";
import { LoginScreen } from "./screens/LoginScreen";
import { SidePanel } from "./screens/SidePanel";
import { SaleTab } from "./tabs/SaleTab";
import { HomeTab } from "./tabs/HomeTab";
import { Fab } from "./screens/Fab";
import { StockTab } from "./tabs/StockTab";
import { LedgerTab } from "./tabs/LedgerTab";
import { ExpensesTab } from "./tabs/ExpensesTab";
import { ReportsTab } from "./tabs/ReportsTab";

export default function App() {
  const [user,setUser]=useState(null); const [tab,setTab]=useState("home");
  const saleRef=useRef(null); const [layerOpen,setLayerOpen]=useState(false); const [homeTick,setHomeTick]=useState(0); const [reportsSection,setReportsSection]=useState("business");
  const [bal,setBal]=useState({cash:0,sacco:0,hasData:false});
  const [stockSection,setStockSection]=useState(null); const [orderFilter,setOrderFilter]=useState(null);
  const [panel,setPanel]=useState(false);
  const [lapsed,setLapsed]=useState(false);
  const [teamReady,setTeamReady]=useState(false);
  const IDLE_MS=IDLE_MINUTES*60*1000;
  
  // Restore a saved session if it's still within the idle window
  useEffect(()=>{
    try{
      const raw=localStorage.getItem("karu_session");
      if(raw){ const s=JSON.parse(raw); if(s&&s.user&&s.last&&(Date.now()-s.last)<IDLE_MS){ authRestore().then(ok=>{ if(ok) setUser(s.user); else localStorage.removeItem("karu_session"); }); } else { localStorage.removeItem("karu_session"); } }
    }catch{}
  },[]);
  // Persist session + reset idle timer on activity
  const touch=useCallback(()=>{ if(user){ try{ localStorage.setItem("karu_session",JSON.stringify({user,last:Date.now()})); }catch{} } },[user]);
  useEffect(()=>{
    if(!user) return;
    touch();
    const events=["click","keydown","touchstart","scroll"];
    const onAct=()=>touch();
    events.forEach(e=>window.addEventListener(e,onAct,{passive:true}));
    const iv=setInterval(()=>{
      authIfNeeded();
      try{ const raw=localStorage.getItem("karu_session"); if(raw){ const s=JSON.parse(raw); if(Date.now()-s.last>=IDLE_MS){ localStorage.removeItem("karu_session"); authSignOut(); setUser(null); setPanel(false); setLapsed(true); } } }catch{}
    },15000);
    return ()=>{ events.forEach(e=>window.removeEventListener(e,onAct)); clearInterval(iv); };
  },[user,touch]);
  const doLogout=useCallback(()=>{ try{ localStorage.removeItem("karu_session"); }catch{} authSignOut(); setUser(null); setPanel(false); },[]);
  const firstLayer=useRef(true);
  useEffect(()=>{ if(firstLayer.current){ firstLayer.current=false; return; } if(!layerOpen) setHomeTick(t=>t+1); },[layerOpen]);
  const refreshBal=useCallback(async()=>{ setBal(await fetchBalances()); },[]);
  useEffect(()=>{ if(user) refreshBal(); },[user,refreshBal]);
  useEffect(()=>{ if(!user){ setTeamReady(false); return; } let live=true; Promise.all([loadTeam(user),loadBiz()]).then(()=>{ if(live) setTeamReady(true); }); return ()=>{ live=false; }; },[user]);
  if(!user) return <LoginScreen onLogin={u=>{setUser(u);setLapsed(false);}} lapsed={lapsed}/>;
  if(!teamReady) return <><GS/><div style={{padding:40,textAlign:"center",color:"#8A97A8",fontSize:14}}>Loading...</div></>;
  // Attendants only see the Sale tab; others see tabs they have perms for
  const tabs=[["home","Home","🏠","sale"],["stock","Stock","📦","stock"],["expenses","Expenses","🧾","expenses"],["ledger","Ledger","📒","money"],["reports","Reports","📊","reports"]].filter(([,,,perm])=>can(user,perm));
  const activeTab = tabs.some(t=>t[0]===tab)?tab:tabs[0][0];
  return (<><GS/>
    <div className="shell">
      {/* Home gets the full crest. Every other tab gets one slim line: the business on the
          left so you always know whose books these are, the tab you are in on the right so a
          screenshot explains itself. */}
      {activeTab==="home"?(
        <div style={{padding:"11px 16px",position:"sticky",top:0,zIndex:40,background:"#050A1F",borderBottom:"1px solid #0A1128",textAlign:"center"}}>
          <img src="/karu-logo-dark.png" alt="" style={{height:30,width:"auto",display:"block",margin:"0 auto 5px"}}/>
          <div style={{fontSize:16,fontWeight:700,color:"#F5C000",letterSpacing:"0.15em",lineHeight:1.15}}>KARU FURNITURE</div>
          <div style={{fontSize:9.5,fontWeight:600,color:"#8a7a52",letterSpacing:"0.22em",textTransform:"uppercase",marginTop:3}}>Quality, Affordable, Stylish</div>
          <div style={{fontSize:11.5,color:"#6B7A8D",marginTop:4}}>{user.full_name.split(" ")[0]} · {ROLES[user.role].label}</div>
          <button onClick={()=>setPanel(true)} aria-label="Menu"
            style={{position:"absolute",right:14,top:"50%",transform:"translateY(-50%)",background:"none",border:"1px solid #1A2A4A",borderRadius:6,color:"#F5C000",padding:"5px 10px",fontSize:16,cursor:"pointer",lineHeight:1}}>☰</button>
        </div>
      ):(
        <div style={{padding:"8px 14px",position:"sticky",top:0,zIndex:40,background:"#050A1F",borderBottom:"1px solid #0A1128",
            display:"flex",alignItems:"center",gap:10}}>
          <img src="/karu-logo-dark.png" alt="" style={{height:19,width:"auto",flexShrink:0}}/>
          <span style={{fontSize:12,fontWeight:700,color:"#F5C000",letterSpacing:"0.1em",whiteSpace:"nowrap"}}>KARU FURNITURE</span>
          <span style={{fontSize:12,color:"#2A3C5E"}}>|</span>
          <span style={{flex:1,minWidth:0,fontSize:13,fontWeight:600,color:"#C2CBD6",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
            {(tabs.find(t=>t[0]===activeTab)||[,""])[1]}
          </span>
          <button onClick={()=>setPanel(true)} aria-label="Menu"
            style={{flexShrink:0,background:"none",border:"1px solid #1A2A4A",borderRadius:6,color:"#F5C000",padding:"4px 9px",fontSize:15,cursor:"pointer",lineHeight:1}}>☰</button>
        </div>
      )}
      <div style={{padding:16}}>
        {activeTab==="home"&&<HomeTab user={user} tick={homeTick} onOwed={()=>saleRef.current&&saleRef.current.openOwed()} onSupplierOwed={f=>{setStockSection("orders");setOrderFilter(f||"unpaid");setTab("stock");}} goReports={sec=>{setReportsSection(sec);setTab("reports");}}/>}
        {activeTab==="stock"&&<StockTab key={`${stockSection||"stock"}:${orderFilter||""}`} user={user} onMoney={refreshBal} initialSection={stockSection} initialOrderFilter={orderFilter}/>}
        {activeTab==="ledger"&&<LedgerTab user={user} onMoney={refreshBal} bal={bal} onChange={refreshBal}/>}
        {activeTab==="expenses"&&<ExpensesTab user={user} onMoney={refreshBal}/>}
        {activeTab==="reports"&&<ReportsTab key={reportsSection} user={user} bal={bal} initialSection={reportsSection}/>}
      </div>
    </div>
    <SaleTab ref={saleRef} user={user} onMoney={refreshBal} onLayer={setLayerOpen}/>
    <Fab show={activeTab==="home"&&!layerOpen&&!panel} onNew={()=>saleRef.current&&saleRef.current.openNew()} onHistory={()=>saleRef.current&&saleRef.current.openHistory()}/>
    {panel&&<SidePanel user={user} bal={bal} onClose={()=>setPanel(false)} onChange={refreshBal} onLogout={doLogout}/>}
    <nav className="nav">{tabs.map(([id,label,icon])=>(
      <button key={id} className={`nav-btn${activeTab===id?" on":""}`} onClick={()=>{setStockSection(null);setOrderFilter(null);setTab(id);}}><span className="ni">{icon}</span>{label}</button>
    ))}</nav></>);
}

