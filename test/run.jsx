import * as lib from "../src/lib";
import { installStubs, mount, USER } from "./smoke";
import { StockTab } from "../src/tabs/StockTab";
import { OrdersTab } from "../src/tabs/OrdersTab";
import { HomeTab } from "../src/tabs/HomeTab";

installStubs(lib);
const problems=[];
const realErr=console.error;
console.error=(...a)=>{ problems.push(a.map(String).join(" ")); realErr(...a); };
window.addEventListener("error",e=>problems.push("window error: "+e.message));

const cases=[
  ["StockTab · Orders (default)", StockTab, {user:USER,onMoney(){}}],
  ["StockTab · initial unpaid",   StockTab, {user:USER,onMoney(){},initialSection:"orders",initialOrderFilter:"unpaid"}],
  ["OrdersTab · open",            OrdersTab,{user:USER,onMoney(){}}],
  ["OrdersTab · unpaid",          OrdersTab,{user:USER,onMoney(){},initialFilter:"unpaid"}],
  ["OrdersTab · received",        OrdersTab,{user:USER,onMoney(){},initialFilter:"received"}],
  ["OrdersTab · all",             OrdersTab,{user:USER,onMoney(){},initialFilter:"all"}],
  ["HomeTab",                     HomeTab,  {user:USER,tick:0,onOwed(){},onSupplierOwed(){},goReports(){}}],
];

const byText=t=>[...document.querySelectorAll("button")].find(b=>(b.textContent||"").trim()===t);
const click=async el=>{ const { act }=await import("react");
  await act(async()=>{ el.dispatchEvent(new window.MouseEvent("click",{bubbles:true})); });
  await act(async()=>{ await new Promise(r=>setTimeout(r,40)); }); };

(async()=>{
  for(const [name,El,props] of cases){
    const before=problems.length;
    let root;
    try{ root=await mount(El,props); }
    catch(e){ problems.push(`${name} THREW: ${e.message}`); }
    const txt=document.getElementById("app").textContent||"";
    const ok=problems.length===before;
    console.log(`${ok?"ok  ":"FAIL"} ${name}  (${txt.length} chars rendered)`);
    if(name==="OrdersTab · received") console.log("     received view text:", txt.slice(0,200).replace(/\s+/g," "));
    if(name==="OrdersTab · unpaid")   console.log("     unpaid view text:  ", txt.slice(0,200).replace(/\s+/g," "));
    try{ if(root) await (async()=>{ const { act }=await import("react"); await act(async()=>root.unmount()); })(); }catch{}
  }
  // Walk into the Stock section and open Purchases, which is where the new folding lives.
  {
    const before=problems.length;
    await mount(StockTab,{user:USER,onMoney(){}});
    const stockBtn=byText("Stock");
    if(!stockBtn) problems.push("Stock section button not found");
    else {
      await click(stockBtn);
      const purch=byText("Purchases");
      if(!purch) problems.push("Purchases button not found in the Stock section");
      else {
        await click(purch);
        const txt=(document.getElementById("app").textContent||"").replace(/\s+/g," ");
        console.log(`${problems.length===before?"ok  ":"FAIL"} StockTab · Stock · Purchases`);
        console.log("     ", txt.slice(txt.indexOf("Purchase")).slice(0,230));
        if(byText("+ New Trip")) problems.push("New Trip button is still there");
        if(byText("Trips"))      problems.push("Trips view button is still there");
        const yearRow=[...document.querySelectorAll("td")].find(td=>(td.textContent||"").trim().startsWith("2024"));
        if(!yearRow) problems.push("2024 did not fold into a year row");
        else { await click.call(null,yearRow) || null; }
      }
    }
  }
  console.log(problems.length?`\n${problems.length} PROBLEM(S)`:"\nno console errors, no throws");
  globalThis.__exit=problems.length?1:0;
})();
