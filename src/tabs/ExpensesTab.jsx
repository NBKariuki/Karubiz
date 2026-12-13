import { useState, useEffect } from "react";
import { ACCT_LABEL, STAFF, can, catColor, defStaff, fmtK, logAudit, recordMoney, sb, todayStr, withinWindow } from "../lib";
import { CategoryPicker } from "../screens/CategoryPicker";

export function ExpensesTab({user,onMoney}){
  const [exp,setExp]=useState([]);
  const [loading,setLoading]=useState(true);
  const [form,setForm]=useState({date:new Date().toISOString().split("T")[0],category:"",description:"",amount:"",recorded_by:defStaff(user),paid_from:"sacco"});
  const [saving,setSaving]=useState(false);
  const [err,setErr]=useState("");
  const [showForm,setShowForm]=useState(false);
  const [showPetty,setShowPetty]=useState(false); const [pcCat,setPcCat]=useState(""); const [pcNote,setPcNote]=useState(""); const [pcAmt,setPcAmt]=useState(""); const [pcSaving,setPcSaving]=useState(false);
  // If the money entry fails, take the expense back out so nothing is half saved.
  const saveMoney=async(rowId,fn)=>{ try{ await fn(); }catch(e){ try{ await sb.del("karu_expenses",rowId); }catch{ throw new Error("The expense was saved but the money was not recorded. Delete the expense and enter it again."); } throw e; } };
  const doPettySpend=async()=>{
    if(!pcCat){alert("Pick a category.");return;}
    const a=Number(pcAmt); if(!a||a<=0){alert("Enter an amount.");return;} if(!pcNote.trim()){alert("Add a note.");return;}
    setPcSaving(true);
    try{
      const [row]=await sb.post("karu_expenses",{date:todayStr(),category:pcCat,description:pcNote,amount:a,recorded_by:user.full_name,paid_from:"petty"});
      await saveMoney(row.id,async()=>{ await recordMoney({account:"petty",amount:-a,type:"petty_spend",ref:String(row.id),description:`${pcCat}: ${pcNote}`,date:todayStr(),recorded_by:user.full_name}); });
      if(onMoney) onMoney();
      setShowPetty(false); setPcAmt(""); setPcCat(""); setPcNote("");
      await loadExp();
    }catch(e){alert("Failed: "+e.message);}
    setPcSaving(false);
  };
  const monthStart=new Date().toISOString().slice(0,7)+"-01";
  const [from,setFrom]=useState(monthStart); const [to,setTo]=useState(todayStr());
  const [showRange,setShowRange]=useState(false);
  const [editing,setEditing]=useState(null); const [editReason,setEditReason]=useState("");
  const [expOpen,setExpOpen]=useState({});

  const loadExp=async()=>{
    setLoading(true);
    try{ setExp(await sb.get("karu_expenses",`select=*&date=gte.${from}&date=lte.${to}&order=date.desc,created_at.desc`)); }
    catch(e){console.error(e);}
    setLoading(false);
  };
  useEffect(()=>{loadExp();},[from,to]);

  const save=async()=>{
    if(!form.category){setErr("Pick a category.");return;}
    if(!form.amount||Number(form.amount)<=0){setErr("Enter a valid amount.");return;}
    setSaving(true); setErr("");
    try{
      const [row]=await sb.post("karu_expenses",{...form,amount:Number(form.amount)});
      const a=Number(form.amount); const short=form.recorded_by.split(" ")[0]; const lbl=`${form.category}${form.description?" · "+form.description:""}`;
      await saveMoney(row.id,async()=>{
      if(form.paid_from==="personal") await recordMoney({account:"owed_"+short.toLowerCase(),amount:a,type:"expense_personal",partner:form.recorded_by,ref:String(row.id),description:`${lbl} (paid by ${short})`,date:form.date,recorded_by:form.recorded_by});
      else await recordMoney({account:form.paid_from,amount:-a,type:"expense",ref:String(row.id),description:lbl,date:form.date,recorded_by:form.recorded_by});
      });
      if(onMoney) onMoney();
      setShowForm(false);
      setForm({date:new Date().toISOString().split("T")[0],category:"",description:"",amount:"",recorded_by:defStaff(user),paid_from:"sacco"});
      await loadExp();
    }catch(e){setErr("Save failed: "+e.message);}
    setSaving(false);
  };

  const startEdit=(e)=>{ setEditing({...e}); setEditReason(""); setErr(""); setShowForm(false); };
  const saveEdit=async()=>{
    if(!editing.amount||Number(editing.amount)<=0){setErr("Enter a valid amount.");return;}
    if(!editReason.trim()){setErr("Reason for the change is required.");return;}
    setSaving(true); setErr("");
    try{
      const orig=exp.find(x=>x.id===editing.id);
      const oldAmt=Number(orig.amount); const newAmt=Number(editing.amount);
      const oShort=orig.recorded_by.split(" ")[0].toLowerCase(); const nShort=editing.recorded_by.split(" ")[0].toLowerCase();
      const lbl=`${editing.category}${editing.description?" · "+editing.description:""}`;
      const eref=String(editing.id);
      const revRow=orig.paid_from==="personal"?{account:"owed_"+oShort,amount:-oldAmt,type:"expense_edit_reverse",ref:eref,description:`Reverse (edit) ${orig.category}`,date:orig.date,recorded_by:user.full_name}:{account:orig.paid_from||"sacco",amount:oldAmt,type:"expense_edit_reverse",ref:eref,description:`Reverse (edit) ${orig.category}`,date:orig.date,recorded_by:user.full_name};
      const newRow=editing.paid_from==="personal"?{account:"owed_"+nShort,amount:newAmt,type:"expense_personal",partner:editing.recorded_by,ref:eref,description:`${lbl} (edited)`,date:editing.date,recorded_by:user.full_name}:{account:editing.paid_from||"sacco",amount:-newAmt,type:"expense",ref:eref,description:`${lbl} (edited)`,date:editing.date,recorded_by:user.full_name};
      await recordMoney([revRow,newRow]);
      try{ await sb.patch("karu_expenses",editing.id,{date:editing.date,category:editing.category,description:editing.description,amount:newAmt,recorded_by:editing.recorded_by,paid_from:editing.paid_from}); }
      catch(e2){ try{ await recordMoney([{...revRow,amount:-revRow.amount,description:"Undo failed edit"},{...newRow,amount:-newRow.amount,description:"Undo failed edit"}]); }catch{} throw e2; }
      await logAudit({trip_no:null,record_id:editing.id,action:"edit_expense",field_changed:editing.category,old_value:`${oldAmt} ${orig.paid_from}`,new_value:`${newAmt} ${editing.paid_from}`,reason:editReason,changed_by:user.full_name});
      if(onMoney) onMoney();
      setEditing(null); await loadExp();
    }catch(e){setErr("Save failed: "+e.message);}
    setSaving(false);
  };
  const delExpense=async(e)=>{
    if(!confirm(`Delete this expense of ${fmtK(Number(e.amount))}? This reverses its money effect.`))return;
    try{
      const short=e.recorded_by.split(" ")[0].toLowerCase(); const amt=Number(e.amount);
      const back=e.paid_from==="personal"?{account:"owed_"+short,amount:-amt,type:"expense_delete",ref:String(e.id),description:`Deleted ${e.category}`,date:e.date,recorded_by:user.full_name}:{account:e.paid_from||"sacco",amount:amt,type:"expense_delete",ref:String(e.id),description:`Deleted ${e.category}`,date:e.date,recorded_by:user.full_name};
      await recordMoney(back);
      try{ await sb.del("karu_expenses",e.id); }catch(e2){ try{ await recordMoney({...back,amount:-back.amount,description:`Restore ${e.category}`}); }catch{} throw e2; }
      await logAudit({trip_no:null,record_id:e.id,action:"delete_expense",field_changed:e.category,old_value:String(amt),new_value:"0",reason:"Expense deleted",changed_by:user.full_name});
      if(onMoney) onMoney();
      await loadExp();
    }catch(err){alert("Delete failed: "+err.message);}
  };

  const total=exp.reduce((s,e)=>s+Number(e.amount),0);
  const isThisMonth = from===monthStart && to===todayStr();
  const rangeLabel = isThisMonth ? "This month" : `${from.slice(5)} to ${to.slice(5)}`;

  return (
    <div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:12}}>
        <div className="stat"><div className="stat-n" style={{color:"#E85B5B"}}>{fmtK(total)}</div><div className="stat-l">{rangeLabel}</div></div>
        <div className="stat"><div className="stat-n" style={{color:"#8899AA"}}>{exp.length}</div><div className="stat-l">Entries</div></div>
      </div>

      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <button className="btn-g" onClick={()=>{setFrom(monthStart);setTo(todayStr());setShowRange(false);}} style={{flex:1,fontSize:14,...(isThisMonth?{borderColor:"#F5C000",color:"#F5C000"}:{})}}>This month</button>
        <button className="btn-g" onClick={()=>setShowRange(x=>!x)} style={{flex:1,fontSize:14,...(!isThisMonth?{borderColor:"#F5C000",color:"#F5C000"}:{})}}>Date range</button>
      </div>
      {showRange&&(
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}>
          <div><div style={{fontSize:13,color:"#8899AA",marginBottom:3}}>FROM</div><input type="date" value={from} onChange={e=>setFrom(e.target.value)} style={{width:"100%",background:"transparent",border:"none",borderBottom:"1px solid #5B73A3",borderRadius:0,padding:"9px 2px",color:"#FFFFFF",fontSize:15}}/></div>
          <div><div style={{fontSize:13,color:"#8899AA",marginBottom:3}}>TO</div><input type="date" value={to} onChange={e=>setTo(e.target.value)} style={{width:"100%",background:"transparent",border:"none",borderBottom:"1px solid #5B73A3",borderRadius:0,padding:"9px 2px",color:"#FFFFFF",fontSize:15}}/></div>
        </div>
      )}

      {!showForm&&!showPetty&&<div style={{display:"flex",gap:8,marginBottom:14}}>
        <button className="btn-y" onClick={()=>setShowForm(true)} style={{flex:1}}>+ Log Expense</button>
        {can(user,"users")&&<button className="btn-g" onClick={()=>setShowPetty(true)} style={{flex:1}}>+ Petty spend</button>}
      </div>}
      {showPetty&&(
        <div className="card" style={{marginBottom:14,border:"1px solid rgba(245,192,0,0.25)"}}>
          <div style={{fontSize:14,fontWeight:600,marginBottom:4}}>Record Petty Cash Spend</div>
          <div className="field"><label>Category</label><CategoryPicker value={pcCat} onChange={setPcCat}/></div>
          <div className="field"><label>Note (what for)</label><input required value={pcNote} onChange={e=>setPcNote(e.target.value)} placeholder="e.g. Tea for the shop"/></div>
          <div className="field"><label>Amount (KSh)</label><input required type="number" value={pcAmt} onChange={e=>setPcAmt(e.target.value)} placeholder="0"/></div>
          <div style={{display:"flex",gap:8}}><button className="btn-y" onClick={doPettySpend} disabled={pcSaving} style={{flex:1}}>{pcSaving?"Saving...":"Record Spend"}</button><button className="btn-g" onClick={()=>{setShowPetty(false);setPcAmt("");setPcNote("");}}>Cancel</button></div>
        </div>
      )}
      {showForm&&(
        <div className="card" style={{marginBottom:14,border:"1px solid rgba(245,192,0,0.25)"}}>
          <div style={{fontSize:14,fontWeight:600,marginBottom:14}}>Log Expense</div>
          <div className="field"><label>Date</label><input type="date" value={form.date} onChange={e=>setForm(x=>({...x,date:e.target.value}))}/></div>
          <div className="field"><label>Category</label><CategoryPicker value={form.category} onChange={v=>setForm(x=>({...x,category:v}))}/></div>
          <div className="field"><label>Description</label><input required value={form.description} onChange={e=>setForm(x=>({...x,description:e.target.value}))} placeholder="e.g. October rent payment"/></div>
          <div className="field"><label>Amount (KSh)</label><input required type="number" value={form.amount} onChange={e=>setForm(x=>({...x,amount:e.target.value}))} placeholder="0"/></div>
          <div className="field"><label>Recorded by</label><div className="tog">{STAFF.map(s=><button key={s} className={`tog-btn${form.recorded_by===s?" on":""}`} onClick={()=>setForm(x=>({...x,recorded_by:s}))}>{s.split(" ")[0]}</button>)}</div></div>
          <div className="field"><label>Paid from</label><div className="tog"><button className={`tog-btn${form.paid_from==="cash"?" on":""}`} onClick={()=>setForm(x=>({...x,paid_from:"cash"}))}>Cash</button><button className={`tog-btn${form.paid_from==="sacco"?" on":""}`} onClick={()=>setForm(x=>({...x,paid_from:"sacco"}))}>Bank</button><button className={`tog-btn${form.paid_from==="petty"?" on":""}`} onClick={()=>setForm(x=>({...x,paid_from:"petty"}))}>Petty</button><button className={`tog-btn${form.paid_from==="personal"?" on":""}`} onClick={()=>setForm(x=>({...x,paid_from:"personal"}))}>Personal</button></div>
          {form.paid_from==="personal"&&<div style={{fontSize:13,color:"#E8A45B",marginTop:5}}>Business will owe {form.recorded_by.split(" ")[0]} this amount</div>}</div>
          {err&&<div style={{color:"#E85B5B",fontSize:14,marginBottom:10}}>{err}</div>}
          <div style={{display:"flex",gap:8}}><button className="btn-y" onClick={save} disabled={saving} style={{flex:1}}>{saving?"Saving...":"Save"}</button><button className="btn-g" onClick={()=>{setShowForm(false);setErr("");}}>Cancel</button></div>
        </div>
      )}
      {editing&&(
        <div className="card" style={{marginBottom:14,border:"1px solid rgba(232,164,91,0.4)"}}>
          <div style={{fontSize:14,fontWeight:600,marginBottom:4,color:"#E8A45B"}}>Edit Expense</div>
          <div className="field"><label>Date</label><input type="date" value={editing.date} onChange={e=>setEditing(x=>({...x,date:e.target.value}))}/></div>
          <div className="field"><label>Category</label><CategoryPicker value={editing.category} extra={editing.category} onChange={v=>setEditing(x=>({...x,category:v}))}/></div>
          <div className="field"><label>Description</label><input value={editing.description||""} onChange={e=>setEditing(x=>({...x,description:e.target.value}))}/></div>
          <div className="field"><label>Amount (KSh)</label><input type="number" value={editing.amount} onChange={e=>setEditing(x=>({...x,amount:e.target.value}))}/></div>
          <div className="field"><label>Recorded by</label><div className="tog">{STAFF.map(s=><button key={s} className={`tog-btn${editing.recorded_by===s?" on":""}`} onClick={()=>setEditing(x=>({...x,recorded_by:s}))}>{s.split(" ")[0]}</button>)}</div></div>
          <div className="field"><label>Paid from</label><div className="tog"><button className={`tog-btn${editing.paid_from==="cash"?" on":""}`} onClick={()=>setEditing(x=>({...x,paid_from:"cash"}))}>Cash</button><button className={`tog-btn${editing.paid_from==="sacco"?" on":""}`} onClick={()=>setEditing(x=>({...x,paid_from:"sacco"}))}>Bank</button><button className={`tog-btn${editing.paid_from==="petty"?" on":""}`} onClick={()=>setEditing(x=>({...x,paid_from:"petty"}))}>Petty</button><button className={`tog-btn${editing.paid_from==="personal"?" on":""}`} onClick={()=>setEditing(x=>({...x,paid_from:"personal"}))}>Personal</button></div></div>
          <div className="field"><label>Reason for change (required)</label><textarea value={editReason} onChange={e=>setEditReason(e.target.value)} placeholder="e.g. Wrong amount entered, corrected"/></div>
          {err&&<div style={{color:"#E85B5B",fontSize:14,marginBottom:10}}>{err}</div>}
          <div style={{display:"flex",gap:8}}><button className="btn-y" onClick={saveEdit} disabled={saving} style={{flex:1}}>{saving?"Saving...":"Save Changes"}</button><button className="btn-g" onClick={()=>{setEditing(null);setErr("");}}>Cancel</button></div>
        </div>
      )}
      {loading?<div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>Loading...</div>:exp.length===0?<div style={{textAlign:"center",padding:"2rem",color:"#8A97A8"}}>No expenses in this period.</div>:(()=>{
        const expRow=(e,last)=>(
          <div key={e.id} style={{padding:"9px 0",borderBottom:last?"none":"1px solid #101B36"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:14,fontWeight:500,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{e.description||e.category}</div>
                <div style={{fontSize:13,color:"#8A97A8"}}><span style={{color:catColor(e.category),fontWeight:600}}>{e.category}</span> · {e.recorded_by?.split(" ")[0]}{e.paid_from?" · "+(ACCT_LABEL[e.paid_from]||e.paid_from):""}</div>
              </div>
              <span style={{fontSize:14,fontWeight:600,color:"#E85B5B",marginLeft:10,whiteSpace:"nowrap"}}>{fmtK(Number(e.amount))}</span>
            </div>
            {can(user,"edit_expense")&&(withinWindow(e.created_at)?<div style={{display:"flex",gap:6,marginTop:6}}>
              <button className="btn-g" onClick={()=>startEdit(e)} style={{fontSize:13,padding:"4px 10px"}}>Edit</button>
              {can(user,"void")&&<button className="btn-g" onClick={()=>delExpense(e)} style={{fontSize:13,padding:"4px 10px",borderColor:"rgba(232,91,91,0.3)",color:"#E85B5B"}}>Delete</button>}
            </div>:<div style={{fontSize:12,color:"#8A97A8",marginTop:6}}>🔒 Locked (over 24h)</div>)}
          </div>
        );
        const dayTotal=arr=>arr.reduce((n,e)=>n+Number(e.amount),0);
        const toggle=k=>setExpOpen(x=>({...x,[k]:!x[k]}));
        const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
        const now=new Date(); const curMonth=now.toISOString().slice(0,7); const curYear=String(now.getFullYear());
        const days={}; exp.forEach(e=>{ if(!days[e.date])days[e.date]=[]; days[e.date].push(e); });
        const currentMonthDays=[]; const monthGroups={}; const yearGroups={};
        Object.keys(days).sort((a,b)=>b.localeCompare(a)).forEach(date=>{
          const ym=date.slice(0,7); const y=date.slice(0,4);
          if(ym===curMonth) currentMonthDays.push(date);
          else if(y===curYear){ if(!monthGroups[ym])monthGroups[ym]=[]; monthGroups[ym].push(date); }
          else { if(!yearGroups[y])yearGroups[y]=[]; yearGroups[y].push(date); }
        });
        const fmtDay=d=>{ const dt=new Date(d+"T00:00:00"); return dt.toLocaleDateString("en-KE",{weekday:"short",day:"2-digit",month:"short"}); };
        return (
          <div>
            {currentMonthDays.map(date=>(
              <div key={date} style={{marginBottom:8}}>
                <div onClick={()=>toggle(date)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",cursor:"pointer",padding:"8px 10px",background:"#0A1128",border:"1px solid #1A2A4A",borderRadius:8}}>
                  <span style={{fontSize:14,fontWeight:600,color:"#E8E2D4"}}>{expOpen[date]?"▾":"▸"} {fmtDay(date)}</span>
                  <span style={{fontSize:14,fontWeight:600,color:"#E85B5B"}}>{fmtK(dayTotal(days[date]))}</span>
                </div>
                {expOpen[date]&&<div style={{padding:"0 10px"}}>{days[date].map((e,i)=>expRow(e,i===days[date].length-1))}</div>}
              </div>
            ))}
            {Object.keys(monthGroups).sort((a,b)=>b.localeCompare(a)).map(ym=>{
              const dates=monthGroups[ym]; const mTotal=dates.reduce((n,d)=>n+dayTotal(days[d]),0);
              return (
                <div key={ym} style={{marginBottom:8}}>
                  <div onClick={()=>toggle(ym)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",cursor:"pointer",padding:"8px 10px",background:"#0A1128",border:"1px solid #24365C",borderRadius:8}}>
                    <span style={{fontSize:14,fontWeight:600,color:"#AEB9C7"}}>{expOpen[ym]?"▾":"▸"} {MONTHS[parseInt(ym.slice(5,7))-1]}</span>
                    <span style={{fontSize:14,fontWeight:600,color:"#E85B5B"}}>{fmtK(mTotal)}</span>
                  </div>
                  {expOpen[ym]&&<div style={{padding:"4px 10px 0"}}>{dates.map(date=>(
                    <div key={date} style={{marginBottom:6}}>
                      <div onClick={()=>toggle(date)} style={{display:"flex",justifyContent:"space-between",cursor:"pointer",padding:"6px 0",borderBottom:"1px solid #101B36"}}>
                        <span style={{fontSize:14,color:"#AEB9C7"}}>{expOpen[date]?"▾":"▸"} {fmtDay(date)}</span>
                        <span style={{fontSize:14,color:"#8A97A8"}}>{fmtK(dayTotal(days[date]))}</span>
                      </div>
                      {expOpen[date]&&<div>{days[date].map((e,i)=>expRow(e,i===days[date].length-1))}</div>}
                    </div>
                  ))}</div>}
                </div>
              );
            })}
            {Object.keys(yearGroups).sort((a,b)=>b.localeCompare(a)).map(y=>{
              const dates=yearGroups[y]; const yTotal=dates.reduce((n,d)=>n+dayTotal(days[d]),0);
              return (
                <div key={y} style={{marginBottom:8}}>
                  <div onClick={()=>toggle(y)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",cursor:"pointer",padding:"8px 10px",background:"#0A1128",border:"1px solid #2E4472",borderRadius:8}}>
                    <span style={{fontSize:14,fontWeight:700,color:"#E8E2D4"}}>{expOpen[y]?"▾":"▸"} {y}</span>
                    <span style={{fontSize:14,fontWeight:700,color:"#E85B5B"}}>{fmtK(yTotal)}</span>
                  </div>
                  {expOpen[y]&&<div style={{padding:"4px 10px 0"}}>{dates.map(date=>(
                    <div key={date} style={{marginBottom:6}}>
                      <div onClick={()=>toggle(date)} style={{display:"flex",justifyContent:"space-between",cursor:"pointer",padding:"6px 0",borderBottom:"1px solid #101B36"}}>
                        <span style={{fontSize:14,color:"#AEB9C7"}}>{expOpen[date]?"▾":"▸"} {fmtDay(date)}</span>
                        <span style={{fontSize:14,color:"#8A97A8"}}>{fmtK(dayTotal(days[date]))}</span>
                      </div>
                      {expOpen[date]&&<div>{days[date].map((e,i)=>expRow(e,i===days[date].length-1))}</div>}
                    </div>
                  ))}</div>}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}

