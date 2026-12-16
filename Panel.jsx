import { Fragment, useState } from "react";

// The collapsible card used across Reports, and now Orders. Same header bar, same Hide toggle.
export function Panel({title,children,right,open:initial=false}){
  const [open,setOpen]=useState(initial);
  return (
    <div className="card" style={{marginBottom:10}}>
      <button onClick={()=>setOpen(!open)} style={{background:"none",border:"none",width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",color:"#AEB9C7",fontSize:13,textTransform:"uppercase",letterSpacing:"0.05em",cursor:"pointer",padding:0,fontFamily:"inherit"}}>
        <span>{title}</span>
        <span style={{color:"#F5C000",textTransform:"none",letterSpacing:0}}>{right||(open?"Hide":"Show")}</span>
      </button>
      {open&&<div style={{marginTop:12}}>{children}</div>}
    </div>
  );
}

// A DataTable that owns its own open row, so one can sit inside another's detail.
// The year and month roll ups in Orders are three of these stacked.
export function GroupTable(props){
  const [open,setOpen]=useState(null);
  return <DataTable {...props} openKey={open} onTap={r=>setOpen(open===r.key?null:r.key)}/>;
}

// The month-by-month grid: right aligned numbers, coloured columns, a thin rule between rows.
// cols: [{ key, label, align, color, bold, fmt }]. Rows may carry a `sub` under the first cell,
// and an onTap makes the row expandable with `detail` rendered underneath it.
export function DataTable({cols,rows,onTap,openKey,minWidth=360,empty="Nothing here yet."}){
  if(!rows.length) return <div style={{fontSize:14,color:"#8A97A8",padding:"10px 0"}}>{empty}</div>;
  return (
    <div style={{overflowX:"auto"}}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:14,minWidth}}>
        <thead><tr>{cols.map(c=>(
          <th key={c.key} style={{textAlign:c.align||"right",padding:"4px 4px 8px",color:"#AEB9C7",fontWeight:600,borderBottom:"1px solid #1A2A4A",whiteSpace:"nowrap"}}>{c.label}</th>
        ))}</tr></thead>
        <tbody>{rows.map(r=>{
          const isOpen=onTap&&openKey===r.key;
          return (
            <Fragment key={r.key}>
              <tr onClick={onTap?()=>onTap(r):undefined}
                  style={{borderBottom:isOpen?"none":"1px solid #0F1A3A",cursor:onTap?"pointer":"default",
                    background:isOpen?"rgba(245,192,0,0.07)":"transparent"}}>
                {cols.map((c,ci)=>(
                  <td key={c.key} style={{textAlign:c.align||"right",padding:"7px 4px",whiteSpace:"nowrap",
                      color:(typeof c.color==="function"?c.color(r):c.color)||"#E8E2D4",
                      fontWeight:c.bold?600:400}}>
                    {c.fmt?c.fmt(r):r[c.key]}
                    {ci===0&&r.sub&&<div style={{fontSize:12,color:"#8A97A8",fontWeight:400,marginTop:1,whiteSpace:"normal"}}>{r.sub}</div>}
                  </td>
                ))}
              </tr>
              {isOpen&&(
                <tr style={{borderBottom:"2px solid rgba(245,192,0,0.35)",background:"rgba(245,192,0,0.07)"}}>
                  <td colSpan={cols.length} style={{padding:"0 8px 12px"}}>{r.detail}</td>
                </tr>
              )}
            </Fragment>
          );
        })}</tbody>
      </table>
    </div>
  );
}
