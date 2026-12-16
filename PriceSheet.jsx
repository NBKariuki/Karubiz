import { useState } from "react";
import { fmtK } from "../lib";

// The one place in the app where a selling price gets set. It opens when goods are received
// and again from Items for anything still without a price, so there is a single component to
// change rather than a form copied into each screen.
//
// rows: [{id, name, qty_in, unit_cost, selling_price}]
// onSave(changes) -> changes is [{id, selling_price}], only what the person actually altered.
export function PriceSheet({title, note, rows, busy, onSave, onClose}){
  const [draft,setDraft]=useState(()=>Object.fromEntries(
    rows.map(r=>[r.id, Number(r.selling_price)>0?String(r.selling_price):""])));
  const [all,setAll]=useState("");

  const changed=rows
    .filter(r=>Number(draft[r.id])>0&&Number(draft[r.id])!==Number(r.selling_price))
    .map(r=>({id:r.id, selling_price:Number(draft[r.id]), name:r.name, unit_cost:Number(r.unit_cost)}));

  const save=()=>{
    if(!changed.length){ onClose(); return; }
    const under=changed.find(c=>c.selling_price<c.unit_cost);
    if(under&&!window.confirm(
      `${under.name} would sell for less than it cost (${fmtK(under.selling_price)} against ${fmtK(under.unit_cost)}). Save anyway?`)) return;
    onSave(changed.map(({id,selling_price})=>({id,selling_price})));
  };

  return (
    <div style={{position:"fixed",inset:0,background:"rgba(2,6,15,0.82)",zIndex:60,display:"flex",
        alignItems:"flex-end",justifyContent:"center"}}
        onClick={e=>{ if(e.target===e.currentTarget) onClose(); }}>
      <div style={{background:"#050A1F",border:"1px solid #16233D",borderRadius:"14px 14px 0 0",
          width:"100%",maxWidth:520,maxHeight:"88vh",overflowY:"auto",padding:16}}>
        <div className="layer-hd"><span>{title}</span>
          <button className="x-close" aria-label="Close" onClick={onClose}>&times;</button></div>
        {note&&<div style={{fontSize:13,color:"#8A97A8",marginBottom:12,lineHeight:1.45}}>{note}</div>}

        {rows.length>1&&(
          <div style={{display:"flex",gap:8,alignItems:"flex-end",paddingBottom:10,marginBottom:4,
              borderBottom:"1px solid #16233D"}}>
            <div className="field" style={{flex:1,marginBottom:0}}><label>Same price for all</label>
              <input type="number" inputMode="numeric" value={all} onChange={e=>setAll(e.target.value)} placeholder="Optional"/></div>
            <button className="btn-g" disabled={!(Number(all)>0)} style={{padding:"10px 14px",fontSize:14}}
              onClick={()=>setDraft(Object.fromEntries(rows.map(r=>[r.id,String(all)])))}>Apply</button>
          </div>)}

        {rows.map((r,i)=>(
          <div key={r.id} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",
              borderTop:i?"1px solid #16233D":"none"}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:14,color:"#E8E2D4",fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.name}</div>
              <div style={{fontSize:12,color:"#8A97A8"}}>
                {Number(r.qty_in)} at {fmtK(Number(r.unit_cost))} each
                {r.trip_no?` · ${r.trip_no}`:""}
              </div>
            </div>
            <input type="number" inputMode="numeric" value={draft[r.id]??""} placeholder="Price"
              onChange={e=>{ const v=e.target.value; setDraft(d=>({...d,[r.id]:v})); }}
              style={{width:104,flexShrink:0,background:"#0B142C",border:"1px solid #1A2A4A",borderRadius:7,
                color:"#E8E2D4",padding:"9px 10px",fontSize:15,fontFamily:"'DM Sans',sans-serif"}}/>
          </div>))}

        <div style={{display:"flex",gap:8,marginTop:14}}>
          <button className="btn-y" onClick={save} disabled={busy} style={{flex:1,fontSize:15}}>
            {busy?"Saving...":changed.length?`Save ${changed.length} price${changed.length===1?"":"s"}`:"Done"}</button>
          <button className="btn-g" onClick={onClose} style={{fontSize:15}}>Later</button>
        </div>
      </div>
    </div>
  );
}
