// Mounts the real tabs against canned Supabase replies and fails on any React error or
// console error. Build and lint both pass happily on a prop that does not exist; this does not.
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";

const DATA = {
  karu_orders: [
    {id:1,order_no:"KARU-ORD-021",date:"2026-11-04",status:"received",received_trip_no:"KARU-TRIP-024",
     suppliers:[{supplier:"Eric Omondi",status:"received",deposit_paid:20000,received_trip_no:"KARU-TRIP-024",
       settled_by_trip:"KARU-TRIP-024",items:[{name:"Sofa",qty:1,est_cost:20000},{name:"Table",qty:1,est_cost:15000}]}]},
    {id:2,order_no:"KARU-ORD-060",date:"2026-12-11",status:"ordered",received_trip_no:null,
     suppliers:[{supplier:"Mwangi",status:"ordered",deposit_paid:0,items:[{name:"Coffee table",qty:2,est_cost:7000}]}]},
    {id:3,order_no:"KARU-ORD-050",date:"2026-12-09",status:"received",received_trip_no:"KARU-TRIP-030",
     suppliers:[{supplier:"Otieno",status:"received",deposit_paid:4000,received_trip_no:"KARU-TRIP-030",
       items:[{name:"Bed",qty:1,est_cost:12000}]}]},
    {id:4,order_no:"KARU-ORD-004",date:"2025-09-10",status:"received",received_trip_no:"KARU-TRIP-004",
     suppliers:[{supplier:"Peter Pillows",status:"received",deposit_paid:0,received_trip_no:"KARU-TRIP-004",
       settled_by_trip:"KARU-TRIP-004",items:[{name:"Pillows",qty:1,est_cost:1050}]}]},
  ],
  karu_trips: [
    {id:1,trip_no:"KARU-TRIP-030",date:"2026-12-09",total_cost:12000,created_by:"Burton",status:"open",paid_from:null,order_no:"KARU-ORD-050"},
    {id:2,trip_no:"KARU-TRIP-024",date:"2026-11-04",total_cost:35000,created_by:"Burton",status:"locked",locked_by:"Burton",locked_at:"2026-11-05T09:00:00Z",paid_from:"sacco",order_no:"KARU-ORD-021"},
    {id:3,trip_no:"KARU-TRIP-004",date:"2025-09-10",total_cost:1050,created_by:"Burton",status:"locked",paid_from:"sacco",order_no:"KARU-ORD-004"},
    {id:4,trip_no:"KARU-TRIP-019",date:"2024-11-20",total_cost:14000,created_by:"Burton",status:"open",paid_from:"cash",order_no:null},
  ],
  karu_stock: [
    {id:1,trip_id:1,trip_no:"KARU-TRIP-030",name:"Bed",category:"bedroom",qty_in:1,qty_sold:0,qty_adjusted:0,unit_cost:12000,selling_price:0,date_in:"2026-12-09",created_at:"2026-12-09T08:00:00Z"},
    {id:2,trip_id:2,trip_no:"KARU-TRIP-024",name:"Sofa",category:"living",qty_in:1,qty_sold:1,qty_adjusted:0,unit_cost:20000,selling_price:30000,date_in:"2026-11-04",created_at:"2026-11-04T08:00:00Z"},
    {id:3,trip_id:4,trip_no:"KARU-TRIP-019",name:"Coffee table",category:"living",qty_in:2,qty_sold:0,qty_adjusted:0,unit_cost:7000,selling_price:11000,date_in:"2024-11-20",created_at:"2024-11-20T08:00:00Z"},
  ],
  karu_v_purchases: [
    {purchase_no:"KARU-ORD-060",order_no:"KARU-ORD-060",trip_no:null,started:"2026-12-11",stage:"ordered",suppliers:1,trips:0,ordered_cost:14000,actual_cost:null,cost_variance:null,deposits_paid:0},
    {purchase_no:"KARU-ORD-050",order_no:"KARU-ORD-050",trip_no:"KARU-TRIP-030",started:"2026-12-09",stage:"received",suppliers:1,trips:1,ordered_cost:12000,actual_cost:12000,cost_variance:0,deposits_paid:4000},
    {purchase_no:"KARU-ORD-021",order_no:"KARU-ORD-021",trip_no:"KARU-TRIP-024",started:"2026-11-04",stage:"received",suppliers:1,trips:1,ordered_cost:35000,actual_cost:35000,cost_variance:0,deposits_paid:20000},
    {purchase_no:"KARU-ORD-004",order_no:"KARU-ORD-004",trip_no:"KARU-TRIP-004",started:"2025-09-10",stage:"received",suppliers:1,trips:1,ordered_cost:1050,actual_cost:1050,cost_variance:0,deposits_paid:0},
    {purchase_no:"KARU-TRIP-019",order_no:null,trip_no:"KARU-TRIP-019",started:"2024-11-20",stage:"received",suppliers:0,trips:1,ordered_cost:0,actual_cost:14000,cost_variance:null,deposits_paid:0},
  ],
  karu_suppliers: [{id:1,name:"Eric Omondi",last_used:"2026-11-04"}],
  karu_audit: [], karu_products: [], karu_sales: [], karu_money: [],
};
const RPC = {
  karu_unlinked_trips: () => [{trip_no:"KARU-TRIP-019",date:"2024-11-20",total_cost:14000,status:"open",notes:"Gachie run",items:1}],
  karu_purchase_timeline: () => [{at:"2026-11-04",event:"order_created",supplier:"Eric Omondi",amount:35000,by:"Burton"}],
  karu_biz_snapshot: () => ({cash:1000,bank:2000,petty:500}),
  karu_biz_period: () => ({invoiced:0,gross_profit:0}),
  karu_type_overview: () => [], karu_next_order_no: () => "KARU-ORD-061",
};
const table = q => { const t=(q||"").split("?")[0]; return DATA[t]||[]; };
export function installStubs(lib){
  lib.sb.get      = async (t,q)=>table(t);
  lib.sb.getAll   = async (t,q)=>table(t);
  lib.sb.post     = async ()=>[{id:99}];
  lib.sb.patch    = async ()=>({});
  lib.sb.del      = async ()=>({});
  lib.sb.rpc      = async (fn,a)=>(RPC[fn]?RPC[fn](a):null);
  lib.sb.postQuiet= async ()=>({});
}
export async function mount(El, props){
  const root=createRoot(document.getElementById("app"));
  await act(async()=>{ root.render(<El {...props}/>); });
  await act(async()=>{ await new Promise(r=>setTimeout(r,60)); });
  return root;
}
export const USER={full_name:"Burton Owner",role:"owner"};
