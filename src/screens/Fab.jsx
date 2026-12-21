import { useEffect, useRef, useState } from "react";

// Two floating buttons: New sale (large) and Sales history (small). They slip away when scrolling down or typing, and return on scroll up.
export function Fab({show,onNew,onHistory}){
  const [hidden,setHidden]=useState(false); const last=useRef(0);
  useEffect(()=>{
    const isField=el=>!!el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    const onScroll=()=>{ const y=window.scrollY||0, dy=y-last.current; if(Math.abs(dy)<8) return; last.current=y; setHidden(dy>0&&y>60); };
    const onIn=e=>{ if(isField(e.target)) setHidden(true); };
    const onOut=()=>setTimeout(()=>{ if(!isField(document.activeElement)) setHidden(false); },60);
    window.addEventListener("scroll",onScroll,{passive:true}); document.addEventListener("focusin",onIn); document.addEventListener("focusout",onOut);
    return ()=>{ window.removeEventListener("scroll",onScroll); document.removeEventListener("focusin",onIn); document.removeEventListener("focusout",onOut); };
  },[]);
  // Hidden is sticky state. Coming back from another tab or a closed layer must not leave the
  // button invisible, which on a short page leaves no way to scroll it back.
  useEffect(()=>{ if(show) setHidden(false); },[show]);
  if(!show) return null;
  return (
    <div className={`fab${hidden?" off":""}`}>
      <button className="fab-sm" onClick={onHistory}>History</button>
      <button className="fab-lg" onClick={onNew}>+ New sale</button>
    </div>);
}
