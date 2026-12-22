import { useState, useEffect } from "react";
import { CAT_OPTS, STAFF, can, catLabel, defStaff, errMsg, fmtK, logAudit, sb, todayStr, withinWindow } from "../lib";
import { DataTable, GroupTable } from "../screens/Panel";
import { PriceSheet } from "../screens/PriceSheet";
import { rollUpByMonth } from "../analytics";
import { OrdersTab } from "../tabs/OrdersTab";

export function StockTab({user,onMoney,initialSection,initialOrderFilter}){
  const [section,setSection]=useState(initialSection||"orders"); // stock | orders | count
  const [stockView,setStockView]=useState("items"); const [stockQ,setStockQ]=useState(""); const [itemOpen,setItemOpen]=useState({}); const [noPriceOnly,setNoPriceOnly]=useState(false);
  const [purch,setPurch]=useState(null); const [purchErr,setPurchErr]=useState("");
  const [openPurch,setOpenPurch]=useState(null); const [logOpen,setLogOpen]=useState({});
  const [priceOn,setPriceOn]=useState(null); const [priceSaving,setPriceSaving]=useState(false); const [timelines,setTimelines]=useState({});
  const [takeCounts,setTakeCounts]=useState({}); const [takeReasons,setTakeReasons]=useState({}); const [takeNotes,setTakeNotes]=useState(""); const [takeSaving,setTakeSaving]=useState(false); const [takeStaff,setTakeStaff]=useState(defStaff(user));
  const [trips,setTrips]=useState([]); const [stock,setStock]=useState([]);
  const [loading,setLoading]=useState(true); const [editItem,setEditItem]=useState(null);
  const [editVals,setEditVals]=useState({}); const [editReason,setEditReason]=useState("");
  const [editStaff,setEditStaff]=useState(defStaff(user)); const lockStaff=defStaff(user);
  const [saving,setSaving]=useState(false); const [err,setErr]=useState("");
  const [adjItem,setAdjItem]=useState(null); const [adjQty,setAdjQty]=useState(1); const [adjReason,setAdjReason]=useState("Damaged"); const [adjNotes,setAdjNotes]=useState(""); const [adjStaff,setAdjStaff]=useState(defStaff(user));

  useEffect(()=>{loadAll();},[]);
  const loadAll=async()=>{
    setLoading(true);
    try{
      const [t,s]=await Promise.all([
        sb.get("karu_trips","select=*&order=created_at.desc"),
        sb.get("karu_stock","select=*&order=created_at.desc")
      ]);
      setTrips(t); setStock(s);
    }catch(e){console.error(e);}
    setLoading(false);
  };

  const stockForTrip=tripNo=>stock.filter(s=>s.trip_no===tripNo);

  // Send a received purchase back to its order for editing. Receiving moved no money, so
  // nothing financial is undone. Refused the moment any of it has sold.
  const sendBack=async t=>{
    const why=prompt(`Send ${t.trip_no} back to ${t.order_no} for editing?\n\nThe stock rows go away and the supplier goes back to ordered. Say why:`);
    if(why===null) return;
    if(!why.trim()){alert("A reason is needed.");return;}
    setSaving(true);
    try{
      const r=await sb.rpc("karu_unreceive_supplier",{p:{trip_no:t.trip_no,reason:why.trim(),by:lockStaff}});
      await loadAll();
      if(r) alert(`${t.trip_no} is back on ${t.order_no}. ${r.stock_rows_removed} stock row${Number(r.stock_rows_removed)===1?"":"s"} removed.`);
    }catch(e){
      alert(/PGRST202|Could not find the function/.test(e.message)
        ?"Update needed: run KARU_RECEIVE_V1.sql in Supabase."
        :"Could not send it back: "+errMsg(e));
    }
    setSaving(false);
  };
  const lockTrip=async t=>{
    const noPrice=stockForTrip(t.trip_no).filter(x=>!(Number(x.selling_price)>0)).length;
    if(noPrice){ alert(`${noPrice} item${noPrice===1?" has":"s have"} no selling price. Set ${noPrice===1?"it":"them"} under Items first, otherwise locking freezes ${noPrice===1?"it":"them"} at nothing.`); return; }
    if(!confirm(`Lock ${t.trip_no}? No edits after this.`)) return;
    setSaving(true);
    try{
      await sb.patch("karu_trips",t.id,{status:"locked",locked_by:lockStaff,locked_at:new Date().toISOString()});
      await logAudit({trip_no:t.trip_no,record_id:t.id,action:"lock",reason:"Trip confirmed and locked",changed_by:lockStaff});
      await loadAll();
    }catch(e){alert("Lock failed: "+e.message);}
    setSaving(false);
  };

  const startEdit=(item,t)=>{
    if(t.status==="locked"){alert("This trip is locked.");return;}
    setEditItem(item);
    setEditVals({name:item.name,category:item.category,qty_in:item.qty_in,selling_price:item.selling_price});
    setEditReason(""); setErr("");
  };

  const saveEdit=async()=>{
    if(!editReason.trim()){setErr("Reason required.");return;}
    if(!(Number(editVals.selling_price)>0)){setErr("A selling price is required.");return;}
    setSaving(true); setErr("");
    try{
      const changes=Object.keys(editVals).filter(f=>String(editVals[f])!==String(editItem[f]));
      for(const f of changes){
        await logAudit({trip_no:editItem.trip_no,record_id:editItem.id,action:"edit",field_changed:f,old_value:String(editItem[f]),new_value:String(editVals[f]),reason:editReason,changed_by:editStaff});
      }
      await sb.patch("karu_stock",editItem.id,editVals);
      setEditItem(null);
      await loadAll();
    }catch(e){setErr("Save failed: "+e.message);}
    setSaving(false);
  };

  const doAdjust=async()=>{
    const q=Number(adjQty); const avail=adjItem.qty_in-adjItem.qty_sold-(adjItem.qty_adjusted||0);
    if(!q||q<1){alert("Enter quantity.");return;} if(q>avail){alert(`Only ${avail} available.`);return;}
    setSaving(true);
    try{
      await sb.post("karu_adjustments",{stock_id:adjItem.id,item_name:adjItem.name,trip_no:adjItem.trip_no,qty:q,reason:adjReason,notes:adjNotes,recorded_by:adjStaff,date:todayStr()});
      await sb.patch("karu_stock",adjItem.id,{qty_adjusted:(adjItem.qty_adjusted||0)+q});
      const lossKinds={Theft:"theft",Damaged:"damage"};
      if(lossKinds[adjReason]){
        const costVal=q*Number(adjItem.unit_cost||0); const retailVal=q*Number(adjItem.selling_price||0);
        await sb.post("karu_losses",{date:todayStr(),kind:lossKinds[adjReason],item_name:adjItem.name,stock_id:adjItem.id,qty:q,cost_value:costVal,retail_value:retailVal,description:adjNotes,recorded_by:adjStaff});
      }
      await logAudit({trip_no:adjItem.trip_no,record_id:adjItem.id,action:"adjust",field_changed:adjItem.name,old_value:String(avail),new_value:String(avail-q),reason:`${adjReason}${adjNotes?" · "+adjNotes:""}`,changed_by:adjStaff});
      setAdjItem(null); setAdjQty(1); setAdjNotes("");
      await loadAll();
    }catch(e){alert("Failed: "+e.message);}
    setSaving(false);
  };



  // Live stock rows with computed available qty for counting
  const liveStock=stock.filter(s=>(s.qty_in-s.qty_sold-(s.qty_adjusted||0))>0 || Number(s.qty_in)>0).map(s=>({...s,available:s.qty_in-s.qty_sold-(s.qty_adjusted||0)})).filter(s=>s.available>0);
  // Set the selling price on one or more batches (any signed-in owner or manager, even on a locked trip) and log it.
  // Once a price is set on a locked trip it is final. Unpriced batches can still be priced, and open trips stay editable.
  const priceLocked=b=>{ const tr=trips.find(x=>x.trip_no===b.trip_no); const locked=tr?tr.status==="locked":true; return locked&&Number(b.selling_price)>0; };
  const renderItems=()=>{
    if(loading) return <div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>Loading...</div>;
    const groups={};
    liveStock.forEach(s=>{ const key=String(s.name||"").trim().toLowerCase(); (groups[key]=groups[key]||{key,name:s.name,cat:s.category,batches:[]}).batches.push(s); });
    let rows=Object.values(groups).map(g=>{
      const left=g.batches.reduce((n,b)=>n+b.available,0);
      const val=g.batches.reduce((n,b)=>n+b.available*Number(b.unit_cost||0),0);
      const priced=g.batches.filter(b=>Number(b.selling_price)>0).sort((a,b)=>String(b.date_in||"").localeCompare(String(a.date_in||"")));
      return {...g,left,val,cost:left?val/left:0,price:priced.length?Number(priced[0].selling_price):0,noPrice:g.batches.some(b=>!(Number(b.selling_price)>0)),allNoPrice:priced.length===0};
    }).sort((a,b)=>a.name.localeCompare(b.name));
    const nNo=rows.filter(r=>r.noPrice).length;
    const q=stockQ.trim().toLowerCase();
    if(q) rows=rows.filter(r=>r.name.toLowerCase().includes(q)||catLabel(r.cat).toLowerCase().includes(q));
    if(noPriceOnly) rows=rows.filter(r=>r.noPrice);
    const cols="minmax(0,1fr) 42px 66px 78px";
    return (<div>
      <div className="field" style={{marginBottom:10}}><input value={stockQ} onChange={e=>setStockQ(e.target.value)} placeholder="Search items or category"/></div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8,fontSize:14,color:"#8A97A8"}}>
        <span>{rows.length} item{rows.length!==1?"s":""}</span>
        {nNo>0&&<button onClick={()=>setNoPriceOnly(v=>!v)} style={{background:noPriceOnly?"rgba(232,164,91,0.16)":"transparent",border:"1px solid #E8A45B",borderRadius:100,color:"#E8A45B",fontSize:13,padding:"4px 10px",cursor:"pointer",fontFamily:"'DM Sans',sans-serif"}}>{noPriceOnly?"Showing":"Show"} {nNo} without a price</button>}
      </div>
      {rows.length===0?<div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>{liveStock.length===0?"No stock yet. Add a trip to bring items in.":"No items match."}</div>:(
      <div className="tbl">
        <div className="tbl-h" style={{gridTemplateColumns:cols}}><span>Item</span><span className="num">Left</span><span className="num">Cost</span><span className="num">Price</span></div>
        {rows.map(r=>{
          const open=!!itemOpen[r.key];
          return (<div key={r.key} className={`tbl-row${open?" open":""}`}>
            <div className="tbl-r" onClick={()=>setItemOpen(x=>({...x,[r.key]:!x[r.key]}))} style={{gridTemplateColumns:cols}}>
              <div style={{display:"flex",alignItems:"center",gap:10,minWidth:0}}><span className="chev"/><div style={{minWidth:0}}><div style={{fontSize:15,fontWeight:600,lineHeight:1.25,wordBreak:"break-word"}}>{r.name}</div><div className="tbl-sub">{catLabel(r.cat)}{r.batches.length>1?` · ${r.batches.length} batches`:""}</div></div></div>
              <div className="num" style={{fontWeight:600,fontSize:15}}>{r.left}</div>
              <div className="num" style={{fontSize:14,color:"#C2CBD6"}}>{Math.round(r.cost).toLocaleString()}</div>
              <div className="num" style={{fontSize:14,fontWeight:600,color:r.allNoPrice?"#E8A45B":"#FFFFFF"}}>{r.allNoPrice?"No price":Number(r.price).toLocaleString()}{!r.allNoPrice&&r.noPrice&&<span style={{color:"#E8A45B"}}> *</span>}</div>
            </div>
            {open&&<div className="tbl-x">
              <div style={{fontSize:13,color:"#8A97A8",padding:"6px 0"}}>Stock value {fmtK(r.val)}{r.noPrice&&!r.allNoPrice?" · * some batches have no price":""}</div>
              {r.batches.slice().sort((a,b)=>(a.trip_no||"").localeCompare(b.trip_no||"")).map(b=>(
                <div key={b.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,padding:"8px 0",borderTop:"1px solid #101B36"}}>
                  <div style={{minWidth:0}}>
                    <div style={{fontSize:14,color:"#C2CBD6"}}>{b.trip_no}<span style={{color:"#8A97A8"}}> · in {b.date_in?.slice(5)||""}</span></div>
                    <div style={{fontSize:13,color:"#8A97A8",marginTop:2}}>{b.available} left of {b.qty_in} · Cost {Number(b.unit_cost).toLocaleString()} · {Number(b.selling_price)>0?`Sell ${Number(b.selling_price).toLocaleString()}`:<span style={{color:"#E8A45B"}}>No price set</span>}</div>
                  </div>
                  <div style={{display:"flex",gap:6,flexShrink:0}}>
                    {/* Writing stock off is an adjustment and it now lives in Count, where
                        stock is being checked against the shelf. Items only shows what is here. */}
                    {/* Reversing the purchase is the ordinary way to fix a wrong cost, but it
                        refuses once anything has sold. Correct is offered only in that case,
                        which is the one it alone can answer. */}
                    {can(user,"edit")&&!priceLocked(b)&&withinWindow(b.created_at)&&Number(b.qty_sold||0)>0&&
                      <button className="btn-g" onClick={()=>startEdit(b,trips.find(t=>t.trip_no===b.trip_no))}
                        style={{fontSize:13,padding:"5px 11px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Correct</button>}
                  </div>
                </div>))}
              {/* Repricing from here was a back door into stock that is meant only to be read.
                  The one case left is stock that has no price at all, which cannot be sold
                  until it gets one. Changing a price that exists is done at receipt. */}
              {(()=>{ const ok=r.batches.filter(b=>!priceLocked(b)); return ok.length&&can(user,"adjust")&&r.allNoPrice?(
                <button className="btn-g" onClick={()=>setPriceOn({name:r.name,rows:ok})}
                  style={{marginTop:9,fontSize:13,padding:"6px 12px"}}>Set the price</button>
              ):null; })()}
            </div>}
          </div>);
        })}
      </div>)}
    </div>);
  };
  const saveStockTake=async()=>{
    // Build lines; a discrepancy needs a reason
    const lines=[]; let sysVal=0, cntVal=0, varCount=0;
    for(const s of liveStock){
      const sys=s.available; const cntRaw=takeCounts[s.id]; const cnt=cntRaw===undefined||cntRaw===""?sys:Number(cntRaw);
      sysVal+=sys*s.unit_cost; cntVal+=cnt*s.unit_cost;
      if(cnt!==sys){ varCount++; if(!(takeReasons[s.id]||"").trim()){ alert(`Enter a reason for ${s.name} (system ${sys}, counted ${cnt}).`); return; } }
      lines.push({stock_id:s.id,name:s.name,system_qty:sys,counted_qty:cnt,unit_cost:s.unit_cost,reason:cnt!==sys?takeReasons[s.id]:""});
    }
    setTakeSaving(true);
    try{
      // Apply each discrepancy as a qty_adjusted change so available matches the count
      for(const ln of lines){
        if(ln.counted_qty!==ln.system_qty){
          const diff=ln.system_qty-ln.counted_qty; // positive = shrinkage (remove), negative = found more
          const s=stock.find(x=>x.id===ln.stock_id);
          const newAdj=(s.qty_adjusted||0)+diff;
          await sb.patch("karu_stock",ln.stock_id,{qty_adjusted:newAdj});
          await sb.post("karu_adjustments",{stock_id:ln.stock_id,item_name:ln.name,trip_no:s.trip_no,qty:Math.abs(diff),reason:`Stock take: ${ln.reason}`,notes:`Count ${ln.counted_qty} vs system ${ln.system_qty}`,recorded_by:takeStaff,date:todayStr()});
          // If it's a loss reason and shrinkage, record the loss value too
          if(diff>0 && /theft|damage|lost|broke/i.test(ln.reason)){
            await sb.post("karu_losses",{date:todayStr(),kind:"stocktake",item_name:ln.name,stock_id:ln.stock_id,qty:diff,cost_value:diff*ln.unit_cost,retail_value:diff*(s.selling_price||0),description:`Stock take: ${ln.reason}`,recorded_by:takeStaff});
          }
        }
      }
      await sb.post("karu_stocktakes",{date:todayStr(),system_value:Math.round(sysVal),counted_value:Math.round(cntVal),variance:Math.round(cntVal-sysVal),items_counted:lines.length,items_with_variance:varCount,lines,notes:takeNotes,done_by:takeStaff});
      await logAudit({trip_no:null,record_id:null,action:"stock_take",field_changed:"inventory",old_value:`system ${Math.round(sysVal)}`,new_value:`counted ${Math.round(cntVal)}`,reason:`${varCount} discrepancies · ${takeNotes||"routine count"}`,changed_by:takeStaff});
      setTakeCounts({}); setTakeReasons({}); setTakeNotes(""); setSection("stock");
      await loadAll();
      alert(`Stock take saved. ${varCount} discrepanc${varCount===1?"y":"ies"} reconciled. Stock now matches your count.`);
    }catch(e){alert("Failed: "+e.message);}
    setTakeSaving(false);
  };



  const totalSV=stock.reduce((s,i)=>s+((i.qty_in-i.qty_sold-(i.qty_adjusted||0))*i.unit_cost),0);
  const totalU=stock.reduce((s,i)=>s+(i.qty_in-i.qty_sold-(i.qty_adjusted||0)),0);

  // This hook has to run on every render. Below it the component returns early for the
  // adjustment and correction forms, and a hook after those returns means React sees fewer
  // hooks than last time and throws. Pressing Write off used to take the whole tab down.
  useEffect(()=>{ if(stockView==="purchases") loadPurchases(); },[stockView]);

  if(adjItem) return (
    <div>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
        <button className="btn-g" onClick={()=>{setAdjItem(null);setAdjNotes("");}}>Cancel</button>
        <div style={{fontSize:17,fontWeight:600}}>Stock Adjustment</div>
      </div>
      <div style={{background:"#0A1128",border:"1px solid rgba(232,164,91,0.3)",borderRadius:8,padding:12,marginBottom:14,fontSize:14,color:"#8899AA"}}>
        <strong style={{color:"#E8E2D4"}}>{adjItem.name}</strong> · {adjItem.trip_no} · {adjItem.qty_in-adjItem.qty_sold-(adjItem.qty_adjusted||0)} available
      </div>
      <div className="field"><label>Reason</label><div className="tog">{["Damaged","Display","Personal use","Theft","Other"].map(r=><button key={r} className={`tog-btn${adjReason===r?" on":""}`} onClick={()=>setAdjReason(r)} style={{fontSize:14}}>{r}</button>)}</div></div>
      <div className="field"><label>Quantity</label><input type="number" value={adjQty} min={1} onChange={e=>setAdjQty(e.target.value)}/></div>
      {["Theft","Damaged"].includes(adjReason)&&<div style={{background:"rgba(232,91,91,0.08)",border:"1px solid rgba(232,91,91,0.3)",borderRadius:8,padding:10,marginBottom:12,fontSize:14,color:"#E85B5B"}}>Recorded as a loss · Cost: {fmtK(Number(adjQty||1)*Number(adjItem.unit_cost||0))} · Retail: {fmtK(Number(adjQty||1)*Number(adjItem.selling_price||0))}</div>}
      <div className="field"><label>Notes (optional)</label><input value={adjNotes} onChange={e=>setAdjNotes(e.target.value)} placeholder="e.g. Customer walked out, CCTV checked"/></div>
      <div className="field"><label>Recorded by</label><div className="tog">{STAFF.map(s=><button key={s} className={`tog-btn${adjStaff===s?" on":""}`} onClick={()=>setAdjStaff(s)}>{s.split(" ")[0]}</button>)}</div></div>
      <button className="btn-y" onClick={doAdjust} disabled={saving} style={{width:"100%",padding:14}}>{saving?"Saving...":["Theft","Damaged"].includes(adjReason)?"Record Loss":"Remove from Stock"}</button>
    </div>
  );

  if(editItem) return (
    <div>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
        <button className="btn-g" onClick={()=>{setEditItem(null);setErr("");}}>Cancel</button>
        <div style={{fontSize:17,fontWeight:600}}>Edit Item</div>
      </div>
      <div className="field"><label>Name</label><input value={editVals.name} onChange={e=>setEditVals(x=>({...x,name:e.target.value}))}/></div>
      <div className="field"><label>Category</label><select value={editVals.category} onChange={e=>setEditVals(x=>({...x,category:e.target.value}))}>{CAT_OPTS.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
        <div className="field"><label>Qty in</label><input type="number" value={editVals.qty_in} onChange={e=>setEditVals(x=>({...x,qty_in:Number(e.target.value)}))}/></div>
        <div className="field"><label>Sell at (KSh)</label><input type="number" value={editVals.selling_price} onChange={e=>setEditVals(x=>({...x,selling_price:Number(e.target.value)}))}/></div>
      </div>
      <div className="field"><label>Who is editing</label><div className="tog">{STAFF.map(s=><button key={s} className={`tog-btn${editStaff===s?" on":""}`} onClick={()=>setEditStaff(s)}>{s.split(" ")[0]}</button>)}</div></div>
      <div className="field"><label>Reason for edit (required)</label><textarea value={editReason} onChange={e=>setEditReason(e.target.value)} placeholder="Reason"/></div>
      {err&&<div style={{color:"#E85B5B",fontSize:15,marginBottom:12}}>{err}</div>}
      <button className="btn-y" onClick={saveEdit} disabled={saving} style={{width:"100%",padding:14}}>{saving?"Saving...":"Save Changes"}</button>
    </div>
  );

  // ── Purchases: one list whichever door the stock came through ──
  const EVENT_LABEL={order_started:"Order started",supplier_ordered:"Ordered",supplier_received:"Received",
    supplier_cancelled:"Cancelled",supplier_pending:"Back to pending",deposit_paid:"Deposit paid",
    deposit_refunded:"Deposit refunded",trip_created:"Trip recorded",order_imported_as_trip:"Received as a trip",
    items_added:"Items added"};
  const STAGE_COLOR={planned:"#8899AA",ordered:"#E8A45B","part received":"#E8A45B",
    "received, not imported":"#F5C000",received:"#4CAF50",cancelled:"#8899AA"};
  const loadPurchases=async()=>{
    try{ setPurch(await sb.get("karu_v_purchases","select=*&order=started.desc")); setPurchErr(""); }
    catch(e){ setPurch([]); setPurchErr(/does not exist|42P01|PGRST/.test(e.message)?"Run KARU_INTAKE_V1.sql in Supabase, then refresh.":errMsg(e)); }
  };
  // Fetches the log and nothing else. It used to toggle the row open as well, which meant
  // pressing the i on an already open purchase shut it instead of showing anything.
  const openTimeline=async(no)=>{
    if(!timelines[no]){
      try{ const t=await sb.rpc("karu_purchase_timeline",{p_no:no}); setTimelines(m=>({...m,[no]:t||[]})); }
      catch(e){ setTimelines(m=>({...m,[no]:[]})); console.error(e); }
    }
  };

  // One trip, with everything you can do to it: price the items, adjust, edit, add forgotten
  // items, lock. It used to be a view of its own. It now sits inside the purchase it belongs to.

  // ── Purchases ───────────────────────────────────────────────────────────────────────────
  // The one list of how stock got here: the order, what was paid, the trip it arrived as, and
  // everything you can still do to that trip. Rolled up the same way as Orders.
  // A name beats a count of one, and what is still owed cannot be read off the rest of the
  // row, which is the test a column has to pass.
  const purchCols=[
    {key:"purchase_no",label:"Purchase",align:"left",color:r=>r.group?"#F5C000":"#E8E2D4",bold:true},
    {key:"supplier_names",label:"Supplier",align:"left",color:"#8A97A8",
     fmt:r=>r.group?`${r.suppliers_live||0} supplier${(r.suppliers_live||0)===1?"":"s"}`
                   :(Number(r.suppliers_live)>1?`${r.suppliers_live} suppliers`:(r.supplier_names||"-"))},
    {key:"cost",label:"Cost",fmt:r=>fmtK(r.cost),color:"#E8A45B",bold:true},
    {key:"owing",label:"Owing",color:r=>Number(r.owing)>0.5?"#E85B5B":"#4A5568",bold:true,
     fmt:r=>Number(r.owing)>0.5?fmtK(Number(r.owing)):(r.group?"":"-")},
  ];
  const tripsForPurchase=p=>trips.filter(t=>(p.order_no&&t.order_no===p.order_no)||(!p.order_no&&t.trip_no===p.purchase_no));
  // What a purchase is made of. The trip number is already on the row above, so it is only
  // repeated here when a purchase arrived as more than one trip and they need telling apart.
  const itemStatus=s=>{
    const sold=Number(s.qty_sold||0), adj=Number(s.qty_adjusted||0), inn=Number(s.qty_in||0);
    if(!(Number(s.selling_price)>0)) return {t:"No price",c:"#E8A45B"};
    if(sold>=inn-adj&&inn>0)        return {t:"Sold",c:"#8A97A8"};
    if(sold>0)                      return {t:`${inn-adj-sold} left`,c:"#4CAF50"};
    if(adj>0)                       return {t:`${adj} written off`,c:"#E85B5B"};
    return {t:"In stock",c:"#4CAF50"};
  };
  const itemTable=rows=>(
    <table style={{width:"100%",borderCollapse:"collapse",fontSize:13.5,marginBottom:4}}>
      <thead><tr>{["Item","Qty","@","Total","Status"].map((h,i)=>(
        <th key={h} style={{textAlign:i?"right":"left",padding:"3px 4px 6px",color:"#AEB9C7",
          fontWeight:600,borderBottom:"1px solid #1A2A4A",whiteSpace:"nowrap"}}>{h}</th>))}</tr></thead>
      <tbody>{rows.map(s=>{ const st=itemStatus(s); return (
        <tr key={s.id} style={{borderBottom:"1px solid #0F1A3A"}}>
          <td style={{padding:"6px 4px",color:"#E8E2D4",minWidth:0}}>{s.name}</td>
          <td style={{padding:"6px 4px",textAlign:"right",color:"#C2CBD6",whiteSpace:"nowrap"}}>{Number(s.qty_in)}</td>
          <td style={{padding:"6px 4px",textAlign:"right",color:"#8A97A8",whiteSpace:"nowrap"}}>{Number(s.unit_cost).toLocaleString()}</td>
          <td style={{padding:"6px 4px",textAlign:"right",color:"#E8A45B",fontWeight:600,whiteSpace:"nowrap"}}>{(Number(s.qty_in)*Number(s.unit_cost)).toLocaleString()}</td>
          <td style={{padding:"6px 4px",textAlign:"right",color:st.c,whiteSpace:"nowrap"}}>{st.t}</td>
        </tr>); })}
      </tbody>
    </table>);

  const purchDetail=p=>{
    const ev=timelines[p.purchase_no], vr=p.cost_variance==null?null:Number(p.cost_variance);
    const mine=tripsForPurchase(p), many=mine.length>1, showLog=!!logOpen[p.purchase_no];
    return (
      <div style={{padding:"4px 0 6px"}}>
        {vr!=null&&vr!==0&&<div style={{fontSize:13,color:vr>0?"#E85B5B":"#4CAF50",marginBottom:8}}>
          Cost {vr>0?"over":"under"} the order by {fmtK(Math.abs(vr))} (ordered {fmtK(Number(p.ordered_cost))}, paid {fmtK(Number(p.actual_cost))})
        </div>}
        {Number(p.owing)>0.5
          ? <div style={{fontSize:13,color:"#E85B5B",marginBottom:8}}>
              Still owed: {fmtK(Number(p.owing))} of {fmtK(Number(p.ordered_cost))}, {fmtK(Number(p.deposits_paid))} paid so far
            </div>
          : Number(p.deposits_paid)>0&&Math.abs(Number(p.deposits_paid)-Number(p.cost))>0.5&&
            <div style={{fontSize:13,color:"#8899AA",marginBottom:8}}>Paid so far: {fmtK(Number(p.deposits_paid))}</div>}

        {mine.map(t=>{
          const rows=stockForTrip(t.trip_no), locked=t.status==="locked";
          const unpriced=rows.filter(x=>!(Number(x.selling_price)>0)).length;
          return (
            <div key={t.id} style={{marginBottom:10}}>
              {many&&<div style={{fontSize:13,fontWeight:600,color:"#F5C000",marginBottom:4}}>{t.trip_no} · {t.date}</div>}
              {rows.length?itemTable(rows):<div style={{fontSize:13,color:"#8899AA",padding:"4px 0"}}>Nothing in stock against this one.</div>}
              <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:7}}>
                {locked
                  ?<span style={{fontSize:12.5,color:"#4CAF50"}}>Locked by {(t.locked_by||"").split(" ")[0]}</span>
                  :<>
                    {can(user,"stock")&&<button className="btn-g" onClick={()=>lockTrip(t)} disabled={saving}
                      style={{fontSize:13,padding:"6px 12px"}}>{saving?"...":"Lock the purchase"}</button>}
                    {t.order_no&&can(user,"stock")&&<button className="btn-g" onClick={()=>sendBack(t)} disabled={saving}
                      style={{fontSize:13,padding:"6px 12px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Reverse the purchase</button>}
                    {unpriced>0&&<span style={{fontSize:12.5,color:"#E8A45B"}}>{unpriced} without a price</span>}
                  </>}
                <button onClick={()=>{setLogOpen(x=>({...x,[p.purchase_no]:!x[p.purchase_no]}));openTimeline(p.purchase_no);}}
                  title="What happened" aria-label="What happened"
                  style={{marginLeft:"auto",width:28,height:28,flexShrink:0,borderRadius:"50%",cursor:"pointer",
                    border:`1px solid ${showLog?"#F5C000":"#1A2A4A"}`,background:showLog?"rgba(245,192,0,0.12)":"transparent",
                    color:showLog?"#F5C000":"#8899AA",fontSize:14,fontStyle:"italic",fontWeight:700,
                    lineHeight:1,fontFamily:"Georgia,serif"}}>i</button>
              </div>
            </div>);
        })}
        {!mine.length&&<div style={{fontSize:13,color:"#8899AA",marginBottom:8}}>
          Not received yet, so there is nothing in stock against it.
          <button onClick={()=>{setLogOpen(x=>({...x,[p.purchase_no]:!x[p.purchase_no]}));openTimeline(p.purchase_no);}}
            style={{marginLeft:8,width:28,height:28,borderRadius:"50%",cursor:"pointer",verticalAlign:"middle",
              border:`1px solid ${showLog?"#F5C000":"#1A2A4A"}`,background:showLog?"rgba(245,192,0,0.12)":"transparent",
              color:showLog?"#F5C000":"#8899AA",fontSize:14,fontStyle:"italic",fontWeight:700,lineHeight:1,
              fontFamily:"Georgia,serif"}} title="What happened" aria-label="What happened">i</button>
        </div>}

        {showLog&&<div style={{borderTop:"1px solid #16233D",marginTop:4,paddingTop:8}}>
          <div style={{fontSize:12,color:"#8A97A8",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:4}}>What happened</div>
          {!ev?<div style={{fontSize:13,color:"#8899AA"}}>Loading...</div>
            :!ev.length?<div style={{fontSize:13,color:"#8899AA"}}>Nothing recorded for this one.</div>
            :<div>{ev.map((e,i)=>(
              <div key={i} style={{display:"flex",gap:10,padding:"6px 0",borderBottom:i<ev.length-1?"1px solid #16233D":"none"}}>
                <div style={{fontSize:12,color:"#8899AA",width:74,flexShrink:0}}>{String(e.at||"").slice(0,10)}</div>
                <div style={{minWidth:0,flex:1}}>
                  <div style={{fontSize:13.5,color:"#C2CBD6"}}>
                    {EVENT_LABEL[e.event]||e.event}
                    {e.supplier?` · ${e.supplier}`:""}
                    {e.amount!=null?` · ${fmtK(Number(e.amount))}`:""}
                    {e.account?` (${e.account})`:""}
                  </div>
                  {e.note&&<div style={{fontSize:12,color:"#8899AA",marginTop:1}}>{e.note}</div>}
                  <div style={{fontSize:11,color:"#6B7A8D",marginTop:1}}>
                    {e.by||"unknown"}{e.reconstructed?" · date worked out afterwards, not recorded at the time":""}
                  </div>
                </div>
              </div>))}
            </div>}
        </div>}
      </div>
    );
  };
  const purchGroupRows=gs=>gs.map(g=>g.kind==="row"
    ? {...g.row,key:g.row.purchase_no,
       sub:<span>{String(g.row.started||"").slice(0,10)}
             {g.row.trip_no?" · "+g.row.trip_no:""}
             {" · "}<span style={{color:STAGE_COLOR[g.row.stage]||"#8899AA"}}>{g.row.stage}</span></span>,
       detail:purchDetail(g.row)}
    : {key:g.key,purchase_no:g.label,sub:g.sub,group:true,suppliers_live:g.totals.suppliers_live,
       cost:g.totals.cost,owing:g.totals.owing,
       detail:<GroupTable cols={purchCols} minWidth={320} rows={purchGroupRows(g.children)}/>});
  const renderPurchases=()=>{
    if(purchErr) return <div style={{fontSize:14,color:"#E85B5B",padding:"14px 0",lineHeight:1.5}}>{purchErr}</div>;
    if(!purch) return <div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>Loading...</div>;
    const rows=purch.map(p=>({...p,cost:p.actual_cost!=null?Number(p.actual_cost):Number(p.ordered_cost||0)}))
      .sort((a,b)=>String(b.started||"").localeCompare(String(a.started||"")));
    return <DataTable cols={purchCols}
      rows={purchGroupRows(rollUpByMonth(rows,todayStr(),{dateOf:r=>r.started,sumKeys:["suppliers_live","cost","owing"],noun:"purchase"}))}
      onTap={r=>setOpenPurch(openPurch===r.key?null:r.key)}
      openKey={openPurch} empty="No purchases yet."/>;
  };


  return (
    <div>
        {priceOn&&<PriceSheet
      title={`What is ${priceOn.name} selling for?`}
      note="Locked purchases are left out. Their prices are frozen."
      rows={priceOn.rows} busy={priceSaving} onClose={()=>setPriceOn(null)}
      onSave={async ch=>{
          setPriceSaving(true);
          try{
            for(const c of ch) await sb.patch("karu_stock",c.id,{selling_price:c.selling_price});
            await logAudit({action:"price",field_changed:priceOn.name,
              new_value:ch.map(c=>c.selling_price).join(", "),reason:"Price set from Items",changed_by:user.full_name});
            setPriceOn(null); await loadAll();
          }catch(e){ alert("Could not save the prices: "+errMsg(e)); }
          setPriceSaving(false);
      }}/>}
      {can(user,"orders")&&(
      <div className="tabs">
          <button className={section==="orders"?"on":""} onClick={()=>setSection("orders")}>Orders</button>
          <button className={section==="stock"?"on":""} onClick={()=>setSection("stock")}>Stock</button>
          {can(user,"users")&&<button className={section==="count"?"on":""} onClick={()=>setSection("count")}>Count</button>}
        </div>
      )}
      {section==="count"?(()=>{
        let sysVal=0,cntVal=0,varCount=0;
        liveStock.forEach(s=>{ const c=takeCounts[s.id]===undefined||takeCounts[s.id]===""?s.available:Number(takeCounts[s.id]); sysVal+=s.available*s.unit_cost; cntVal+=c*s.unit_cost; if(c!==s.available)varCount++; });
        return (
        <div className="subscreen">
          <div className="subscreen-hd"><div className="title">Stock Take</div></div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginBottom:14}}>
            <div className="stat"><div className="stat-n" style={{fontSize:18,color:"#8899AA"}}>{fmtK(sysVal)}</div><div className="stat-l">System</div></div>
            <div className="stat"><div className="stat-n" style={{fontSize:18,color:"#F5C000"}}>{fmtK(cntVal)}</div><div className="stat-l">Counted</div></div>
            <div className="stat" style={cntVal!==sysVal?{border:"1px solid rgba(232,91,91,0.4)"}:{}}><div className="stat-n" style={{fontSize:18,color:cntVal===sysVal?"#4CAF50":"#E85B5B"}}>{cntVal-sysVal<0?"-":""}{fmtK(Math.abs(cntVal-sysVal))}</div><div className="stat-l">Variance</div></div>
          </div>
          {liveStock.length===0?<div style={{textAlign:"center",color:"#8899AA",padding:"20px 0"}}>No stock to count.</div>:(()=>{
            // Group batches by item name, sort names alphabetically
            const groups={};
            liveStock.forEach(s=>{ const k=s.name.toLowerCase(); if(!groups[k])groups[k]={name:s.name,batches:[]}; groups[k].batches.push(s); });
            const names=Object.values(groups).sort((a,b)=>a.name.localeCompare(b.name));
            const cols="minmax(0,1fr) 50px 70px 44px";
            return (<div className="tbl">
              <div className="tbl-h" style={{gridTemplateColumns:cols}}><span>Item</span><span className="num">System</span><span className="num">Counted</span><span className="num">Diff</span></div>
              {names.flatMap(g=>g.batches.slice().sort((a,b)=>(a.trip_no||"").localeCompare(b.trip_no||"")).map(s=>{
                const c=takeCounts[s.id]===undefined||takeCounts[s.id]===""?s.available:Number(takeCounts[s.id]);
                const diff=c-s.available;
                return (<div key={s.id} className="tbl-row" style={diff!==0?{boxShadow:`inset 3px 0 0 ${diff<0?"#E85B5B":"#4CAF50"}`}:{}}>
                  <div className="tbl-r tbl-static" style={{gridTemplateColumns:cols}}>
                    <div style={{minWidth:0}}><div style={{fontSize:15,fontWeight:600,lineHeight:1.25,wordBreak:"break-word"}}>{g.name}</div><div className="tbl-sub">{s.trip_no} · KSh {Number(s.unit_cost).toLocaleString()}</div></div>
                    <div className="num" style={{fontSize:16,fontWeight:600}}>{s.available}</div>
                    <div><input className="plain" type="number" value={takeCounts[s.id]===undefined?"":takeCounts[s.id]} onChange={e=>setTakeCounts(x=>({...x,[s.id]:e.target.value}))} placeholder={String(s.available)} style={{width:"100%",background:"transparent",border:"none",borderBottom:`2px solid ${diff!==0?(diff<0?"#E85B5B":"#4CAF50"):"#5B73A3"}`,borderRadius:0,padding:"6px 2px",fontSize:16,textAlign:"center"}}/></div>
                    <div className="num" style={{fontSize:15,fontWeight:600,color:diff===0?"#5B6B85":diff<0?"#E85B5B":"#4CAF50"}}>{diff===0?"·":(diff>0?"+":"")+diff}</div>
                  </div>
                  {/* A count short of the shelf is reconciled by the stock take. A write off is
                      the other case: goods you still have but can no longer sell. Damage and
                      theft reach karu_losses from here, which a stock take does not do.
                      It is gated on the adjust right alone. It used to sit behind priceLocked,
                      which meant priced stock on a locked trip could never be written off. */}
                  {(diff!==0||can(user,"adjust"))&&<div className="tbl-x">
                    {diff!==0&&<><div style={{fontSize:13,color:diff<0?"#E85B5B":"#4CAF50",marginBottom:4}}>{diff<0?`Short by ${Math.abs(diff)} · loss ${fmtK(Math.abs(diff)*s.unit_cost)}`:`Found ${diff} more`}</div><input value={takeReasons[s.id]||""} onChange={e=>setTakeReasons(x=>({...x,[s.id]:e.target.value}))} placeholder="Reason (damaged, miscount, theft, unrecorded sale...)" style={{width:"100%",background:"transparent",border:"none",borderBottom:"1px solid #5B73A3",borderRadius:0,padding:"8px 2px",fontSize:14,color:"#FFFFFF"}}/></>}
                    {can(user,"adjust")&&<button className="btn-g" onClick={()=>{setAdjItem(s);setAdjQty(1);}}
                      style={{marginTop:diff!==0?9:0,fontSize:13,padding:"5px 11px"}}>Write off</button>}
                  </div>}
                </div>);
              }))}
            </div>);
          })()}
          <div className="field" style={{marginTop:12}}><label>Notes (optional)</label><input value={takeNotes} onChange={e=>setTakeNotes(e.target.value)} placeholder="e.g. Month-end count"/></div>
          {can(user,"users")&&<div className="field"><label>Counted by</label><div className="tog">{STAFF.map(st=><button key={st} className={`tog-btn${takeStaff===st?" on":""}`} onClick={()=>setTakeStaff(st)}>{st.split(" ")[0]}</button>)}</div></div>}
          <button className="btn-y" onClick={saveStockTake} disabled={takeSaving} style={{width:"100%",padding:14,marginTop:8}}>{takeSaving?"Saving...":varCount>0?`Reconcile ${varCount} difference${varCount!==1?"s":""} & Save`:"Confirm Count (all match)"}</button>
        </div>
        );
      })():section==="orders"?<OrdersTab user={user} onMoney={onMoney} initialFilter={initialOrderFilter}/>:(<>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14}}>
        <div className="stat"><div className="stat-n" style={{color:"#F5C000"}}>KSh {totalSV.toLocaleString()}</div><div className="stat-l">Stock value</div></div>
        <div className="stat"><div className="stat-n" style={{color:"#4CAF50"}}>{totalU}</div><div className="stat-l">Units available</div></div>
      </div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,marginBottom:14}}>
        <div className="seg"><button className={stockView==="items"?"on":""} onClick={()=>setStockView("items")}>Items</button><button className={stockView==="purchases"?"on":""} onClick={()=>setStockView("purchases")}>Purchases</button></div>
      </div>
      {stockView==="purchases"?renderPurchases():renderItems()}
      </>)}
    </div>
  );
}

