import { useState, useEffect } from "react";
import { BIZ, can, fmtK, getMoney, safeFloor, sb, todayStr } from "../lib";
import { addDays, breakEven, runwayWeeks, num, paceFrom, pctDelta, rangesFor, reconSummary, TONE, typeStatuses } from "../analytics";

const Card = ({children,onClick,style}) => <div className="card" onClick={onClick} style={{marginBottom:10,cursor:onClick?"pointer":"default",...style}}>{children}</div>;
const Label = ({children}) => <div style={{fontSize:12,color:"#8899AA",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:4}}>{children}</div>;

function PaceChart({p}){
  const W=320,H=118,L=4,R=4,T=8,B=16;
  const max=Math.max(1,...p.cur,...(p.last?p.last.curve:[0]),...(p.band?p.band.map(b=>b[1]):[0]));
  const x=day=>L+(day-1)/Math.max(1,p.n-1)*(W-L-R), y=v=>T+(1-v/max)*(H-T-B);
  const line=a=>a.map((v,i)=>`${x(i+1).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const band=p.band?[...p.band.map((b,i)=>`${x(i+1).toFixed(1)},${y(b[1]).toFixed(1)}`),...p.band.map((b,i)=>`${x(p.n-i).toFixed(1)},${y(p.band[p.n-i-1][0]).toFixed(1)}`)].join(" "):null;
  const ticks=[1,10,20,p.n].filter((v,i,a)=>a.indexOf(v)===i&&v<=p.n);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{display:"block"}}>
      {band&&<polygon points={band} fill="rgba(139,153,170,0.16)"/>}
      {p.last&&<polyline points={line(p.last.curve)} fill="none" stroke="#6E7F99" strokeWidth="1.6" strokeDasharray="4 3" strokeLinejoin="round"/>}
      <polyline points={line(p.cur)} fill="none" stroke="#F5C000" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/>
      <circle cx={x(p.d)} cy={y(p.soFar)} r="3.6" fill="#F5C000"/>
      {ticks.map(t=><text key={t} x={x(t)} y={H-3} fontSize="10" fill="#8A97A8" textAnchor={t===1?"start":t===p.n?"end":"middle"}>{t}</text>)}
    </svg>);
}

export function HomeTab({user,tick,onOwed,onSupplierOwed,goReports}){
  const manager=can(user,"reports");
  const [today,setToday]=useState(null);
  const [owed,setOwed]=useState(null);
  const [sup,setSup]=useState(null);
  const [pace,setPace]=useState(null);
  const [lines,setLines]=useState([]);
  const [failed,setFailed]=useState([]);

  useEffect(()=>{
    let live=true; const T=todayStr(); let owedInfo=null, supInfo=null;
    setFailed([]);
    // A fetch that fails must not render as a clean morning. "We owe" quietly vanishing is the
    // worst thing this screen can do, so every failure is named on the page.
    const failing=what=>{ if(live) setFailed(f=>f.includes(what)?f:[...f,what]); };
    (async()=>{
      if(!manager){ try{
        const rows=(await sb.get("karu_sales",`select=total,voided&date=eq.${T}&served_by=eq.${encodeURIComponent(user.full_name)}`)).filter(s=>!s.voided);
        if(live) setToday({n:rows.length,total:rows.reduce((a,s)=>a+num(s.total),0)});
      }catch(e){ console.error("home today:",e); failing("today's sales"); } }
      if(can(user,"orders")) try{
        // Two different things, deliberately kept apart. Goods received and not paid for is a
        // debt. A balance on an order that has not arrived is a commitment, not a debt.
        const os=await sb.getAll("karu_orders","select=id,order_no,date,suppliers&order=date.asc,id.asc");
        let debt=0, open=0, openN=0, out=0, oldOut=0, activeN=0;
        // Counted as distinct things rather than as supplier lines: two unpaid orders from one
        // yard is one supplier, and one order with two prepaid suppliers is one order.
        const debtSup=new Set(), outOrders=new Set(), oldOutOrders=new Set();
        const cut=addDays(T,-30);
        os.forEach(o=>{
          // Active: placed with a supplier and the goods are not here yet. A draft has not been
          // placed, so it is not waiting on anything.
          if((o.suppliers||[]).some(sp=>(sp.status==="ordered")&&!sp.received_trip_no)) activeN++;
          (o.suppliers||[]).forEach(sp=>{
          const st=sp.status==="pending"?"draft":(sp.status||"draft");
          if(st==="cancelled") return;
          const cost=(sp.items||[]).reduce((t,i)=>t+(num(i.qty||1)*num(i.est_cost||0)),0);
          const bal=cost-num(sp.deposit_paid||0);
          // Settled when it was received, under the rule that applied before v94.
          if(sp.settled_by_trip) return;
          if(sp.received_trip_no){ if(bal>0.5){ debt+=bal; debtSup.add(String(sp.supplier||"").trim().toLowerCase()||("#"+o.id)); } return; }
          if(bal>0.5){ open+=bal; openN++; }
          const pre=num(sp.deposit_paid||0);
          if(pre>0.5){ out+=pre; outOrders.add(o.id); if(String(o.date||"")<cut){ oldOut+=pre; oldOutOrders.add(o.id); } }
          });
        });
        supInfo={debt,debtN:debtSup.size,open,openN,out,outN:outOrders.size,oldOut,oldOutN:oldOutOrders.size,activeN};
        if(live) setSup(supInfo);
      }catch(e){ console.error("home orders:",e); failing("supplier balances"); }
      try{
        const rows=await sb.getAll("karu_sales","select=id,date,balance_due&balance_due=gt.0&voided=eq.false&order=date.asc,id.asc");
        const old=rows.filter(s=>String(s.date)<addDays(T,-30));
        owedInfo={n:rows.length,total:rows.reduce((a,s)=>a+num(s.balance_due),0),oldN:old.length,oldAmt:old.reduce((a,s)=>a+num(s.balance_due),0)};
        if(live) setOwed(owedInfo);
      }catch(e){ console.error("home owed:",e); failing("customer balances"); }
      if(!manager) return;
      const [y,m]=T.split("-").map(Number); let sy=y, sm=m-3; if(sm<=0){ sm+=12; sy--; }
      const R=rangesFor("month",T);
      const [sales,cur,prev,snap,ov,wk,rec,mon]=await Promise.allSettled([
        sb.getAll("karu_v_sales_net",`select=d,invoiced&d=gte.${sy}-${String(sm).padStart(2,"0")}-01&order=d.asc,id.asc`),
        sb.rpc("karu_biz_period",{p_from:R.from,p_to:R.to}),
        sb.rpc("karu_biz_period",{p_from:R.pFrom,p_to:R.pTo}),
        sb.rpc("karu_biz_snapshot",{p_asof:T}),
        sb.rpc("karu_type_overview",{p_today:T}),
        sb.get("karu_v_type_weekly",`select=*&week=gte.${addDays(T,-100)}&order=week.asc`),
        getMoney("select=*&type=eq.reconciliation&order=date.desc&limit=500"),
        sb.get("karu_v_biz_monthly","select=*&order=month.asc"),
      ]);
      const ok=r=>r.status==="fulfilled"?r.value:null;
      const p=ok(sales)?paceFrom(ok(sales),T):null;
      if(live) setPace(p);
      // Attention lines. Each carries a weight and the list is sorted by it before the three
      // slots are taken, so order on the page is a decision rather than the order they happen
      // to be built in. Running out of stock loses sales today; a stale reconciliation does not.
      const L=[];
      const sn=ok(snap); const floor=safeFloor(BIZ.safetyFloor);
      // Petty cash is not a buffer you can pay rent from, so the floor and the runway count
      // cash and bank only.
      const liquid=sn?num(sn.cash)+num(sn.bank):0;
      if(sn&&liquid<floor) L.push({k:"cash",w:100,hot:true,text:"Cash and bank are below your safety floor.",go:()=>goReports("business")});
      const bk=ok(mon)?breakEven(ok(mon),T):null;
      if(sn&&bk&&bk.overhead>0){ const wks=runwayWeeks(liquid,bk.overhead); if(wks!==null&&wks<6) L.push({k:"runway",w:95,hot:true,text:`Cash and bank cover about ${Math.max(0,Math.round(wks))} week${Math.round(wks)===1?"":"s"} of expenses.`,go:()=>goReports("business")}); }
      if(owedInfo&&owedInfo.oldN) L.push({k:"aged",w:85,hot:true,text:`${owedInfo.oldN} balance${owedInfo.oldN===1?"":"s"} over 30 days old, ${fmtK(owedInfo.oldAmt)}.`,go:onOwed});
      if(supInfo&&supInfo.oldOutN) L.push({k:"preold",w:80,hot:true,text:`${fmtK(supInfo.oldOut)} paid on ${supInfo.oldOutN} order${supInfo.oldOutN===1?"":"s"} that have not arrived in over 30 days.`,go:()=>onSupplierOwed("open")});
      const rs=ok(rec)?reconSummary(ok(rec),T):null;
      if(rs&&rs.count){ const ds=rs.daysSince("sacco"); if(ds!==null&&ds>=14) L.push({k:"recstale",w:30,text:`Bank was last reconciled ${ds} days ago.`,go:()=>goReports("business")}); }
      if(rs&&rs.thisM.abs>=1000&&rs.thisM.abs>rs.lastM.abs) L.push({k:"recgap",w:25,text:`Reconciliation gaps are ${fmtK(rs.thisM.abs)} this month, up from ${fmtK(rs.lastM.abs)} last month.`,go:()=>goReports("business")});
      if(p&&p.est&&p.f>=0.3&&bk&&bk.be&&p.est<bk.be*0.95) L.push({k:"be",w:45,text:`This month is on pace for ${fmtK(p.est)}, below break-even of ${fmtK(bk.be)}.`,go:()=>goReports("business")});
      if(p&&p.est&&p.lastTotal&&p.f>=0.3&&p.est<p.lastTotal*0.85) L.push({k:"pace",w:40,text:`This month is on pace for ${fmtK(p.est)}, ${Math.round((1-p.est/p.lastTotal)*100)}% below last month.`,go:()=>goReports("sales")});
      const ts=ok(ov)&&ok(wk)?typeStatuses(ok(wk),ok(ov),T):[];
      const slow=ts.filter(t=>t.status==="Slow"||t.status==="Slowing").map(t=>t.name);
      if(slow.length) L.push({k:"slow",w:50,text:`${slow.slice(0,3).join(", ")} ${slow.length===1?"is":"are"} selling slower than usual.`,go:()=>goReports("sales")});
      const low=ts.filter(t=>t.cover!==null&&t.cover<3&&t.status!=="Slow"&&t.rate>0).map(t=>t.name);
      if(low.length) L.push({k:"low",w:70,text:`${low.slice(0,3).join(", ")}: under 3 weeks of stock.`,go:()=>goReports("sales")});
      const c=ok(cur), pv=ok(prev);
      if(c&&pv&&num(c.invoiced)>0&&num(pv.invoiced)>0){ const mc=num(c.gross_profit)/num(c.invoiced)*100, mp=num(pv.gross_profit)/num(pv.invoiced)*100; if(mc<mp-3) L.push({k:"margin",w:35,text:`Margin is down ${(mp-mc).toFixed(1)} points on the same days last month.`,go:()=>goReports("sales")}); }
      if(live) setLines([...L].sort((a,b)=>(b.w||0)-(a.w||0)).slice(0,5));
    })();
    return ()=>{live=false;};
  },[tick]);

  const d=pace&&pace.lastAt>0?pctDelta(pace.soFar,pace.lastAt):null;
  return (
    <div>
      {!manager&&<Card>
        <Label>Your sales today</Label>
        <div style={{fontSize:26,fontWeight:700,color:"#F5C000"}}>{today?fmtK(today.total):"..."}</div>
        <div style={{fontSize:13,color:"#8A97A8",marginTop:2}}>{today?`${today.n} sale${today.n===1?"":"s"}`:""}</div>
      </Card>}
      {failed.length>0&&(
        <div style={{background:"rgba(232,91,91,0.08)",border:"1px solid rgba(232,91,91,0.35)",
            borderRadius:8,padding:"9px 12px",marginBottom:10,fontSize:13,color:"#E8A0A0",lineHeight:1.4}}>
          Could not load {failed.join(" and ")}. What you see below is incomplete.
        </div>)}
      {(()=>{
        // One tile per thing that needs attention, each with its own tint. A tile with nothing
        // in it does not appear at all, so an empty day shows an empty top.
        const tiles=[];
        // Three across one row on a phone, so the wording stays short and the figure does the
        // talking. fmtK already drops the KSh for the compact form.
        // fmtK already drops the KSh for the compact form. Past six digits the grouped number
        // no longer fits three across a phone, so it goes to millions.
        const k=n=>{ const v=Math.abs(Math.round(Number(n)||0));
          return v>=1000000?(Math.round(Number(n)/100000)/10).toFixed(1).replace(/\.0$/,"")+"M":fmtK(n).replace("KSh ",""); };
        if(owed&&(manager?owed.total>0.5:owed.n>0)) tiles.push({k:"cust",tint:"#E8A45B",
          label:manager?"Customers owe":"To collect",
          value:manager?k(owed.total):String(owed.n),
          note:manager?`${owed.n} balance${owed.n===1?"":"s"}`:"tap to collect",
          go:onOwed});
        if(sup&&sup.debt>0.5) tiles.push({k:"sup",tint:"#E85B5B",
          label:"We owe",value:k(sup.debt),
          note:`${sup.debtN} supplier${sup.debtN===1?"":"s"}`,go:()=>onSupplierOwed("unpaid")});
        // Money due when these arrive is a commitment, not a debt, so it gets its own figure
        // beside "We owe" and keeps the gold rather than the red.
        if(sup&&sup.activeN>0) tiles.push({k:"act",tint:"#F5C000",
          label:sup.open>0.5?"To pay on arrival":"Active orders",
          value:sup.open>0.5?k(sup.open):String(sup.activeN),
          note:`${sup.activeN} order${sup.activeN===1?"":"s"} not here yet`,
          go:()=>onSupplierOwed("open")});
        if(!tiles.length) return null;
        const Tile=({t})=>(
          <div onClick={t.go} style={{flex:1,minWidth:0,background:`linear-gradient(180deg,${t.tint}1A,${t.tint}08)`,
              border:`1px solid ${t.tint}44`,borderTop:`3px solid ${t.tint}`,borderRadius:10,
              padding:"9px 8px 10px",cursor:"pointer",textAlign:"center"}}>
            <div style={{fontSize:9.5,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.04em",
              whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{t.label}</div>
            <div style={{fontSize:18,fontWeight:700,color:t.tint,marginTop:3,lineHeight:1.15,
              whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{t.value}</div>
            <div style={{fontSize:10,color:"#8A97A8",marginTop:2,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{t.note}</div>
          </div>);
        return <div style={{display:"flex",gap:7,marginBottom:10}}>
          {tiles.map(t=><Tile key={t.k} t={t}/>)}
        </div>;
      })()}
      {manager&&pace&&(
        <Card onClick={()=>goReports("sales")} style={{background:"linear-gradient(180deg,rgba(245,192,0,0.09),rgba(245,192,0,0.02))",borderColor:"rgba(245,192,0,0.22)"}}>
          <Label>This month</Label>
          <PaceChart p={pace}/>
          <div style={{display:"flex",gap:12,fontSize:12,color:"#8A97A8",margin:"4px 0 8px"}}>
            <span><span style={{color:"#F5C000"}}>●</span> This month</span>
            {pace.last&&<span><span style={{color:"#6E7F99"}}>- -</span> Last month</span>}
            {pace.band&&<span><span style={{color:"#8B99AA"}}>▮</span> Usual range</span>}
          </div>
          <div style={{fontSize:15,color:"#E8E2D4"}}>{fmtK(pace.soFar)} so far{d&&<span style={{color:TONE[d.tone],fontWeight:600}}> ({d.text})</span>}</div>
          {pace.lastAt>0&&<div style={{fontSize:13,color:"#8A97A8",marginTop:2}}>Last month was {fmtK(pace.lastAt)} by this day.</div>}
          {pace.est&&<div style={{fontSize:13,color:"#8A97A8",marginTop:2}}>On pace for about {fmtK(pace.est)}{pace.months>=2?` (${fmtK(pace.lo)} to ${fmtK(pace.hi)})`:""}.</div>}
        </Card>)}
      {lines.length>0&&(
        // One card rather than a stack of them. The bullet carries the urgency: red needs
        // doing, amber is worth a look. Sorted so the red ones are at the top.
        <div className="card" style={{padding:"13px 15px"}}>
          <div style={{display:"flex",alignItems:"baseline",justifyContent:"space-between",marginBottom:9}}>
            <span style={{fontSize:12,color:"#8A97A8",textTransform:"uppercase",letterSpacing:"0.06em"}}>Needs a look</span>
            <span style={{fontSize:12,color:"#6B7A8D"}}>
              {lines.filter(l=>l.hot).length>0&&<span style={{color:"#E85B5B",fontWeight:600}}>{lines.filter(l=>l.hot).length} urgent</span>}
              {lines.filter(l=>l.hot).length>0&&lines.filter(l=>!l.hot).length>0&&" · "}
              {lines.filter(l=>!l.hot).length>0&&`${lines.filter(l=>!l.hot).length} to watch`}
            </span>
          </div>
          {lines.map((l,i)=>(
            <div key={l.k} onClick={l.go} role={l.go?"button":undefined}
              style={{display:"flex",gap:10,alignItems:"flex-start",padding:"8px 0",
                borderTop:i?"1px solid #16233D":"none",cursor:l.go?"pointer":"default"}}>
              <span style={{flexShrink:0,width:8,height:8,borderRadius:"50%",marginTop:6,
                background:l.hot?"#E85B5B":"#E8A45B"}}/>
              <span style={{fontSize:14,color:l.hot?"#E8E2D4":"#C2CBD6",lineHeight:1.4}}>{l.text}</span>
            </div>))}
        </div>)}
      {/* The floating New Sale and History buttons are fixed about 84px up from the bottom and
          stand roughly 98px tall, so scrolled to the end they sat over the last card. This is
          the room they need. Home is the only tab that carries them. */}
      <div aria-hidden="true" style={{height:130}}/>
    </div>
  );
}
