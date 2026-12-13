// Shared helpers for the Reports tab and the Home page.
// ---------- small helpers ----------
export const fmt = n => Math.round(Number(n)||0).toLocaleString();
export const num = v => Number(v)||0;
export const pctChange = (cur,prev) => { cur=num(cur); prev=num(prev); if(prev===0) return cur===0?0:null; return (cur-prev)/Math.abs(prev)*100; };
// Returns {text,tone} for a change. tone: good, bad or flat. upGood says whether a rise is good news.
export const pctDelta = (cur,prev,upGood=true) => {
  const p=pctChange(cur,prev);
  if(p===null) return {text:"New",tone:"flat"};
  if(Math.abs(p)<0.5) return {text:"No change",tone:"flat"};
  return {text:(p>0?"+":"")+p.toFixed(0)+"%",tone:(p>0)===upGood?"good":"bad"};
};
export const ptsDelta = (cur,prev,upGood=true) => {
  const d=cur-prev; if(Math.abs(d)<0.05) return {text:"No change",tone:"flat"};
  return {text:(d>0?"+":"")+d.toFixed(1)+" pts",tone:(d>0)===upGood?"good":"bad"};
};
export const TONE = {good:"#4CAF50",bad:"#E85B5B",flat:"#8A97A8"};
export const trendOf = vals => { if(!vals||vals.length<2) return null; const last=vals[vals.length-1]; const prior=vals.slice(0,-1); const m=prior.reduce((a,b)=>a+b,0)/prior.length; const d=(last-m)/(Math.abs(m)||1); return d>0.1?"Rising":d<-0.1?"Falling":"Steady"; };

// Dates are plain YYYY-MM-DD strings, matching how the app stamps records.
export const pd = s => { const [y,m,d]=s.split("-").map(Number); return new Date(Date.UTC(y,m-1,d)); };
export const ds = dt => dt.toISOString().slice(0,10);
export const addDays = (s,n) => { const d=pd(s); d.setUTCDate(d.getUTCDate()+n); return ds(d); };
export const clampDay = (y,m,d) => { const last=new Date(Date.UTC(y,m,0)).getUTCDate(); return ds(new Date(Date.UTC(y,m-1,Math.min(d,last)))); };
export function rangesFor(period,today){
  const [y,m,d]=today.split("-").map(Number);
  if(period==="week") return {from:addDays(today,-6),to:today,pFrom:addDays(today,-13),pTo:addDays(today,-7),label:"the last 7 days, against the 7 days before"};
  if(period==="month"){ const pm=m===1?12:m-1, py=m===1?y-1:y; return {from:clampDay(y,m,1),to:today,pFrom:clampDay(py,pm,1),pTo:clampDay(py,pm,d),label:`days 1 to ${d} of this month, against the same days last month`}; }
  if(period==="year") return {from:`${y}-01-01`,to:today,pFrom:`${y-1}-01-01`,pTo:clampDay(y-1,m,d),label:"this year so far, against the same days last year"};
  return {from:"2000-01-01",to:today,pFrom:null,pTo:null,label:"all time"};
}
export const ewma = (vals,a=0.4) => { if(!vals.length) return 0; let e=vals[0]; for(let i=1;i<vals.length;i++) e=a*vals[i]+(1-a)*e; return e; };
export const sdev = vals => { if(vals.length<2) return 0; const m=vals.reduce((x,y)=>x+y,0)/vals.length; return Math.sqrt(vals.reduce((t,v)=>t+(v-m)**2,0)/(vals.length-1)); };
export const sumOf = a => a.reduce((x,y)=>x+y,0);
export const weekStart = str => addDays(str,-((pd(str).getUTCDay()+6)%7)); // weeks start on Monday
export const STATUS_COLOR = {Slow:"#E85B5B",Slowing:"#E8A45B",Rising:"#4CAF50",Normal:"#8A97A8"};
// Status from the last few weeks against the weeks before them (equal-sized windows) and from how long since the last sale
// against the usual gap between sales. Uses whatever history exists.
export function statusFor(ov,series){
  const k=Math.min(4,Math.floor(series.length/2));
  const ch=k>=1&&sumOf(series.slice(-2*k,-k))>0?(sumOf(series.slice(-k))-sumOf(series.slice(-2*k,-k)))/sumOf(series.slice(-2*k,-k)):null;
  const gr=ov&&num(ov.usual_gap)>0&&ov.days_since!=null?num(ov.days_since)/num(ov.usual_gap):null;
  if((ch!==null&&ch<=-0.4)||(gr!==null&&gr>=3)) return "Slow";
  if((ch!==null&&ch<=-0.2)||(gr!==null&&gr>=2)) return "Slowing";
  if(ch!==null&&ch>=0.2) return "Rising";
  if(ch===null&&gr===null) return null;
  return "Normal";
}
export function planNote(status,cover,stockUnits,selling){
  if(selling&&stockUnits<=0) return "Out of stock. Sales may be lost until the next order.";
  if((status==="Slow"||status==="Slowing")&&cover!==null&&cover>8) return "Selling slower and plenty in stock. Hold the next order, and promote it or bundle it with a strong type.";
  if(status==="Slow"||status==="Slowing") return "Selling slower than usual. Promote it and follow up open quotes before ordering more.";
  if(status==="Rising"&&cover!==null&&cover<4) return "Selling faster than usual and stock is getting low. Check the next order.";
  if(cover!==null&&cover<3) return "Stock is low against the sales pace. Plan the next order.";
  return "Steady. No action needed.";
}

