import { useState, useEffect } from "react";
import { BIZ, errMsg, fmtK, getMoney, isDirect, safeFloor, sb, todayStr } from "../lib";
import { fmt, num, pctChange, pctDelta, ptsDelta, TONE, addDays, rangesFor, ewma, sdev, sumOf, weekStart, STATUS_COLOR, statusFor, planNote, reconSummary, causeLabel, breakEven, runwayWeeks, daysIn } from "../analytics";


const PERIODS = [["week","7 days"],["month","Month"],["year","Year"],["all","All"]];
const SECTIONS = [["business","Business"],["sales","Sales"],["stock","Stock"],["expenses","Expenses"]];

// ---------- small pieces ----------
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const monLabel=m=>{ const [y,mo]=String(m).slice(0,7).split("-"); return MON[parseInt(mo,10)-1]+" "+String(y).slice(2); };
const monShort=m=>MON[parseInt(String(m).slice(5,7),10)-1];
// Axis numbers have to fit a phone, so money is shown short. Counts and percentages are small
// enough to print whole.
const axisFmt=(v,kind)=>{
  if(kind==="pct") return (Math.round(v*10)/10)+"%";
  if(kind==="count") return String(Math.round(v));
  const a=Math.abs(v);
  if(a>=1000000) return (Math.round(v/100000)/10)+"M";
  if(a>=1000) return Math.round(v/1000)+"k";
  return String(Math.round(v));
};

