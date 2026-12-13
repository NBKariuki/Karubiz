import { useState, useEffect } from "react";
import { CAT_OPTS, errMsg, fmtK, logAudit, logIntake, recordMoney, sb, todayStr } from "../lib";
import { rollUpReceived } from "../analytics";
import { ProductSearch } from "../screens/ProductSearch";
import { DataTable, GroupTable } from "../screens/Panel";

const blankItem=()=>({name:"",category:"living",qty:1,est_cost:""});
const blankSub=()=>({supplier:"",status:"draft",deposit_paid:0,items:[blankItem()]});

export function OrdersTab({user,onMoney,initialFilter}){
  const [orders,setOrders]=useState([]); const [suppliers,setSuppliers]=useState([]); const [stockRows,setStockRows]=useState([]);
  const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false);
  const [filter,setFilter]=useState(initialFilter||"open");
  const [openRow,setOpenRow]=useState(null);
  // The new-order wizard. Nothing reaches the database until Save or Pay, so an abandoned
  // order leaves nothing behind. The old flow created the row first and swept up empties after.
  const [wiz,setWiz]=useState(null);
  const [payOn,setPayOn]=useState(null); const [payAmt,setPayAmt]=useState(""); const [payFrom,setPayFrom]=useState("sacco");
  // Pointing an order at the trip its goods actually arrived as, for orders received under
  // the old New Trip form and never closed.
  const [linkOn,setLinkOn]=useState(null); const [linkTrips,setLinkTrips]=useState(null);
  const [linkPick,setLinkPick]=useState(""); const [linkWhy,setLinkWhy]=useState("");

  const load=async()=>{ setLoading(true);
    try{
      const [o,s,st]=await Promise.all([
        sb.get("karu_orders","select=*&order=created_at.desc"),
        sb.get("karu_suppliers","select=*&order=last_used.desc.nullslast").catch(()=>[]),
        // So the search can show how many of a thing is already in the building before you buy more.
        sb.get("karu_stock","select=id,name,trip_no,qty_in,qty_sold,qty_adjusted,selling_price").catch(()=>[])
      ]);
      setOrders(o); setSuppliers(s); setStockRows(st||[]);
    }catch(e){console.error(e);}
    setLoading(false);
  };
  useEffect(()=>{load();},[]);
  // Arriving from the Home card on a single unpaid supplier, open it rather than making them tap again.
  const [autoDone,setAutoDone]=useState(false);
  useEffect(()=>{
    if(autoDone||loading||initialFilter!=="unpaid") return;
    const hits=[]; orders.forEach(o=>(o.suppliers||[]).forEach((s,si)=>{
      if(stOf(s)==="cancelled") return;
      if(subTotal(s)-Number(s.deposit_paid||0)>0.5) hits.push(`${o.id}:${si}`);
    }));
    if(hits.length===1) setOpenRow(hits[0]);
    setAutoDone(true);
  },[loading,orders]);

  const subTotal=s=>(s.items||[]).reduce((t,i)=>t+(Number(i.qty||1)*Number(i.est_cost||0)),0);
  const orderTotal=subs=>(subs||[]).filter(s=>s.status!=="cancelled").reduce((t,s)=>t+subTotal(s),0);
  const supSuggest=v=>{ const q=(v||"").toLowerCase().trim(); return q?suppliers.filter(s=>s.name.toLowerCase().includes(q)).slice(0,5):[]; };
  const rememberSupplier=async(nm)=>{
    nm=(nm||"").trim(); if(!nm) return;
    try{ await sb.post("karu_suppliers",{name:nm,last_used:todayStr()}); }
    catch{ try{ const ex=await sb.get("karu_suppliers",`select=id&name=eq.${encodeURIComponent(nm)}`); if(ex[0]) await sb.patch("karu_suppliers",ex[0].id,{last_used:todayStr()}); }catch{} }
  };
  const cleanSubs=subs=>subs.map(s=>({
    supplier:(s.supplier||"").trim(),
    status:s.status||"draft",
    deposit_paid:Number(s.deposit_paid||0),
    deposit_from:s.deposit_from||null,
    received_trip_no:s.received_trip_no||null,
    items:(s.items||[]).filter(i=>(i.name||"").trim()).map(i=>({name:i.name,category:i.category,qty:Number(i.qty)||1,est_cost:Number(i.est_cost)||0}))
  }));
  // A draft is saved but uncommitted: no deposit, nothing ordered, nothing received. Orders made
  // before v93 say 'pending' for the same state, so the two are read as one.
  const stOf=s=>{ const v=s.status||"draft"; return v==="pending"?"draft":v; };
  const isDraft=o=>o.status==="draft"||o.status==="pending";
  const orderStatus=subs=>{
    const live=(subs||[]).filter(s=>stOf(s)!=="cancelled");
    if(!live.length) return "cancelled";
    if(live.every(s=>stOf(s)==="draft")) return "draft";
    if(live.every(s=>stOf(s)==="received")) return "received";
    return "ordered";
  };
  const persistOrder=async(o,subs,extra={})=>{
    const clean=cleanSubs(subs);
    const patch={suppliers:clean,est_total:orderTotal(clean),status:orderStatus(clean),updated_at:new Date().toISOString(),...extra};
    await sb.patch("karu_orders",o.id,patch);
    return patch;
  };
  const nextOrderNo=async()=>{
    try{ return await sb.rpc("karu_next_order_no",{}); }
    catch(e){ if(!/PGRST202|Could not find the function/.test(e.message)) throw e;
      const n=Math.max(0,...orders.map(x=>parseInt(String(x.order_no||"").replace(/\D/g,""),10)||0))+1;
      return `KARU-ORD-${String(n).padStart(3,"0")}`; }
  };

  // ── The wizard ──────────────────────────────────────────────────────────────
  const wUp=(si,patch)=>setWiz(w=>({...w,subs:w.subs.map((s,i)=>i===si?{...s,...patch}:s)}));
  const wItem=(si,ii,f,v)=>setWiz(w=>({...w,subs:w.subs.map((s,i)=>i===si?{...s,items:s.items.map((it,j)=>j===ii?{...it,[f]:v}:it)}:s)}));
  const wAddItem=si=>setWiz(w=>({...w,subs:w.subs.map((s,i)=>i===si?{...s,items:[...s.items,blankItem()]}:s)}));
  const wRmItem=(si,ii)=>setWiz(w=>({...w,subs:w.subs.map((s,i)=>i===si?{...s,items:s.items.length>1?s.items.filter((_,j)=>j!==ii):s.items}:s)}));
  const wAddSupplier=()=>setWiz(w=>({...w,subs:[...w.subs,blankSub()]}));
  const wRmSupplier=si=>setWiz(w=>({...w,subs:w.subs.length>1?w.subs.filter((_,i)=>i!==si):w.subs}));

  const wizReady=()=>{
    const subs=wiz?.subs||[];
    if(!subs.length) return "Add a supplier.";
    for(const s of subs){
      if(!(s.supplier||"").trim()) return "Every supplier needs a name.";
      if(!(s.items||[]).some(i=>(i.name||"").trim())) return `${s.supplier} has no items.`;
    }
    return null;
  };
  // Creates the order. status 'draft' writes nothing to the ledger; paying promotes it.
  const createOrder=async(subs,status)=>{
    const orderNo=await nextOrderNo();
    const clean=cleanSubs(subs).map(s=>({...s,status}));
    const [created]=await sb.post("karu_orders",{order_no:orderNo,date:todayStr(),suppliers:clean,
      est_total:orderTotal(clean),status:orderStatus(clean),notes:"",created_by:user.full_name});
    await logIntake({order_no:orderNo,event:status==="draft"?"order_drafted":"order_started",by:user.full_name});
    for(const s of clean) await rememberSupplier(s.supplier);
    return created;
  };
  const saveDraft=async()=>{
    const bad=wizReady(); if(bad){alert(bad);return;}
    setBusy(true);
    try{ await createOrder(wiz.subs,"draft"); setWiz(null); await load(); }
    catch(e){alert("Could not save: "+errMsg(e));}
    setBusy(false);
  };
  const saveAndPay=async()=>{
    const bad=wizReady(); if(bad){alert(bad);return;}
    const amt=Number(wiz.payAmt);
    if(!amt||amt<=0){alert("Enter what you are paying.");return;}
    const total=orderTotal(cleanSubs(wiz.subs));
    if(amt>total){alert(`That is more than the order total of ${fmtK(total)}.`);return;}
    setBusy(true);
    try{
      // The payment lands on the first supplier unless there is only one, which is the usual case.
      const created=await createOrder(wiz.subs,"ordered");
      const subs=(created.suppliers||[]).map((s,i)=>i===0?{...s,deposit_paid:amt,deposit_from:wiz.payFrom}:s);
      await persistOrder(created,subs);
      await recordMoney({account:wiz.payFrom,amount:-amt,type:"order_deposit",ref:created.order_no,
        description:`Deposit · ${created.order_no} · ${subs[0].supplier}`,date:todayStr(),recorded_by:user.full_name});
      await logAudit({trip_no:null,record_id:created.id,action:"order_deposit",field_changed:`${created.order_no} · ${subs[0].supplier}`,
        old_value:"0",new_value:String(amt),reason:`Deposit from ${wiz.payFrom}`,changed_by:user.full_name});
      await logIntake({order_no:created.order_no,supplier:subs[0].supplier,event:"deposit_paid",amount:amt,account:wiz.payFrom,by:user.full_name});
      if(onMoney) onMoney();
      setWiz(null); await load();
    }catch(e){alert("Could not save: "+errMsg(e));}
    setBusy(false);
  };

  // ── Row actions ─────────────────────────────────────────────────────────────
  const rowPay=async(o,si)=>{
    const a=Number(payAmt); if(!a||a<=0){alert("Enter an amount.");return;}
    const sub=o.suppliers[si]; const owed=Math.max(0,subTotal(sub)-Number(sub.deposit_paid||0));
    if(a>owed){alert(`That is more than the ${fmtK(owed)} still owed on this supplier.`);return;}
    setBusy(true);
    try{
      const subs=o.suppliers.map((s,i)=>i===si?{...s,status:stOf(s)==="draft"?"ordered":s.status,deposit_paid:Number(s.deposit_paid||0)+a,deposit_from:payFrom}:s);
      await persistOrder(o,subs);
      await recordMoney({account:payFrom,amount:-a,type:"order_deposit",ref:o.order_no,
        description:`Deposit · ${o.order_no} · ${sub.supplier}`,date:todayStr(),recorded_by:user.full_name});
      await logAudit({trip_no:null,record_id:o.id,action:"order_deposit",field_changed:`${o.order_no} · ${sub.supplier}`,
        old_value:String(sub.deposit_paid||0),new_value:String(Number(sub.deposit_paid||0)+a),reason:`Deposit from ${payFrom}`,changed_by:user.full_name});
      await logIntake({order_no:o.order_no,supplier:sub.supplier,event:"deposit_paid",amount:a,account:payFrom,by:user.full_name});
      if(onMoney) onMoney();
      setPayOn(null); setPayAmt(""); await load();
    }catch(e){alert("Failed: "+errMsg(e));}
    setBusy(false);
  };
  const openLink=async key=>{
    setLinkOn(key); setLinkPick(""); setLinkWhy(""); setLinkTrips(null);
    try{ setLinkTrips(await sb.rpc("karu_unlinked_trips",{})); }
    catch(e){ setLinkTrips([]); alert("Could not list trips: "+errMsg(e)); }
  };
  const rowLink=async(o,si)=>{
    if(!linkPick){alert("Pick the trip the goods came in as.");return;}
    if(!linkWhy.trim()){alert("Say why, so the history makes sense later.");return;}
    setBusy(true);
    try{
      await sb.rpc("karu_link_supplier_trip",{p:{order_no:o.order_no,supplier_index:si,trip_no:linkPick,
        reason:linkWhy.trim(),by:user.full_name}});
      setLinkOn(null); await load();
    }catch(e){alert("Could not link: "+errMsg(e));}
    setBusy(false);
  };
  const rowUnlink=async(o,trip_no)=>{
    if(!window.confirm(`Undo the link between ${o.order_no} and ${trip_no}? The trip and its stock stay exactly as they are.`)) return;
    setBusy(true);
    try{ await sb.rpc("karu_unlink_supplier_trip",{p:{order_no:o.order_no,trip_no,by:user.full_name}}); await load(); }
    catch(e){alert("Could not undo: "+errMsg(e));}
    setBusy(false);
  };
  const rowReceive=async(o,si)=>{
    const sub=o.suppliers[si];
    setBusy(true);
    try{
      const r=await sb.rpc("karu_receive_supplier",{p:{order_no:o.order_no,supplier_index:si,date:todayStr(),by:user.full_name}});
      await load();
      if(r) alert(`${r.items} item${Number(r.items)===1?"":"s"} from ${sub.supplier} are now in stock as ${r.trip_no}. No money moved. Set selling prices in Stock, then lock it.`);
    }catch(e){
      alert(/PGRST202|Could not find the function/.test(e.message)
        ?"Update needed: run KARU_RECEIVE_V1.sql in Supabase."
        :"Could not receive: "+errMsg(e));
    }
    setBusy(false);
  };
  const rowMark=async(o,si,status)=>{
    const sub=o.suppliers[si]; const dep=Number(sub.deposit_paid||0);
    if(status==="cancelled"&&!confirm(`Cancel ${sub.supplier||"this supplier"}?${dep>0?` The ${fmtK(dep)} deposit goes back to ${sub.deposit_from||"sacco"}.`:""}`)) return;
    setBusy(true);
    try{
      if(status==="cancelled"&&dep>0){
        const back=sub.deposit_from||"sacco";
        await recordMoney({account:back,amount:dep,type:"order_deposit_refund",ref:o.order_no,
          description:`Deposit refunded (cancelled) · ${o.order_no} · ${sub.supplier}`,date:todayStr(),recorded_by:user.full_name});
        await logAudit({trip_no:null,record_id:o.id,action:"order_cancel_refund",field_changed:`${o.order_no} · ${sub.supplier}`,
          old_value:String(dep),new_value:"0",reason:`Supplier cancelled, deposit returned to ${back}`,changed_by:user.full_name});
        await logIntake({order_no:o.order_no,supplier:sub.supplier,event:"deposit_refunded",amount:dep,account:back,note:"supplier cancelled",by:user.full_name});
        if(onMoney) onMoney();
      }
      const subs=o.suppliers.map((s,i)=>i===si?{...s,status,deposit_paid:status==="cancelled"?0:Number(s.deposit_paid||0)}:s);
      await persistOrder(o,subs);
      await logIntake({order_no:o.order_no,supplier:sub.supplier,event:"supplier_"+status,by:user.full_name});
      if(status==="ordered") await rememberSupplier(sub.supplier);
      await load();
    }catch(e){alert("Failed: "+errMsg(e));}
    setBusy(false);
  };
  const deleteDraft=async(o)=>{
    if(!confirm(`Delete ${o.order_no}? Nothing has been paid or ordered, so this leaves no trace.`)) return;
    setBusy(true);
    try{ await sb.del("karu_orders",o.id); await load(); }
    catch(e){alert("Could not delete: "+errMsg(e));}
    setBusy(false);
  };

  // ── The wizard screen ───────────────────────────────────────────────────────
  if(wiz) return (
    <div>
      <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:4}}>
        <button className="btn-g" onClick={()=>wiz.step===2?setWiz({...wiz,step:1}):setWiz(null)} style={{fontSize:13}}>{wiz.step===2?"Edit":"Cancel"}</button>
        <div style={{fontSize:15,fontWeight:600}}>{wiz.step===1?"What are you ordering?":"Check it over"}</div>
      </div>
      <div style={{fontSize:12,color:"#8A97A8",marginBottom:14}}>Step {wiz.step} of 2</div>

      {wiz.step===1&&<>
        {wiz.subs.map((s,si)=>(
          <div key={si} className="card" style={{marginBottom:10}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <div style={{fontSize:12,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em"}}>Supplier {si+1}</div>
              {wiz.subs.length>1&&<button onClick={()=>wRmSupplier(si)} style={{background:"none",border:"none",color:"#E85B5B",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Remove</button>}
            </div>
            <div className="field"><label>Supplier</label>
              <input value={s.supplier} onChange={e=>wUp(si,{supplier:e.target.value})} placeholder="Who you are buying from" list={`sup-${si}`}/>
              <datalist id={`sup-${si}`}>{supSuggest(s.supplier).map(x=><option key={x.id} value={x.name}/>)}</datalist>
            </div>
            {s.items.map((it,ii)=>(
              <div key={ii} style={{borderTop:"1px solid #16233D",paddingTop:10,marginTop:10}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                  <div style={{fontSize:12,color:"#8A97A8"}}>Item {ii+1}</div>
                  {s.items.length>1&&<button onClick={()=>wRmItem(si,ii)} style={{background:"none",border:"none",color:"#E85B5B",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>x</button>}
                </div>
                <div className="field"><label>Item</label>
                  <ProductSearch user={user} stockRows={stockRows} value={it.name}
                    onChange={v=>wItem(si,ii,"name",v)}
                    onPick={p=>{wItem(si,ii,"name",p.name); if(p.category) wItem(si,ii,"category",p.category); if(p.default_cost) wItem(si,ii,"est_cost",String(p.default_cost));}}
                    placeholder="What you are buying"/>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                  <div className="field"><label>Quantity</label><input type="number" min="1" value={it.qty} onChange={e=>wItem(si,ii,"qty",e.target.value)}/></div>
                  <div className="field"><label>Cost each (KSh)</label><input type="number" value={it.est_cost} onChange={e=>wItem(si,ii,"est_cost",e.target.value)} placeholder="0"/></div>
                </div>
                <div className="field"><label>Category</label>
                  <select value={it.category} onChange={e=>wItem(si,ii,"category",e.target.value)}>{CAT_OPTS.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
                </div>
                {Number(it.qty)>0&&Number(it.est_cost)>0&&<div style={{fontSize:13,color:"#8A97A8",textAlign:"right"}}>Line: {fmtK(Number(it.qty)*Number(it.est_cost))}</div>}
              </div>
            ))}
            <button className="btn-g" onClick={()=>wAddItem(si)} style={{width:"100%",marginTop:10,fontSize:14}}>+ Add another item</button>
            <div style={{textAlign:"right",fontSize:14,fontWeight:600,color:"#E8A45B",marginTop:10}}>{s.supplier||"This supplier"}: {fmtK(subTotal(s))}</div>
          </div>
        ))}
        <button className="btn-g" onClick={wAddSupplier} style={{width:"100%",fontSize:15,padding:11}}>+ Add another supplier</button>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",margin:"16px 0 10px",fontSize:16,fontWeight:700}}>
          <span>Total</span><span style={{color:"#F5C000"}}>{fmtK(orderTotal(wiz.subs))}</span>
        </div>
        <button className="btn-y" onClick={()=>{const bad=wizReady(); if(bad){alert(bad);return;} setWiz({...wiz,step:2});}} style={{width:"100%",padding:13,fontSize:16}}>Next</button>
      </>}

      {wiz.step===2&&<>
        <div className="card" style={{marginBottom:10}}>
          {wiz.subs.map((s,si)=>(
            <div key={si} style={{borderBottom:si<wiz.subs.length-1?"1px solid #16233D":"none",paddingBottom:8,marginBottom:8}}>
              <div style={{display:"flex",justifyContent:"space-between",fontSize:15,fontWeight:600,marginBottom:4}}>
                <span style={{color:"#F5C000"}}>{s.supplier}</span><span>{fmtK(subTotal(s))}</span>
              </div>
              {s.items.filter(i=>(i.name||"").trim()).map((it,ii)=>(
                <div key={ii} style={{display:"flex",justifyContent:"space-between",fontSize:13,color:"#8A97A8",padding:"2px 0"}}>
                  <span>{it.qty} x {it.name}</span><span>{fmtK(Number(it.qty)*Number(it.est_cost||0))}</span>
                </div>
              ))}
            </div>
          ))}
          <div style={{display:"flex",justifyContent:"space-between",fontSize:16,fontWeight:700,paddingTop:6}}>
            <span>Total</span><span style={{color:"#F5C000"}}>{fmtK(orderTotal(wiz.subs))}</span>
          </div>
        </div>

        {!wiz.paying&&<>
          <button className="btn-y" onClick={()=>setWiz({...wiz,paying:true,payAmt:"",payFrom:"sacco"})} style={{width:"100%",padding:13,fontSize:16,marginBottom:8}}>Pay now</button>
          <button className="btn-g" onClick={saveDraft} disabled={busy} style={{width:"100%",padding:12,fontSize:15}}>{busy?"Saving...":"Save as draft"}</button>
          <div style={{fontSize:12,color:"#8A97A8",textAlign:"center",marginTop:8}}>A draft can be edited, deleted, or paid later. It touches no money.</div>
        </>}

        {wiz.paying&&<div className="card">
          <div style={{fontSize:12,color:"#AEB9C7",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:10}}>Payment</div>
          <div className="field"><label>Amount (KSh)</label>
            <input type="number" autoFocus value={wiz.payAmt} onChange={e=>setWiz({...wiz,payAmt:e.target.value})} placeholder={`Up to ${fmtK(orderTotal(wiz.subs))}`}/>
          </div>
          <div className="field"><label>Paid from</label>
            <div className="tog">{[["sacco","Bank"],["cash","Cash"],["petty","Petty"]].map(([v,l])=>(
              <button key={v} className={`tog-btn${wiz.payFrom===v?" on":""}`} onClick={()=>setWiz({...wiz,payFrom:v})}>{l}</button>))}</div>
          </div>
          <button className="btn-y" onClick={saveAndPay} disabled={busy} style={{width:"100%",padding:13,fontSize:16}}>{busy?"Saving...":"Save and pay"}</button>
          <button className="btn-g" onClick={()=>setWiz({...wiz,paying:false})} style={{width:"100%",padding:11,fontSize:14,marginTop:8}}>Back</button>
        </div>}
      </>}
    </div>
  );

  // ── The list: one row per supplier ──────────────────────────────────────────
  const STATUS_COLOR={draft:"#8A97A8",ordered:"#E8A45B",received:"#4CAF50",cancelled:"#8A97A8"};
  const STATUS_LABEL={draft:"Draft",ordered:"Ordered",received:"Received",cancelled:"Cancelled"};
  const rows=[];
  orders.forEach(o=>(o.suppliers||[]).forEach((s,si)=>{
    const st=stOf(s);
    if(filter==="open"&&(st==="cancelled"||s.received_trip_no)) return;
    if(filter==="draft"&&st!=="draft") return;
    if(filter==="received"&&st!=="received") return;
    if(filter==="unpaid"&&(st==="cancelled"||s.settled_by_trip||subTotal(s)-Number(s.deposit_paid||0)<=0.5)) return;
    const cost=subTotal(s), paid=Number(s.deposit_paid||0);
    // Settled at receipt under the pre-v94 rule: the balance went out with the trip, so
    // nothing is owed however the estimate and the deposit compare.
    const settled=!!s.settled_by_trip;
    const linked=!!s.linked_trip;
    rows.push({key:`${o.id}:${si}`,o,si,s,st,cost,paid,settled,linked,items:(s.items||[]).length,
      bal:settled?0:Math.max(0,cost-paid),debt:!!s.received_trip_no&&!settled,
      supplier:s.supplier||"(no name)",
      sub:`${o.order_no} · ${String(o.date||"").slice(0,10)} · ${STATUS_LABEL[st]||st}${s.received_trip_no?" into "+s.received_trip_no:""}`});
  }));
  rows.sort((a,b)=>String(b.o.date||"").localeCompare(String(a.o.date||""))||String(b.o.order_no||"").localeCompare(String(a.o.order_no||"")));
  // ── Received, rolled up ─────────────────────────────────────────────────────────────────
  // The grouping itself lives in analytics.js so it can be checked without rendering.
  const groupRows=gs=>gs.map(g=>g.kind==="row"
    ? {...g.row,detail:detailFor(g.row)}
    : {key:g.key,supplier:g.label,sub:g.sub,group:true,...g.totals,
       detail:<GroupTable cols={cols} minWidth={320} rows={groupRows(g.children)}/>});

  const cols=[
    {key:"supplier",label:"Supplier",align:"left",color:r=>r.group?"#F5C000":(STATUS_COLOR[r.st]||"#E8E2D4"),bold:true},
    {key:"items",label:"Items",fmt:r=>r.items,color:"#8A97A8"},
    {key:"cost",label:"Cost",fmt:r=>fmtK(r.cost),color:"#E8A45B"},
    {key:"paid",label:"Paid",fmt:r=>r.paid?fmtK(r.paid):"-",color:"#4CAF50"},
    {key:"bal",label:"Balance",fmt:r=>r.bal?fmtK(r.bal):"-",color:r=>r.bal?"#F5C000":"#4CAF50",bold:true},
  ];
  const detailFor=r=>{
    const {o,si,s,st}=r;
    return (
      <div>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,marginBottom:10}}>
          <tbody>{(s.items||[]).map((it,ii)=>(
            <tr key={ii} style={{borderBottom:"1px solid #101B36"}}>
              <td style={{padding:"5px 4px",color:"#8A97A8",width:40}}>{it.qty}x</td>
              <td style={{padding:"5px 4px",color:"#E8E2D4"}}>{it.name}</td>
              <td style={{padding:"5px 4px",textAlign:"right",color:"#8A97A8",whiteSpace:"nowrap"}}>{fmtK(Number(it.est_cost||0))} ea</td>
              <td style={{padding:"5px 4px",textAlign:"right",color:"#E8A45B",whiteSpace:"nowrap"}}>{fmtK(Number(it.qty||1)*Number(it.est_cost||0))}</td>
            </tr>))}
          </tbody>
        </table>
        {payOn===r.key?(
          <div style={{background:"#0B142C",border:"1px solid #16233D",borderRadius:8,padding:10,marginBottom:8}}>
            <div className="field"><label>Amount (KSh)</label>
              <input type="number" autoFocus value={payAmt} onChange={e=>setPayAmt(e.target.value)} placeholder={`Up to ${fmtK(r.bal)}`}/>
              <button onClick={()=>setPayAmt(String(r.bal))} style={{marginTop:6,background:"none",border:"1px solid #1A2A4A",borderRadius:5,color:"#8899AA",fontSize:13,padding:"5px 10px",cursor:"pointer",fontFamily:"'DM Sans',sans-serif"}}>Clear the balance ({fmtK(r.bal)})</button></div>
            <div className="field"><label>Paid from</label>
              <div className="tog">{[["sacco","Bank"],["cash","Cash"],["petty","Petty"]].map(([v,l])=>(
                <button key={v} className={`tog-btn${payFrom===v?" on":""}`} onClick={()=>setPayFrom(v)}>{l}</button>))}</div></div>
            <div style={{display:"flex",gap:6}}>
              <button className="btn-y" onClick={()=>rowPay(o,si)} disabled={busy} style={{flex:1,fontSize:14}}>{busy?"...":"Confirm payment"}</button>
              <button className="btn-g" onClick={()=>{setPayOn(null);setPayAmt("");}} style={{fontSize:14}}>Cancel</button>
            </div>
          </div>
        ):linkOn===r.key?(
          <div style={{background:"#0B142C",border:"1px solid #16233D",borderRadius:8,padding:10,marginBottom:8}}>
            <div style={{fontSize:13,color:"#8A97A8",marginBottom:8,lineHeight:1.45}}>
              Pick the purchase these goods came in as. Nothing new is created and no money moves.
              The order and the trip you already have are joined up.
            </div>
            {!linkTrips?<div style={{fontSize:13,color:"#8A97A8"}}>Loading...</div>
              :!linkTrips.length?<div style={{fontSize:13,color:"#E8A45B"}}>Every purchase already belongs to an order. If the goods are here but were never recorded, use Receive into stock instead.</div>
              :<div style={{maxHeight:190,overflowY:"auto",marginBottom:8}}>
                {linkTrips.map(t=>(
                  <div key={t.trip_no} onClick={()=>setLinkPick(t.trip_no)}
                       style={{padding:"7px 8px",borderRadius:6,cursor:"pointer",marginBottom:4,
                         border:`1px solid ${linkPick===t.trip_no?"#F5C000":"#16233D"}`,
                         background:linkPick===t.trip_no?"rgba(245,192,0,0.08)":"transparent"}}>
                    <div style={{fontSize:14,fontWeight:600,color:linkPick===t.trip_no?"#F5C000":"#E8E2D4"}}>{t.trip_no}</div>
                    <div style={{fontSize:12,color:"#8A97A8"}}>{String(t.date||"").slice(0,10)} · {fmtK(Number(t.total_cost||0))} · {t.items} item{Number(t.items)===1?"":"s"}{t.notes?" · "+t.notes:""}</div>
                  </div>))}
              </div>}
            {linkTrips&&linkTrips.length>0&&<>
              <div className="field"><label>Why</label>
                <input value={linkWhy} onChange={e=>setLinkWhy(e.target.value)} placeholder="e.g. came in on the Gachie run, order never closed"/></div>
              <div style={{display:"flex",gap:6}}>
                <button className="btn-y" onClick={()=>rowLink(o,si)} disabled={busy} style={{flex:1,fontSize:14}}>{busy?"...":"Join them up"}</button>
                <button className="btn-g" onClick={()=>setLinkOn(null)} style={{fontSize:14}}>Cancel</button>
              </div></>}
            {linkTrips&&!linkTrips.length&&<button className="btn-g" onClick={()=>setLinkOn(null)} style={{fontSize:14,marginTop:8}}>Close</button>}
          </div>
        ):(
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
            {st!=="cancelled"&&r.bal>0&&!r.settled&&
              <button className="btn-g" onClick={()=>{setPayOn(r.key);setPayAmt("");}} style={{fontSize:13,padding:"6px 12px"}}>Add payment</button>}
            {st==="draft"&&<button className="btn-g" onClick={()=>rowMark(o,si,"ordered")} disabled={busy} style={{fontSize:13,padding:"6px 12px"}}>Mark ordered</button>}
            {st!=="received"&&st!=="cancelled"&&<button className="btn-g" onClick={()=>openLink(r.key)} style={{fontSize:13,padding:"6px 12px"}}>Goods already came in</button>}
            {r.linked&&<button className="btn-g" onClick={()=>rowUnlink(o,s.received_trip_no)} disabled={busy} style={{fontSize:13,padding:"6px 12px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Undo the link</button>}
            {st!=="received"&&st!=="cancelled"&&<button className="btn-g" onClick={()=>rowReceive(o,si)} disabled={busy} style={{fontSize:13,padding:"6px 12px",borderColor:"rgba(76,175,80,0.3)",color:"#4CAF50"}}>Receive into stock</button>}
            {["draft","ordered"].includes(st)&&<button className="btn-g" onClick={()=>rowMark(o,si,"cancelled")} disabled={busy} style={{fontSize:13,padding:"6px 12px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Cancel</button>}
            {isDraft(o)&&<button className="btn-g" onClick={()=>deleteDraft(o)} disabled={busy} style={{fontSize:13,padding:"6px 12px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Delete draft</button>}
          </div>
        )}
        {st==="received"&&s.received_trip_no&&<div style={{fontSize:12,color:"#8A97A8",marginTop:8}}>In stock as {s.received_trip_no}. Set selling prices and lock it in Stock.</div>}
        {r.linked
          ?<div style={{fontSize:12,color:"#4CAF50",marginTop:6}}>Joined to {s.received_trip_no}, which already held the goods and the money. Nothing was created here.</div>
          :r.settled&&<div style={{fontSize:12,color:"#4CAF50",marginTop:6}}>Paid in full. The balance went out with {s.settled_by_trip}, before receiving and paying were separated.</div>}
        {r.bal>0&&st==="received"&&<div style={{fontSize:12,color:"#E8A45B",marginTop:6}}>Still owed to {s.supplier}: {fmtK(r.bal)}</div>}
      </div>
    );
  };

  return (
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12,gap:8}}>
        <div className="chips" style={{margin:0}}>
          {[["open","Open"],["unpaid","Unpaid"],["draft","Drafts"],["received","Received"],["all","All"]].map(([id,l])=>(
            <button key={id} className={`chip${filter===id?" on":""}`} onClick={()=>setFilter(id)}>{l}</button>))}
        </div>
        <button className="btn-y" onClick={()=>setWiz({step:1,subs:[blankSub()]})} style={{fontSize:15,padding:"9px 16px",whiteSpace:"nowrap"}}>+ New</button>
      </div>
      {(()=>{
        // Goods in the building that have not been paid for. Receiving moves no money, so this
        // is the only place that debt is visible.
        let owed=0, prepaid=0;
        orders.forEach(o=>(o.suppliers||[]).forEach(s=>{
          if(stOf(s)==="cancelled") return;
          // Settled when it was received, under the rule that applied before v94, or joined to
          // a trip that already carried the money. Either way nothing is owed on it.
          if(s.settled_by_trip) return;
          const bal=subTotal(s)-Number(s.deposit_paid||0);
          if(s.received_trip_no){ if(bal>0) owed+=bal; } else { prepaid+=Number(s.deposit_paid||0); }
        }));
        if(owed<=0&&prepaid<=0) return null;
        return <div className="card" style={{marginBottom:10,display:"flex",gap:16,flexWrap:"wrap"}}>
          {owed>0&&<div><div style={{fontSize:12,color:"#8A97A8"}}>Owed to suppliers</div><div style={{fontSize:17,fontWeight:700,color:"#E8A45B"}}>{fmtK(owed)}</div><div style={{fontSize:11,color:"#8A97A8"}}>goods received, not paid for</div></div>}
          {prepaid>0&&<div><div style={{fontSize:12,color:"#8A97A8"}}>Paid, not yet received</div><div style={{fontSize:17,fontWeight:700,color:"#F5C000"}}>{fmtK(prepaid)}</div><div style={{fontSize:11,color:"#8A97A8"}}>money sitting with suppliers</div></div>}
        </div>;
      })()}
      {loading
        ?<div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>Loading...</div>
        :<div className="card">
          <div style={{color:"#AEB9C7",fontSize:13,textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:12}}>
            {filter==="open"?"Still to come":filter==="unpaid"?"Not fully paid":filter==="draft"?"Drafts":filter==="received"?"Received":"Everything"}
          </div>
          <DataTable cols={cols}
            rows={filter==="received"?groupRows(rollUpReceived(rows,todayStr())):rows.map(r=>({...r,detail:detailFor(r)}))}
            onTap={r=>{setOpenRow(openRow===r.key?null:r.key);setPayOn(null);setLinkOn(null);}} openKey={openRow}
            empty={filter==="draft"?"No drafts.":"Nothing here."}/>
        </div>}
    </div>
  );
}