export const daysIn = (y,m) => new Date(Date.UTC(y,m,0)).getUTCDate();

// Running sales through the month: this month so far, last month, the usual range of the previous months,
// and where the month is likely to finish if it follows the usual shape. rows = [{d, invoiced}] from the last few months.
export function paceFrom(rows,today){
  const [y,m,d]=today.split("-").map(Number);
  const daily={}; rows.forEach(r=>{ const k=String(r.d).slice(0,10); daily[k]=(daily[k]||0)+num(r.invoiced); });
  const key=(yy,mm,day)=>`${yy}-${String(mm).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
  const curve=(yy,mm)=>{ const n=daysIn(yy,mm); let c=0; const a=[]; for(let day=1;day<=n;day++){ c+=daily[key(yy,mm,day)]||0; a.push(c); } return a; };
  const at=(c,day)=>c[Math.min(day,c.length)-1];
  const n=daysIn(y,m);
  const cur=curve(y,m).slice(0,d);
  const prev=[]; let py=y, pm=m;
  for(let k=0;k<3;k++){ pm--; if(pm===0){ pm=12; py--; } const c=curve(py,pm); if(c[c.length-1]>0) prev.push({y:py,m:pm,curve:c}); }
  const last=prev.length&&prev[0].y*12+prev[0].m===y*12+m-1?prev[0]:null;
  const soFar=cur[d-1]||0;
  const lastAt=last?at(last.curve,d):null;
  const fracs=prev.map(p=>at(p.curve,d)/p.curve[p.curve.length-1]).filter(f=>isFinite(f)&&f>0);
  const f=fracs.length?sumOf(fracs)/fracs.length:null;
  const ok=f!==null&&f>=0.1;
  const est=ok?soFar/f:null;
  const lo=ok?soFar/Math.max(...fracs):null, hi=ok?soFar/Math.min(...fracs):null;
  const band=prev.length>=2?Array.from({length:n},(_,i)=>{ const v=prev.map(p=>at(p.curve,i+1)); return [Math.min(...v),Math.max(...v)]; }):null;
  return {d,n,cur,last,lastAt,soFar,est,lo,hi,f,band,months:prev.length,lastTotal:last?last.curve[last.curve.length-1]:null};
}

// Status and weeks of stock for each product type, from the weekly view and the overview function.
export function typeStatuses(weekly,overview,today){
  const first=weekly.reduce((mn,r)=>{ const w=String(r.week).slice(0,10); return !mn||w<mn?w:mn; },null);
  const weeks=[]; for(let w=addDays(weekStart(today),-7);weeks.length<12&&first&&w>=first;w=addDays(w,-7)) weeks.unshift(w);
  const wmap=new Map(weekly.map(r=>[String(r.week).slice(0,10)+"|"+r.product_type,r]));
  const ov=Object.fromEntries(overview.map(t=>[t.type,t]));
  return [...new Set(weekly.map(r=>r.product_type))].filter(n=>n!=="Untyped").map(name=>{
    const series=weeks.map(w=>{ const r=wmap.get(w+"|"+name); return r?num(r.units):0; });
    const o=ov[name]||null, recent=series.slice(-4), rate=recent.length?sumOf(recent)/recent.length:0, stock=o?num(o.stock_units):0;
    return {name,status:statusFor(o,series),cover:rate>0?stock/rate:null,stock,rate};
  });
}

// What a reconciliation gap was for. The choice is stored on the money entry (ref = "cause:<code>").
export const RECON_CAUSES = [["interest","Bank interest"],["charges","Bank or M-Pesa charges"],["banked","Cash banked, not recorded"],["received","Money received, not recorded"],["paid","Payment made, not recorded"],["other","Other"]];
export const causeLabel = code => { const f=RECON_CAUSES.find(c=>c[0]===code); return f?f[1]:"No cause recorded"; };

// Reconciliation corrections by month (last 6), by account, by cause, and how long since each account was last reconciled.
export function reconSummary(rows,today){
  const live=(rows||[]).filter(r=>r.type==="reconciliation"&&!r.reversed);
  const dateOf=r=>String(r.date||r.created_at||"").slice(0,10);
  const [y,m]=today.split("-").map(Number);
  const keys=[]; for(let i=5;i>=0;i--){ let yy=y, mm=m-i; while(mm<=0){ mm+=12; yy--; } keys.push(`${yy}-${String(mm).padStart(2,"0")}`); }
  const by=Object.fromEntries(keys.map(k=>[k,{month:k,cash:0,sacco:0,petty:0,net:0,abs:0,n:0}]));
  live.forEach(r=>{ const k=dateOf(r).slice(0,7); if(by[k]){ const a=num(r.amount); by[k][r.account]=(by[k][r.account]||0)+a; by[k].net+=a; by[k].abs+=Math.abs(a); by[k].n++; } });
  const series=keys.map(k=>by[k]);
  const lastDate={}; live.forEach(r=>{ const d=dateOf(r); if(d&&(!lastDate[r.account]||d>lastDate[r.account])) lastDate[r.account]=d; });
  const causes={}; live.forEach(r=>{ const c=String(r.ref||"").startsWith("cause:")?String(r.ref).slice(6):"none"; causes[c]=(causes[c]||0)+num(r.amount); });
  const recent=[...live].sort((a,b)=>dateOf(b).localeCompare(dateOf(a))).slice(0,8);
  const daysSince=acct=>lastDate[acct]?Math.round((pd(today)-pd(lastDate[acct]))/86400000):null;
  return {series,thisM:series[5],lastM:series[4],lastDate,causes,recent,daysSince,count:live.length};
}

// Break-even from the monthly profit view. Overhead = operating expenses (goods transport is already inside gross profit).
// Uses the last 3 complete months; if there is none yet, the current month so far.
export function breakEven(monthly,today){
  const nowM=today.slice(0,7);
  let base=(monthly||[]).filter(r=>String(r.month).slice(0,7)<nowM).slice(-3);
  if(!base.length) base=(monthly||[]).slice(-1);
  const n=base.length;
  if(!n) return {overhead:0,margin:0,be:null,net:0,months:0,keys:[]};
  const inv=sumOf(base.map(r=>num(r.invoiced))), gp=sumOf(base.map(r=>num(r.gross_profit)));
  const overhead=sumOf(base.map(r=>num(r.expenses)))/n;
  const margin=inv>0?gp/inv:0;
  return {overhead,margin,be:margin>0&&overhead>0?overhead/margin:null,net:sumOf(base.map(r=>num(r.net_profit)))/n,months:n,keys:base.map(r=>String(r.month).slice(0,7))};
}
// Weeks of overhead covered by cash and bank.
export const runwayWeeks = (liquid,overhead) => overhead>0?liquid/overhead*(52/12):null;

// ---------- Rolling dated rows up by month and year ----------
// The month you are in stays open, a row each. A month that has ended becomes one row. A year
// that has ended becomes one row holding its months. Returns plain descriptors so the shape can
// be checked without rendering anything.
//   { kind:"row",   row }
//   { kind:"month"|"year", key, label, sub, totals, children:[...] }
// dateOf pulls the YYYY-MM-DD off a row. sumKeys names the numeric fields to total. labelOne
// turns a count into the line under a group label.
export const MONTH_NAMES=["January","February","March","April","May","June","July","August","September","October","November","December"];
export function rollUpByMonth(rows,today,{dateOf,sumKeys,noun="supplier"}={}){
  if(!rows||!rows.length) return [];
  const get=dateOf||(r=>String((r.o&&r.o.date)||""));
  const keys=sumKeys||["items","cost","paid","bal"];
  const ymOf=r=>String(get(r)||"").slice(0,7), yOf=r=>String(get(r)||"").slice(0,4);
  const tot=rs=>keys.reduce((a,k)=>({...a,[k]:rs.reduce((n,r)=>n+num(r[k]),0)}),{});
  const cnt=n=>`${n} ${noun}${n===1?"":"s"}`;
  const curM=String(today).slice(0,7), curY=String(today).slice(0,4);
  const out=rows.filter(r=>ymOf(r)===curM).map(row=>({kind:"row",row}));
  const months={}, years={};
  rows.forEach(r=>{
    const ym=ymOf(r), y=yOf(r);
    if(ym===curM) return;
    if(y===curY){ (months[ym]=months[ym]||[]).push(r); } else { (years[y]=years[y]||[]).push(r); }
  });
  Object.keys(months).sort().reverse().forEach(ym=>{
    const [yy,mm]=ym.split("-");
    out.push({kind:"month",key:"m:"+ym,label:`${MONTH_NAMES[Number(mm)-1]} ${yy}`,sub:cnt(months[ym].length),
      totals:tot(months[ym]),children:months[ym].map(row=>({kind:"row",row}))});
  });
  Object.keys(years).sort().reverse().forEach(y=>{
    const byM={}; years[y].forEach(r=>{ const k=ymOf(r); (byM[k]=byM[k]||[]).push(r); });
    const ks=Object.keys(byM).sort().reverse();
    out.push({kind:"year",key:"y:"+y,label:y,
      sub:`${ks.length} month${ks.length===1?"":"s"} · ${cnt(years[y].length)}`,
      totals:tot(years[y]),
      children:ks.map(ym=>({kind:"month",key:"y"+y+":m"+ym,label:MONTH_NAMES[Number(ym.split("-")[1])-1],
        sub:cnt(byM[ym].length),totals:tot(byM[ym]),children:byM[ym].map(row=>({kind:"row",row}))}))});
  });
  return out;
}
export const rollUpReceived=(rows,today)=>rollUpByMonth(rows,today);