// The last point may be the month we are standing in. It is drawn hollow, on a dashed segment,
// because a month that is two thirds over is not comparable to the ones before it.
function Spark({vals,color,partial}){
  if(!vals||vals.length<2) return null;
  const w=64,h=22,pad=2.2,n=vals.length;
  const mn=Math.min(...vals),mx=Math.max(...vals),rg=mx-mn||1;
  const X=i=>pad+(i/(n-1))*(w-pad*2);
  const Y=v=>h-pad-((v-mn)/rg)*(h-pad*2);
  const solid=vals.slice(0,partial?n-1:n).map((v,i)=>`${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  return <svg width={w} height={h} style={{display:"block",overflow:"visible"}}>
    {solid.includes(" ")&&<polyline points={solid} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>}
    {partial&&<line x1={X(n-2)} y1={Y(vals[n-2])} x2={X(n-1)} y2={Y(vals[n-1])} stroke={color} strokeWidth="1.8" strokeDasharray="2 2" strokeLinecap="round"/>}
    <circle cx={X(n-1)} cy={Y(vals[n-1])} r="2.3" fill={partial?"#0A1128":color} stroke={color} strokeWidth="1.3"/>
  </svg>;
}

// The full size version, for the sheet. This is where axes belong: money and counts are drawn
// from zero so a flat metric draws flat, and percentages get a padded floor instead, because
// zero would squash every margin the business will ever have into one line at the top.
function MonthChart({points,color,kind}){
  if(!points||points.length<2) return <div style={{color:"#8A97A8",fontSize:13,padding:"14px 0"}}>Not enough months yet to draw this.</div>;
  const W=320,H=148,L=42,R=10,T=12,B=24,n=points.length;
  const vals=points.map(p=>p.v);
  let mn=Math.min(...vals),mx=Math.max(...vals);
  // Percentages get a padded floor; zero would squash every margin into one line at the top.
  // Money and counts start at zero, with headroom so the best month is not drawn flush
  // against the top gridline.
  if(kind==="pct"){ const pad=(mx-mn)*0.2||1; mn-=pad; mx+=pad; } else { mn=Math.min(0,mn); mx=mx+(mx-mn)*0.08; }
  if(mx<=mn) mx=mn+1;
  const X=i=>L+(i/(n-1))*(W-L-R);
  const Y=v=>T+(1-(v-mn)/(mx-mn))*(H-T-B);
  const partial=points[n-1].partial;
  const solid=points.slice(0,partial?n-1:n).map((p,i)=>`${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
  const ticks=[0,0.5,1].map(f=>mn+f*(mx-mn));
  const every=n>7?2:1;
  return <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",height:"auto",display:"block"}} role="img">
    {ticks.map((t,i)=>(<g key={i}>
      <line x1={L} y1={Y(t)} x2={W-R} y2={Y(t)} stroke="#1A2A4A" strokeWidth="1"/>
      <text x={L-6} y={Y(t)+3.5} textAnchor="end" fontSize="9" fill="#8A97A8">{axisFmt(t,kind)}</text>
    </g>))}
    {points.map((p,i)=>i%every===0&&(
      <text key={p.month} x={X(i)} y={H-7} textAnchor="middle" fontSize="9" fill="#8A97A8">{monShort(p.month)}</text>))}
    {solid.includes(" ")&&<polyline points={solid} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>}
    {partial&&<line x1={X(n-2)} y1={Y(points[n-2].v)} x2={X(n-1)} y2={Y(points[n-1].v)} stroke={color} strokeWidth="2" strokeDasharray="3 3" strokeLinecap="round"/>}
    {points.map((p,i)=>(
      <circle key={p.month} cx={X(i)} cy={Y(p.v)} r={i===n-1?3.4:2.6}
        fill={p.partial?"#0A1128":color} stroke={color} strokeWidth={p.partial?1.6:0}/>))}
  </svg>;
}
// The figure follows the period you picked. The line is always monthly and cannot follow a
// week, so it says which months it covers instead of leaving you to assume. It used to carry
// "Rising over N months", measured last-against-the-mean while the percentage beside it was
// measured last-against-previous, so the two disagreed on the same card.
function Kpi({label,value,sub,delta,spark,window:win,partial,onClick,color="#F5C000"}){
  const stroke=delta?TONE[delta.tone]:color;
  return (
    <div className="card" onClick={onClick} style={{marginBottom:0,cursor:onClick?"pointer":"default",minWidth:0}}>
      <div style={{fontSize:12,color:"#8899AA",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:6}}>{label}</div>
      <div style={{fontSize:19,fontWeight:700,color,wordBreak:"break-word"}}>{value}</div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:6,minHeight:22}}>
        <div style={{fontSize:13,fontWeight:600,color:delta?TONE[delta.tone]:"#8A97A8"}}>{delta?delta.text:""}</div>
        <Spark vals={spark} color={stroke} partial={partial}/>
      </div>
      {win&&<div style={{fontSize:12,color:"#8A97A8",marginTop:2}}>{win}</div>}
      {sub&&<div style={{fontSize:12,color:"#8A97A8",marginTop:4,lineHeight:1.35}}>{sub}</div>}
    </div>
  );
}
function More({title,children}){
  const [open,setOpen]=useState(false);
  return (
    <div className="card" style={{marginBottom:10,borderColor:open?"#2A3C5E":undefined}}>
      <button onClick={()=>setOpen(!open)} aria-expanded={open}
        style={{background:"none",border:"none",width:"100%",display:"flex",justifyContent:"space-between",
          alignItems:"center",padding:0,cursor:"pointer",fontFamily:"inherit"}}>
        <span style={{display:"flex",alignItems:"center",gap:9,minWidth:0}}>
          <span style={{flexShrink:0,color:"#F5C000",fontSize:12,lineHeight:1,display:"inline-block",
            transform:open?"rotate(90deg)":"none",transition:"transform .14s"}}>▶</span>
          <span style={{fontSize:15,fontWeight:700,color:open?"#F5C000":"#E8E2D4",
            overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{title}</span>
        </span>
        <span style={{flexShrink:0,color:"#8A97A8",fontSize:12.5}}>{open?"Hide":"Show"}</span>
      </button>
      {open&&<div style={{marginTop:12}}>{children}</div>}
    </div>
  );
}
const Row = ({label,sub,value,color,bold}) => (
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",padding:"7px 0",borderBottom:"1px solid #101B36"}}>
    <div style={{paddingRight:10}}><div style={{fontSize:14,fontWeight:bold?700:500,color:"#E8E2D4"}}>{label}</div>{sub&&<div style={{fontSize:12,color:"#8A97A8"}}>{sub}</div>}</div>
    <div style={{fontSize:14,fontWeight:bold?700:600,color:color||"#E8E2D4",whiteSpace:"nowrap"}}>{value}</div>
  </div>
);

function TypeSetter({item,onSave}){
  const [v,setV]=useState(""); const [busy,setBusy]=useState(false);
  return (
    <div style={{display:"flex",gap:6,alignItems:"center",padding:"7px 0",borderBottom:"1px solid #101B36"}}>
      <div style={{flex:1,minWidth:0,fontSize:14,color:"#E8E2D4",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item}</div>
      <input list="karu-rt-types" value={v} onChange={e=>setV(e.target.value)} placeholder="Type" style={{width:110,background:"transparent",border:"none",borderBottom:"1px solid #5B73A3",borderRadius:0,padding:"6px 2px",color:"#E8E2D4",fontSize:14}}/>
      <button disabled={busy||!v.trim()} onClick={async()=>{ setBusy(true); try{ await onSave(item,v); }catch(e){ alert("Not saved. "+errMsg(e)); } setBusy(false); }} style={{background:"none",border:"1px solid #5B73A3",borderRadius:100,color:v.trim()?"#F5C000":"#8A97A8",fontSize:13,padding:"4px 12px",cursor:"pointer",fontFamily:"inherit"}}>{busy?"...":"Save"}</button>
    </div>);
}

export function ReportsTab({user,bal,initialSection}){
  const [data,setData]=useState({sales:[],expenses:[],stock:[],losses:[]});
  const [loading,setLoading]=useState(true);
  const [section,setSection]=useState(initialSection||"business");
  const [period,setPeriod]=useState("month");
  const [drill,setDrill]=useState(null);
  const [an,setAn]=useState(null);      // {cur,prev,snap,snapPrev,monthly,R}
  const [anErr,setAnErr]=useState("");
  const [tick,setTick]=useState(0);
  const [ty,setTy]=useState(null);       // {cur,prev,overview,weekly}
  const [tyErr,setTyErr]=useState("");
  const [sheet,setSheet]=useState(null);  // product type opened from the Sales section
  const [showAllTypes,setShowAllTypes]=useState(false);
  const [untyped,setUntyped]=useState([]);  // item names that have no type yet

  useEffect(()=>{loadAll();},[]);
  const loadAll=async()=>{
    setLoading(true);
    try{
      const [sales,expenses,stock,losses]=await Promise.all([
        sb.getAll("karu_sales","select=*&voided=eq.false&order=date.desc"),
        sb.getAll("karu_expenses","select=*&order=date.desc"),
        sb.getAll("karu_stock","select=*"),
        sb.getAll("karu_losses","select=*&order=date.desc").catch(()=>[])
      ]);
      setData({sales,expenses,stock,losses});
    }catch(e){console.error(e);}
    setLoading(false);
    setTick(t=>t+1);
  };

  // Headline numbers come from the database (KARU_ANALYTICS_V1.sql), so every screen uses the same profit definition.
  useEffect(()=>{
    let live=true;
    (async()=>{
      try{
        const R=rangesFor(period,todayStr());
        const [cur,prev,snap,snapPrev,monthly,rec,health]=await Promise.all([
          sb.rpc("karu_biz_period",{p_from:R.from,p_to:R.to}),
          R.pFrom?sb.rpc("karu_biz_period",{p_from:R.pFrom,p_to:R.pTo}):Promise.resolve(null),
          sb.rpc("karu_biz_snapshot",{p_asof:R.to}),
          R.pTo?sb.rpc("karu_biz_snapshot",{p_asof:R.pTo}):Promise.resolve(null),
          sb.get("karu_v_biz_monthly","select=*&order=month.asc"),
          getMoney("select=*&type=eq.reconciliation&order=date.desc&limit=500").catch(()=>[]),
          sb.rpc("karu_ledger_check",{}).catch(()=>null),
        ]);
        if(live){ setAn({cur,prev,snap,snapPrev,monthly:monthly||[],rec:rec||[],health,R}); setAnErr(""); }
      }catch(e){
        if(live){ const m=errMsg(e); setAnErr(/could not find|does not exist|karu_biz|karu_v_/i.test(m)?"Analytics are not installed yet. Run KARU_ANALYTICS_V1.sql in the Supabase SQL editor, then refresh.":m); }
      }
    })();
    return ()=>{live=false;};
  },[period,tick]);

  // Per product type numbers (KARU_PRODUCT_TYPES_V1.sql). Kept separate so the Business section works without it.
  useEffect(()=>{
    let live=true;
    (async()=>{
      try{
        const t=todayStr(), R=rangesFor(period,t);
        const [cur,prev,overview,weekly]=await Promise.all([
          sb.rpc("karu_type_period",{p_from:R.from,p_to:R.to}),
          R.pFrom?sb.rpc("karu_type_period",{p_from:R.pFrom,p_to:R.pTo}):Promise.resolve(null),
          sb.rpc("karu_type_overview",{p_today:t}),
          sb.get("karu_v_type_weekly",`select=*&week=gte.${addDays(weekStart(t),-7*13)}&order=week.asc`),
        ]);
        if(live){ setTy({cur:cur||[],prev:prev||[],overview:overview||[],weekly:weekly||[]}); setTyErr(""); }
      }catch(e){
        if(live){ setTy(null); const m=errMsg(e); setTyErr(/could not find|does not exist|karu_type|karu_v_/i.test(m)?"missing":m); }
      }
    })();
    return ()=>{live=false;};
  },[period,tick]);

  // Every item name sold without a type, across all dates, so none is hidden by the period filter.
  useEffect(()=>{
    if(sheet!=="Untyped") return;
    let live=true;
    sb.get("karu_v_sale_lines","select=item&product_type=eq.Untyped&order=item.asc&limit=1000").then(rows=>{
      if(!live) return; const m={}; (rows||[]).forEach(r=>{ const k=String(r.item||"").trim(); if(k) m[k]=(m[k]||0)+1; });
      setUntyped(Object.keys(m).sort((a,b)=>a.localeCompare(b)));
    }).catch(()=>{});
    return ()=>{live=false;};
  },[sheet,tick]);
  // Sets the type on the product with this name. If no product has the name (it was renamed or typed in by hand), a hidden
  // catalogue entry is added so the name is grouped from now on. It does not appear in the sale search.
  const saveType=async(item,type)=>{
    const t=type.trim(); if(!t) return;
    const k=item.trim().toLowerCase();
    const prods=await sb.getAll("karu_products","select=id,name,product_type");
    const hit=prods.filter(x=>String(x.name||"").trim().toLowerCase()===k);
    if(hit.length) for(const x of hit) await sb.patch("karu_products",x.id,{product_type:t});
    else await sb.post("karu_products",{name:item.trim(),category:"other",tags:"",default_cost:0,default_price:0,active:false,product_type:t,created_by:user.full_name});
    setUntyped(l=>l.filter(n=>n!==item));
    setTick(x=>x+1);
  };

  const exportCSV=async(kind)=>{
    const esc=v=>{const s=v==null?"":String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
    const dl=(name,rows)=>{
      if(!rows.length){alert("Nothing to export.");return;}
      const cols=Object.keys(rows[0]);
      const csv=[cols.join(","),...rows.map(r=>cols.map(c=>esc(r[c])).join(","))].join("\n");
      const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download=`karu-${name}-${todayStr()}.csv`; a.click();
    };
    try{
      if(kind==="sales"){
        const all=await sb.getAll("karu_sales","select=*&order=date.desc");
        dl("sales",all.map(s=>({receipt_no:s.receipt_no,date:s.date,time:s.time_str,served_by:s.served_by,customer:s.customer_name,phone:s.customer_phone,items:(s.items||[]).map(i=>`${i.name} x${i.qty} @${i.price}`).join("; "),total:s.total,amount_paid:s.amount_paid??s.total,balance_due:s.balance_due||0,payment:s.payment_method,mpesa_code:s.mpesa_code,notes:s.notes,voided:s.voided?"YES":"",void_reason:s.void_reason})));
      } else if(kind==="expenses"){
        const all=await sb.getAll("karu_expenses","select=*&order=date.desc");
        dl("expenses",all.map(e=>({date:e.date,category:e.category,description:e.description,amount:e.amount,paid_from:e.paid_from,recorded_by:e.recorded_by})));
      } else if(kind==="stock"){
        const all=await sb.getAll("karu_stock","select=*&order=trip_no.asc");
        dl("stock",all.map(s=>({trip_no:s.trip_no,date_in:s.date_in,item:s.name,category:s.category,qty_in:s.qty_in,qty_sold:s.qty_sold,qty_adjusted:s.qty_adjusted||0,qty_available:s.qty_in-s.qty_sold-(s.qty_adjusted||0),unit_cost:s.unit_cost,selling_price:s.selling_price,stock_value:(s.qty_in-s.qty_sold-(s.qty_adjusted||0))*s.unit_cost})));
      } else if(kind==="money"){
        const all=await getMoney("select=*&order=date.desc,created_at.desc", true);
        dl("money",all.map(m=>({date:m.date,account:m.account,type:m.type,amount:m.amount,description:m.description,ref:m.ref,partner:m.partner,recorded_by:m.recorded_by})));
      } else if(kind==="losses"){
        const all=await sb.getAll("karu_losses","select=*&order=date.desc");
        dl("losses",all.map(l=>({date:l.date,kind:l.kind,item:l.item_name,qty:l.qty,cost_value:l.cost_value,retail_value:l.retail_value,description:l.description,recorded_by:l.recorded_by})));
      }
    }catch(e){alert("Export failed: "+e.message);}
  };

  if(loading) return <div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>Loading reports...</div>;

  // ---------- derived values ----------
  const R=an?an.R:rangesFor(period,todayStr());
  const inR=(x,a,b)=>a&&x.date>=a&&x.date<=b;
  const cur=an?an.cur:null, prev=an?an.prev:null, snap=an?an.snap:null;
  const nowM=todayStr().slice(0,7);
  const done=(an?an.monthly:[]).filter(r=>String(r.month).slice(0,7)<nowM).slice(-6); // complete months only, used where a half month would distort an average
  // The sparklines run to the month we are standing in. It was cut off before, so the line on
  // every card stopped a month short of the figure printed above it. It is drawn hollow on a
  // dashed segment instead, which says it is part way through without pretending it is not there.
  const shown=(an?an.monthly:[]).slice(-6);
  const isPartial=m=>String(m).slice(0,7)===nowM;
  const ser=f=>shown.map(f);
  const winLabel=shown.length>1?`Monthly, ${monLabel(shown[0].month)} to ${monLabel(shown[shown.length-1].month)}`:null;
  const sparkPartial=shown.length>0&&isPartial(shown[shown.length-1].month);
  // One sheet per card: the chart of the same months the line shows, then whatever breakdown
  // that card already had.
  const chartOf=(f,kind)=>shown.map(r=>({month:String(r.month).slice(0,7),v:f(r),partial:isPartial(r.month)}));
  const cardSheet=(title,color,totalText,kind,f,rows)=>({title,color,totalText,rows:rows||[],
    chart:{points:chartOf(f,kind),color,kind}});
  const margin=o=>o&&num(o.invoiced)>0?num(o.gross_profit)/num(o.invoiced)*100:0;
  const aov=o=>o&&num(o.orders)>0?num(o.invoiced)/num(o.orders):0;
  const liquidOf=s=>s?num(s.cash)+num(s.bank)+num(s.petty):0;
  const liquid=liquidOf(snap);
  const stockCost=snap?num(snap.stock_cost):0, stockRetail=snap?num(snap.stock_retail):0;
  const SAFETY_FLOOR=safeFloor(BIZ.safetyFloor);
  // Petty cash is not a buffer you can pay rent from, so the floor, the runway and the row
  // labelled "Cash and bank" all count cash and bank only. Capital still includes it.
  const cashBank=snap?num(snap.cash)+num(snap.bank):0;

  const fSales=data.sales.filter(s=>inR(s,R.from,R.to));
  const fExp=data.expenses.filter(e=>inR(e,R.from,R.to));
  const pExp=data.expenses.filter(e=>inR(e,R.pFrom,R.pTo));

  // Largest expense category (goods transport is a cost of goods, so it is left out here)
  const catTotals=list=>{ const m={}; list.filter(e=>!isDirect(e.category)).forEach(e=>{m[e.category]=(m[e.category]||0)+num(e.amount);}); return m; };
  const curCats=catTotals(fExp), prevCats=catTotals(pExp);
  const topCat=Object.entries(curCats).sort(([,a],[,b])=>b-a)[0];

  const itemMap={};
  fSales.forEach(s=>{ (s.items||[]).forEach(i=>{ if(!itemMap[i.name]) itemMap[i.name]={qty:0,revenue:0}; itemMap[i.name].qty+=num(i.qty||1); itemMap[i.name].revenue+=num(i.qty||1)*num(i.price); }); });
  const topItems=Object.entries(itemMap).sort(([,a],[,b])=>b.revenue-a.revenue).slice(0,5);

  // ---------- per product type ----------
  const curWk=weekStart(todayStr());
  const wkRows=ty?ty.weekly:[];
  const firstWk=wkRows.reduce((m,r)=>{const w=String(r.week).slice(0,10);return !m||w<m?w:m;},null);
  const weeks=[]; for(let w=addDays(curWk,-7);weeks.length<12&&firstWk&&w>=firstWk;w=addDays(w,-7)) weeks.unshift(w); // complete weeks only
  const wmap=new Map(wkRows.map(r=>[String(r.week).slice(0,10)+"|"+r.product_type,r]));
  const typeSeries=(name,f)=>weeks.map(w=>{const r=wmap.get(w+"|"+name);return r?num(r[f]):0;});
  const allTypeSeries=f=>weeks.map(w=>sumOf(wkRows.filter(r=>String(r.week).slice(0,10)===w).map(r=>num(r[f]))));
  const curBy=Object.fromEntries((ty?ty.cur:[]).map(t=>[t.type,t]));
  const prevBy=Object.fromEntries((ty?ty.prev:[]).map(t=>[t.type,t]));
  const ovBy=Object.fromEntries((ty?ty.overview:[]).map(t=>[t.type,t]));
  const typeNames=ty?[...new Set([...Object.keys(curBy),...wkRows.map(r=>r.product_type)])]:[];
  const typeRows=typeNames.map(name=>{
    const series=typeSeries(name,"units"), ov=ovBy[name]||null, c=curBy[name]||null;
    const status=statusFor(ov,series);
    const recent=series.slice(-4), rate=recent.length?sumOf(recent)/recent.length:0; // units per week
    const stockUnits=ov?num(ov.stock_units):0;
    const cover=rate>0?stockUnits/rate:null;
    return {name,series,ov,c,p:prevBy[name]||null,status,cover,stockUnits,rate,selling:rate>0||!!c};
  }).sort((a,b)=>num(b.c&&b.c.revenue)-num(a.c&&a.c.revenue)||a.name.localeCompare(b.name));
  const slowTypes=typeRows.filter(r=>r.status==="Slow"||r.status==="Slowing");

  // ---------- drill-downs ----------
  const drillSales=()=>({title:"Sales (invoiced)",color:"#8899AA",totalText:fmtK(num(cur.invoiced)),chart:{points:chartOf(r=>num(r.invoiced),"money"),color:"#4CAF50",kind:"money"},rows:fSales.map(s=>({label:s.customer_name,sub:`${s.receipt_no} · ${s.date.slice(5)}`,amount:num(s.total)}))});
  const drillExpenses=()=>({title:"Expenses",color:"#E85B5B",totalText:fmtK(num(cur.expenses)),chart:{points:chartOf(r=>num(r.expenses),"money"),color:"#E85B5B",kind:"money"},rows:fExp.filter(e=>!isDirect(e.category)).map(e=>({label:e.description||e.category,sub:`${e.category} · ${e.date.slice(5)} · ${e.recorded_by?.split(" ")[0]||""}`,amount:num(e.amount)}))});

  // ---------- one plain sentence per section ----------
  const soWhat=()=>{
    if(!cur) return "";
    if(section==="business"){
      if(cashBank<SAFETY_FLOOR) return `Liquid money is below your safety floor of ${fmtK(SAFETY_FLOOR)}. Hold non-essential spending and collect balances.`;
      if(num(cur.net_profit)<0) return "Profit is negative for this period. Check margin on what sold and whether expenses are running ahead of sales.";
      if(prev&&num(prev.net_profit)>0&&num(cur.net_profit)<num(prev.net_profit)*0.8) return `Profit is down ${Math.abs(pctChange(cur.net_profit,prev.net_profit)).toFixed(0)}% on the comparison period. Look at margin and expenses.`;
      if(num(snap.receivables)>liquid&&num(snap.receivables)>0) return `Customers owe you ${fmtK(num(snap.receivables))}, more than the liquid money you hold. Collecting balances is the quickest cash.`;
      return prev?"Profit and cash are holding up against the comparison period.":"Profit and cash are in order for this period.";
    }
    if(section==="sales"){
      if(slowTypes.length) return `${slowTypes.map(r=>r.name).slice(0,3).join(", ")} ${slowTypes.length===1?"is":"are"} selling slower than usual. See By product type below.`;
      if(prev&&num(prev.invoiced)>0&&num(cur.invoiced)<num(prev.invoiced)*0.8) return `Sales are down ${Math.abs(pctChange(cur.invoiced,prev.invoiced)).toFixed(0)}% on the comparison period. Follow up open quotes and push what is in stock.`;
      if(prev&&margin(cur)<margin(prev)-3) return "Margin has slipped by more than 3 points. Check discounts and the cost of what is selling.";
      return "Sales and margin are steady against the comparison period.";
    }
    if(section==="stock"){
      if(num(cur.losses)>0) return `Losses of ${fmtK(num(cur.losses))} were written off in this period. Check what caused them.`;
      return `Stock at cost is ${fmtK(stockCost)}, which is ${liquid+stockCost>0?Math.round(stockCost/(liquid+stockCost)*100):0}% of your money tied up in stock and cash.`;
    }
    if(prev&&num(prev.expenses)>0&&num(cur.expenses)>num(prev.expenses)*1.2) return `Expenses are up ${Math.abs(pctChange(cur.expenses,prev.expenses)).toFixed(0)}% on the comparison period. See which category moved.`;
    return "Expenses are in line with the comparison period.";
  };

  // ---------- sections ----------
  const businessView=()=>{
    const avgNet=(done.length?done:an.monthly).reduce((s,r)=>s+num(r.net_profit),0)/Math.max(1,(done.length?done:an.monthly).length);
    const capital=liquid+stockCost;
    const proj=[3,6,12].map(m=>({m,v:Math.round(capital+avgNet*m)}));
    const rows=[...an.monthly].reverse().slice(0,12);
    const fmtM=m=>{const [y,mo]=String(m).slice(0,7).split("-"); return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(mo)-1]+" "+y;};
    return <>
      {/* Month by month sits where the four summary cards were. Each of those repeated a
          figure the table already carries, or one that is on the Home screen. */}
      <div className="card" style={{marginBottom:10}}>
        <div style={{fontSize:12,color:"#8A97A8",textTransform:"uppercase",letterSpacing:"0.06em",marginBottom:8}}>Month by month</div>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:14,minWidth:360}}>
            <thead><tr>{["Month","Sales","COGS","Expenses","Profit"].map(h=><th key={h} style={{textAlign:h==="Month"?"left":"right",padding:"4px 4px 8px",color:"#AEB9C7",fontWeight:600,borderBottom:"1px solid #1A2A4A",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(r=>(
              <tr key={r.month} style={{borderBottom:"1px solid #0F1A3A"}}>
                <td style={{padding:"7px 4px",color:"#E8E2D4",whiteSpace:"nowrap"}}>{fmtM(r.month)}</td>
                <td style={{textAlign:"right",padding:"7px 4px",color:"#4CAF50"}}>{fmt(r.invoiced)}</td>
                <td style={{textAlign:"right",padding:"7px 4px",color:"#E8A45B"}}>{fmt(r.cogs)}</td>
                <td style={{textAlign:"right",padding:"7px 4px",color:"#E85B5B"}}>{fmt(num(r.expenses)+num(r.losses))}</td>
                <td style={{textAlign:"right",padding:"7px 4px",color:num(r.net_profit)>=0?"#F5C000":"#E85B5B",fontWeight:600}}>{num(r.net_profit)<0?"-":""}{fmt(Math.abs(num(r.net_profit)))}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </div>
      {(()=>{
        // Every entry in the ledger must sum to zero. Anything else is a bug, and it shows here
        // the day it happens rather than at the next audit.
        const h=an.health; if(!h) return null;
        const bad=num(h.bad_entries);
        if(bad===0) return <div style={{fontSize:12,color:"#8899AA",marginBottom:10,textAlign:"center"}}>Ledger balances across {num(h.rows).toLocaleString()} entries</div>;
        return <div style={{background:"rgba(232,91,91,0.1)",border:"1px solid rgba(232,91,91,0.35)",borderRadius:10,padding:12,marginBottom:10}}>
          <div style={{fontSize:13,fontWeight:600,color:"#E85B5B",marginBottom:4}}>Ledger does not balance</div>
          <div style={{fontSize:12,color:"#8899AA",lineHeight:1.45}}>{bad} {bad===1?"entry does":"entries do"} not add up, {fmtK(Math.abs(num(h.bad_amount)))} in total. Run the query in KARU_PAIRED_LEDGER_V1.sql against karu_v_ledger_health to see which.</div>
        </div>;
      })()}
      {/* Order on this tab follows how the month is actually read: where the months stand,
          then whether this one covers its overheads, then whether the books agree. */}
      {(()=>{
        const T=todayStr(), bk=breakEven(an.monthly,T); if(!bk.be) return null;
        const [yy,mm,dd]=T.split("-").map(Number), left=daysIn(yy,mm)-dd+1;
        const cm=an.monthly.find(r=>String(r.month).slice(0,7)===T.slice(0,7)); const soFar=cm?num(cm.invoiced):0;
        const gap=Math.max(0,bk.be-soFar), wks=runwayWeeks(cashBank,bk.overhead);
        const keys=new Set(bk.keys); const cat={};
        data.expenses.filter(e=>keys.has(String(e.date).slice(0,7))&&!isDirect(e.category)).forEach(e=>{ cat[e.category]=(cat[e.category]||0)+num(e.amount); });
        const top=Object.entries(cat).sort(([,a],[,b])=>b-a).slice(0,6);
        return <>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
            <Kpi label="Break-even sales" value={fmtK(bk.be)} color="#F5C000" sub={`This month ${fmtK(soFar)} (${Math.min(999,Math.round(soFar/bk.be*100))}%)`}/>
            <Kpi label="Cash runway" value={`${Math.round(wks)} week${Math.round(wks)===1?"":"s"}`} color={wks<6?"#E85B5B":"#4CAF50"} sub="of expenses covered"/>
          </div>
          <More title="Break-even and runway">
            <Row label="Overhead a month" sub={`average of ${bk.months} month${bk.months===1?"":"s"}`} value={fmtK(bk.overhead)} color="#E85B5B"/>
            <Row label="Gross margin" value={(bk.margin*100).toFixed(1)+"%"}/>
            <Row label="Break-even sales a month" value={fmtK(bk.be)} bold color="#F5C000"/>
            <Row label="Sold so far this month" value={fmtK(soFar)}/>
            {gap>0?<Row label="Still needed this month" sub={`about ${fmtK(gap/left)} a day for ${left} day${left===1?"":"s"}`} value={fmtK(gap)} color="#E8A45B"/>:<Row label="Break-even reached" sub={`${fmtK(soFar-bk.be)} above`} value="Yes" color="#4CAF50"/>}
            <Row label="Cash and bank" value={fmtK(cashBank)}/>
            <Row label="Runway" value={`${wks.toFixed(1)} weeks`} bold color={wks<6?"#E85B5B":"#4CAF50"}/>
            {bk.net<0&&<Row label="At the current loss" sub={`${fmtK(Math.abs(bk.net))} a month`} value={`${(cashBank/Math.abs(bk.net)).toFixed(1)} months`} color="#E85B5B"/>}
            {top.length>0&&<>
              <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",margin:"14px 0 4px"}}>Where overhead goes</div>
              {top.map(([c,v])=><Row key={c} label={c} value={fmtK(v/bk.months)}/>)}
            </>}
          </More>
        </>;
      })()}
      {(()=>{
        const rs=reconSummary(an.rec,todayStr()); if(!rs.count) return null;
        const sg=n=>(n>0?"+":n<0?"-":"")+fmt(Math.abs(n));
        const ds=rs.daysSince("sacco"); const since=ds===null?"never":ds===0?"today":`${ds} day${ds===1?"":"s"} ago`;
        const ACCT={cash:"Cash",sacco:"Bank",petty:"Petty"};
        const dl=prev=>rs.lastM.abs>0||rs.thisM.abs>0?pctDelta(rs.thisM.abs,rs.lastM.abs,false):null;
        return <>
          <div style={{marginBottom:10}}><Kpi label="Reconciliation gap" value={fmtK(rs.thisM.abs)} color="#E8A45B" delta={dl()} spark={rs.series.map(x=>x.abs)} partial={true} window={`Monthly, ${monLabel(rs.series[0].month)} to ${monLabel(rs.series[rs.series.length-1].month)}`}
            onClick={()=>setDrill({title:"Reconciliation gap",color:"#E8A45B",totalText:fmtK(rs.thisM.abs),rows:[],
              chart:{points:rs.series.map(x=>({month:x.month,v:x.abs,partial:x.month===nowM})),color:"#E8A45B",kind:"money"}})} sub={`Net ${rs.thisM.net>=0?"+":"-"}${fmtK(Math.abs(rs.thisM.net))} this month. Bank last reconciled ${since}.`}/></div>
          <More title="Reconciliation history">
            <div style={{overflowX:"auto"}}>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,minWidth:340}}>
                <thead><tr>{["Month","Cash","Bank","Petty","Net"].map(h=><th key={h} style={{textAlign:h==="Month"?"left":"right",padding:"4px 4px 8px",color:"#AEB9C7",fontWeight:600,borderBottom:"1px solid #1A2A4A"}}>{h}</th>)}</tr></thead>
                <tbody>{[...rs.series].reverse().map(r=>(
                  <tr key={r.month} style={{borderBottom:"1px solid #0F1A3A"}}>
                    <td style={{padding:"7px 4px",color:"#E8E2D4"}}>{r.month}</td>
                    {[r.cash,r.sacco,r.petty,r.net].map((v,i)=><td key={i} style={{textAlign:"right",padding:"7px 4px",color:v===0?"#8A97A8":i===3?"#F5C000":"#E8E2D4",fontWeight:i===3?600:400}}>{v===0?"0":sg(v)}</td>)}
                  </tr>))}</tbody>
              </table>
            </div>
            <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",margin:"14px 0 4px"}}>What the gaps were for</div>
            {Object.entries(rs.causes).sort(([,a],[,b])=>Math.abs(b)-Math.abs(a)).map(([c,v])=><Row key={c} label={c==="none"?"No cause recorded":causeLabel(c)} value={(v>0?"+":v<0?"-":"")+fmtK(Math.abs(v))} color={c==="none"?"#E8A45B":undefined}/>)}
            <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",margin:"14px 0 4px"}}>Recent</div>
            {rs.recent.map((r,i)=><Row key={i} label={`${ACCT[r.account]||r.account} · ${String(r.date||r.created_at||"").slice(5,10)}`} sub={[String(r.ref||"").startsWith("cause:")?causeLabel(String(r.ref).slice(6)):null,(String(r.description||"").match(/^Reconciliation(?: \([^)]*\))?:?\s*(.*)$/)||[])[1]].filter(Boolean).join(": ")} value={(num(r.amount)>0?"+":"-")+fmtK(Math.abs(num(r.amount)))} color={num(r.amount)>0?"#4CAF50":"#E85B5B"}/>)}
          </More>
        </>;
      })()}
      <More title="Profit breakdown">
        <Row label="Sales (invoiced)" value={fmtK(num(cur.invoiced))}/>
        <Row label="Cost of goods sold" sub="includes goods transport" value={"-"+fmtK(num(cur.cogs))} color="#E8A45B"/>
        <Row label="Gross profit" value={fmtK(num(cur.gross_profit))} bold/>
        <Row label="Expenses" value={"-"+fmtK(num(cur.expenses))} color="#E85B5B"/>
        {num(cur.losses)>0&&<Row label="Losses" value={"-"+fmtK(num(cur.losses))} color="#E85B5B"/>}
        <Row label="Net profit" value={`${num(cur.net_profit)<0?"-":""}${fmtK(Math.abs(num(cur.net_profit)))}`} bold color={num(cur.net_profit)>=0?"#F5C000":"#E85B5B"}/>
        <Row label="Collected in cash" sub="money actually received for these sales" value={fmtK(num(cur.collected))} color="#4CAF50"/>
        <Row label="Still owed from these sales" sub="the gap between invoiced and collected" value={fmtK(num(cur.owed))} color="#E8A45B"/>
      </More>
      <More title="Growth projection">
        <div style={{fontSize:14,color:"#8A97A8",marginBottom:10}}>At {avgNet>=0?"+":""}{fmtK(avgNet)} a month</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8}}>
          {proj.map(p=>(
            <div key={p.m} style={{textAlign:"center",background:"#0A1128",border:"1px solid #1A2A4A",borderRadius:8,padding:"10px 6px"}}>
              <div style={{fontSize:15,fontWeight:700,color:p.v>=capital?"#4CAF50":"#E85B5B"}}>{fmtK(p.v)}</div>
              <div style={{fontSize:13,color:"#8A97A8",marginTop:2}}>in {p.m} mo</div>
            </div>))}
        </div>
      </More>
      {snap.owed&&Object.keys(snap.owed).length>0&&(
        <More title="Partner balances">
          {Object.entries(snap.owed).map(([k,v])=><Row key={k} label={k.slice(5).replace(/^./,c=>c.toUpperCase())} sub={num(v)>=0?"the business owes":"owes the business"} value={fmtK(Math.abs(num(v)))}/>)}
        </More>)}
    </>;
  };

  const salesView=()=>(<>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
      <Kpi label="Sales" value={fmtK(num(cur.invoiced))} color="#4CAF50" delta={prev?pctDelta(cur.invoiced,prev.invoiced):null} spark={ser(r=>num(r.invoiced))} window={winLabel} partial={sparkPartial} onClick={()=>setDrill(drillSales())}/>
      <Kpi label="Orders" value={fmt(cur.orders)} color="#F5C000" delta={prev?pctDelta(cur.orders,prev.orders):null} spark={ser(r=>num(r.orders))} window={winLabel} partial={sparkPartial}
        onClick={()=>setDrill(cardSheet("Orders a month","#F5C000",fmt(cur.orders),"count",r=>num(r.orders)))}/>
      <Kpi label="Average order" value={fmtK(aov(cur))} color="#8899AA" delta={prev?pctDelta(aov(cur),aov(prev)):null} spark={ser(aov)} window={winLabel} partial={sparkPartial}
        onClick={()=>setDrill(cardSheet("Average order","#8899AA",fmtK(aov(cur)),"money",aov))}/>
      <Kpi label="Gross margin" value={margin(cur).toFixed(1)+"%"} color="#F5C000" delta={prev?ptsDelta(margin(cur),margin(prev)):null} spark={ser(margin)} window={winLabel} partial={sparkPartial}
        onClick={()=>setDrill(cardSheet("Gross margin","#F5C000",margin(cur).toFixed(1)+"%","pct",margin))}/>
    </div>
    {tyErr==="missing"&&<div className="card" style={{color:"#E8A45B",fontSize:14,lineHeight:1.45}}>Product type reports are not installed yet. Run KARU_PRODUCT_TYPES_V1.sql in the Supabase SQL editor, then refresh.</div>}
    {tyErr&&tyErr!=="missing"&&<div className="card" style={{color:"#E8A45B",fontSize:14}}>{tyErr}</div>}
    {ty&&typeRows.length>0&&(
      <div className="card" style={{marginBottom:10}}>
        <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:2}}>By product type</div>
        {(showAllTypes?typeRows:typeRows.slice(0,6)).map((r,i,arr)=>{
          const col=STATUS_COLOR[r.status]||"#8A97A8";
          const d=r.c&&R.pFrom?pctDelta(num(r.c.units),num(r.p&&r.p.units)):null;
          const pace=[r.ov&&r.ov.last_sale?`Last sale ${r.ov.days_since} day${r.ov.days_since===1?"":"s"} ago${num(r.ov.usual_gap)>0?`, usually every ${num(r.ov.usual_gap)===1?"day":num(r.ov.usual_gap)+" days"}`:""}`:null,
            r.selling&&r.stockUnits<=0?"Out of stock":(r.cover!==null?(r.cover<1?"under 1 week of stock":`${Math.round(r.cover)} week${Math.round(r.cover)===1?"":"s"} of stock`):null)].filter(Boolean).join(" · ");
          return (
            <div key={r.name} onClick={()=>setSheet(r.name)} style={{padding:"10px 0",borderBottom:i<arr.length-1?"1px solid #101B36":"none",cursor:"pointer"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
                <div style={{minWidth:0,flex:1}}>
                  <div style={{fontSize:15,fontWeight:600,color:"#E8E2D4"}}>{r.name}{r.status&&<span style={{marginLeft:8,fontSize:11,fontWeight:700,padding:"2px 8px",borderRadius:100,border:`1px solid ${col}`,color:col}}>{r.status}</span>}</div>
                  <div style={{fontSize:12,color:"#8A97A8",marginTop:2}}>{r.c?`${fmt(r.c.units)} unit${num(r.c.units)===1?"":"s"} · KSh ${fmt(r.c.revenue)}`:"No sales in this period"}{d&&<span style={{color:TONE[d.tone],fontWeight:600}}> · {d.text}</span>}</div>
                </div>
                {/* These are weekly units, not the monthly series the cards above use. Three
                    time windows share this screen, so each one says which it is. */}
                <div style={{flexShrink:0,textAlign:"right"}}>
                  <Spark vals={r.series.slice(-8)} color={col}/>
                  <div style={{fontSize:10,color:"#5B6B85",marginTop:2}}>{Math.min(8,r.series.length)} weeks</div>
                </div>
              </div>
              {pace&&<div style={{fontSize:12,color:"#8A97A8",marginTop:3}}>{pace}</div>}
              {r.name==="Untyped"&&<div style={{fontSize:12,color:"#E8A45B",marginTop:3}}>Tap to give these a type.</div>}
            </div>);
        })}
        {typeRows.length>6&&<button className="btn-g" onClick={()=>setShowAllTypes(v=>!v)} style={{width:"100%",fontSize:13,marginTop:8}}>{showAllTypes?"Show fewer":`Show all ${typeRows.length}`}</button>}
      </div>)}
    {ty&&weeks.length>0&&(()=>{
      const ur=allTypeSeries("units"), rv=allTypeSeries("revenue");
      const eU=ewma(ur), eR=ewma(rv), sU=sdev(ur)*2, sR=sdev(rv)*2;
      const lowStock=typeRows.filter(r=>r.cover!==null&&r.cover<3&&r.status!=="Slow");
      return (
        <More title="Next 4 weeks outlook">
          <Row label="Expected units" sub={weeks.length>1?`range ${fmt(Math.max(0,4*eU-sU))} to ${fmt(4*eU+sU)}`:""} value={fmt(4*eU)}/>
          <Row label="Expected sales" sub={weeks.length>1?`range KSh ${fmt(Math.max(0,4*eR-sR))} to ${fmt(4*eR+sR)}`:""} value={"KSh "+fmt(4*eR)} color="#4CAF50"/>
          {slowTypes.length>0&&<Row label="Likely slow" sub="selling slower than usual" value={slowTypes.map(r=>r.name).slice(0,4).join(", ")} color="#E8A45B"/>}
          {lowStock.length>0&&<Row label="Check stock" sub="under 3 weeks of cover" value={lowStock.map(r=>r.name).slice(0,4).join(", ")}/>}
        </More>);
    })()}
    {topItems.length>0&&(
      <More title="Top selling items">
        {topItems.map(([name,{qty,revenue}])=><Row key={name} label={name} sub={`${qty} sold`} value={"KSh "+fmt(revenue)} color="#4CAF50"/>)}
      </More>)}
  </>);

  const stockView=()=>(<>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
      <Kpi label="Stock at cost" value={fmtK(stockCost)} color="#F5C000"/>
      <Kpi label="Stock at retail" value={fmtK(stockRetail)} color="#8899AA"/>
      <Kpi label="Profit if all sells" value={fmtK(stockRetail-stockCost)} color="#4CAF50"/>
      <Kpi label="Losses" value={fmtK(num(cur.losses))} color="#E85B5B" delta={prev?pctDelta(cur.losses,prev.losses,false):null} spark={ser(r=>num(r.losses))} window={winLabel} partial={sparkPartial}
        onClick={()=>setDrill(cardSheet("Losses","#E85B5B",fmtK(num(cur.losses)),"money",r=>num(r.losses)))}/>
    </div>
  </>);

  const expensesView=()=>(<>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
      <Kpi label="Expenses" value={fmtK(num(cur.expenses))} color="#E85B5B" delta={prev?pctDelta(cur.expenses,prev.expenses,false):null} spark={ser(r=>num(r.expenses))} window={winLabel} partial={sparkPartial} onClick={()=>setDrill(drillExpenses())}/>
      <Kpi label="Share of sales" value={(num(cur.invoiced)>0?num(cur.expenses)/num(cur.invoiced)*100:0).toFixed(1)+"%"} color="#F5C000" delta={prev?ptsDelta(num(cur.invoiced)>0?num(cur.expenses)/num(cur.invoiced)*100:0,num(prev.invoiced)>0?num(prev.expenses)/num(prev.invoiced)*100:0,false):null} spark={ser(r=>num(r.invoiced)>0?num(r.expenses)/num(r.invoiced)*100:0)} window={winLabel} partial={sparkPartial}
        onClick={()=>setDrill(cardSheet("Expenses as a share of sales","#F5C000",(num(cur.invoiced)>0?num(cur.expenses)/num(cur.invoiced)*100:0).toFixed(1)+"%","pct",r=>num(r.invoiced)>0?num(r.expenses)/num(r.invoiced)*100:0))}/>
      <Kpi label="Goods transport" value={fmtK(num(cur.direct))} color="#E8A45B" delta={prev?pctDelta(cur.direct,prev.direct,false):null} sub="counted with cost of goods"/>
      <Kpi label="Largest category" value={topCat?fmtK(topCat[1]):"None yet"} color="#8899AA" delta={topCat&&R.pFrom?pctDelta(topCat[1],prevCats[topCat[0]]||0,false):null} sub={topCat?topCat[0]:""}/>
    </div>
  </>);

  return (
    <div>
      <div className="chips" style={{marginBottom:10}}>
        {SECTIONS.map(([id,label])=><button key={id} className={`chip${section===id?" on":""}`} onClick={()=>setSection(id)}>{label}</button>)}
      </div>
      <div style={{display:"flex",gap:6,marginBottom:10}}>
        {PERIODS.map(([id,label])=><button key={id} onClick={()=>setPeriod(id)} style={{flex:1,padding:"6px 4px",fontSize:13,borderRadius:8,border:"1px solid #1A2A4A",background:period===id?"#1A2A4A":"transparent",color:period===id?"#F5C000":"#8A97A8",fontWeight:period===id?700:500,cursor:"pointer",fontFamily:"inherit"}}>{label}</button>)}
      </div>
      {anErr&&<div className="card" style={{color:"#E8A45B",fontSize:14,lineHeight:1.45}}>{anErr}</div>}
      {!an&&!anErr&&<div style={{textAlign:"center",padding:"1.5rem",color:"#8A97A8"}}>Loading...</div>}
      {an&&cur&&snap&&<>
        <div style={{fontSize:12,color:"#8A97A8",marginBottom:10}}>Showing {R.label}.</div>
        <div className="card" style={{borderLeft:"3px solid #F5C000",fontSize:14,lineHeight:1.5,color:"#E8E2D4"}}>{soWhat()}</div>
        {section==="business"&&businessView()}
        {section==="sales"&&salesView()}
        {section==="stock"&&stockView()}
        {section==="expenses"&&expensesView()}
      </>}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,margin:"14px 0 8px"}}>
        <button className="btn-g" onClick={()=>exportCSV("sales")} style={{fontSize:14}}>Export sales</button>
        <button className="btn-g" onClick={()=>exportCSV("expenses")} style={{fontSize:14}}>Export expenses</button>
        <button className="btn-g" onClick={()=>exportCSV("stock")} style={{fontSize:14}}>Export stock</button>
        <button className="btn-g" onClick={()=>exportCSV("money")} style={{fontSize:14}}>Export money</button>
        <button className="btn-g" onClick={()=>exportCSV("losses")} style={{fontSize:14}}>Export losses</button>
      </div>
      <button className="btn-g" onClick={loadAll} style={{width:"100%",fontSize:14}}>Refresh</button>

      {sheet&&(()=>{
        const r=typeRows.find(x=>x.name===sheet); if(!r) return null;
        const c=r.c, items=c&&c.items?c.items:[];
        const eU=ewma(r.series), sU=sdev(r.series)*2;
        const col=STATUS_COLOR[r.status]||"#8A97A8";
        return (
          <div onClick={()=>setSheet(null)} style={{position:"fixed",inset:0,background:"rgba(5,10,31,0.8)",zIndex:150,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
            <div onClick={e=>e.stopPropagation()} style={{background:"#0A1128",borderTop:`3px solid ${col}`,borderRadius:"16px 16px 0 0",width:"100%",maxWidth:500,maxHeight:"85vh",display:"flex",flexDirection:"column"}}>
              <div style={{padding:"16px 18px",borderBottom:"1px solid #1A2A4A",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div><div style={{fontSize:17,fontWeight:700}}>{r.name}{r.status&&<span style={{marginLeft:8,fontSize:11,fontWeight:700,padding:"2px 8px",borderRadius:100,border:`1px solid ${col}`,color:col}}>{r.status}</span>}</div><div style={{fontSize:12,color:"#8A97A8",marginTop:2}}>{R.label}</div></div>
                <button onClick={()=>setSheet(null)} className="x-close" aria-label="Close">×</button>
              </div>
              <div style={{overflowY:"auto",padding:"10px 18px 24px"}}>
                <div style={{fontSize:14,lineHeight:1.5,color:"#E8E2D4",marginBottom:10}}>{planNote(r.status,r.cover,r.stockUnits,r.selling)}</div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}><div style={{fontSize:12,color:"#8A97A8"}}>Weekly units, last {Math.min(12,r.series.length)} weeks</div><Spark vals={r.series} color={col}/></div>
                {c?<>
                  <Row label="Units sold" value={fmt(c.units)}/>
                  <Row label="Sales" value={"KSh "+fmt(c.revenue)} color="#4CAF50"/>
                  <Row label="Margin" sub="before goods transport and expenses" value={(num(c.revenue)>0?num(c.margin)/num(c.revenue)*100:0).toFixed(1)+"%"}/>
                  <Row label="Discount given" sub="quoted price against price sold" value={(num(c.revenue)+num(c.discount)>0?num(c.discount)/(num(c.revenue)+num(c.discount))*100:0).toFixed(1)+"%"}/>
                </>:<div style={{fontSize:14,color:"#8A97A8",padding:"6px 0"}}>No sales of this type in this period.</div>}
                {r.series.length>0&&<Row label="Expected next 4 weeks" sub={r.series.length>1?`range ${fmt(Math.max(0,4*eU-sU))} to ${fmt(4*eU+sU)} units`:""} value={fmt(4*eU)+" units"}/>}
                <Row label="Stock on hand" value={`${fmt(r.stockUnits)} unit${r.stockUnits===1?"":"s"}`} sub={r.ov?`worth ${fmtK(num(r.ov.stock_cost))} at cost`:""}/>
                {r.name==="Untyped"&&untyped.length>0&&<>
                  <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",margin:"16px 0 4px"}}>Give each a type</div>
                  <datalist id="karu-rt-types">{typeRows.filter(x=>x.name!=="Untyped").map(x=><option key={x.name} value={x.name}/>)}</datalist>
                  {untyped.map(n=><TypeSetter key={n} item={n} onSave={saveType}/>)}
                </>}
                {items.length>0&&<>
                  <div style={{fontSize:13,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",margin:"16px 0 6px"}}>Items in this type</div>
                  <div style={{overflowX:"auto"}}>
                    <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,minWidth:340}}>
                      <thead><tr>{["Item","Units","Share","Margin","Disc."].map(h=><th key={h} style={{textAlign:h==="Item"?"left":"right",padding:"4px 4px 6px",color:"#AEB9C7",fontWeight:600,borderBottom:"1px solid #1A2A4A"}}>{h}</th>)}</tr></thead>
                      <tbody>{items.map(it=>(
                        <tr key={it.item} style={{borderBottom:"1px solid #0F1A3A"}}>
                          <td style={{padding:"7px 4px",color:"#E8E2D4"}}>{it.item}</td>
                          <td style={{textAlign:"right",padding:"7px 4px"}}>{fmt(it.units)}</td>
                          <td style={{textAlign:"right",padding:"7px 4px"}}>{num(c.revenue)>0?Math.round(num(it.revenue)/num(c.revenue)*100):0}%</td>
                          <td style={{textAlign:"right",padding:"7px 4px",color:"#F5C000"}}>{num(it.revenue)>0?(num(it.margin)/num(it.revenue)*100).toFixed(0):0}%</td>
                          <td style={{textAlign:"right",padding:"7px 4px"}}>{num(it.revenue)+num(it.discount)>0?(num(it.discount)/(num(it.revenue)+num(it.discount))*100).toFixed(0):0}%</td>
                        </tr>))}</tbody>
                    </table>
                  </div>
                </>}
              </div>
            </div>
          </div>);
      })()}
      {drill&&(
        <div onClick={()=>setDrill(null)} style={{position:"fixed",inset:0,background:"rgba(5,10,31,0.8)",zIndex:150,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
          <div onClick={e=>e.stopPropagation()} style={{background:"#0A1128",borderTop:`3px solid ${drill.color}`,borderRadius:"16px 16px 0 0",width:"100%",maxWidth:500,maxHeight:"80vh",display:"flex",flexDirection:"column"}}>
            <div style={{padding:"16px 18px",borderBottom:"1px solid #1A2A4A",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div><div style={{fontSize:15,fontWeight:600}}>{drill.title}</div><div style={{fontSize:18,fontWeight:700,color:drill.color,marginTop:2}}>{drill.totalText!==undefined?drill.totalText:`${drill.total<0?"-":""}KSh ${Math.abs(drill.total).toLocaleString()}`}</div></div>
              <button onClick={()=>setDrill(null)} className="x-close" aria-label="Close">×</button>
            </div>
            <div style={{overflowY:"auto",padding:"8px 18px 24px"}}>
              {drill.chart&&<div style={{marginBottom:drill.rows.length?16:4}}>
                <MonthChart points={drill.chart.points} color={drill.chart.color} kind={drill.chart.kind}/>
                {drill.chart.points.some(p=>p.partial)&&
                  <div style={{fontSize:12,color:"#8A97A8",marginTop:6,textAlign:"center"}}>
                    The hollow point is {monLabel(drill.chart.points[drill.chart.points.length-1].month)}, still running.
                  </div>}
              </div>}
              {drill.rows.length===0?(drill.chart?null:<div style={{color:"#8A97A8",textAlign:"center",padding:"24px 0",fontSize:14}}>Nothing in this period.</div>):drill.rows.map((r,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",padding:"10px 0",borderBottom:i<drill.rows.length-1?"1px solid #101B36":"none"}}>
                  <div style={{flex:1,minWidth:0,paddingRight:10}}><div style={{fontSize:14,fontWeight:500}}>{r.label}</div>{r.sub&&<div style={{fontSize:13,color:"#8A97A8"}}>{r.sub}</div>}</div>
                  <div style={{fontSize:14,fontWeight:600,color:r.amount<0?"#E85B5B":"#E8E2D4",whiteSpace:"nowrap"}}>{r.amount<0?"-":""}KSh {Math.abs(r.amount).toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
