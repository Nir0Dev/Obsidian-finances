import { Suspense } from "react";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listOwnCategories } from "@/features/categories/categories";
import { getOwnProfile } from "@/features/profile/profile";
import { dollarTypes } from "@/features/exchange/exchange";
import { getQuote } from "@/features/exchange/exchange-server";
import { buildMovementHistory, listMovementHistory } from "@/features/movements/transactions/movement-history";
import { calculateBalances, centsToDecimal, decimalToCents } from "@/lib/money";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { RetryLoad } from "@/components/retry-load";
import { listCreditCardData } from "./repository";
import { runCardAction } from "./actions";
import { CardsDashboard } from "./cards-dashboard";
import type { CardView, CardsViewData, Entry, Source, StatementView } from "./cards-ui-types";

const cents = (value:string|number) => {const n=Number(decimalToCents(String(value)));if(!Number.isSafeInteger(n))throw new Error("Invalid amount");return n;};
const localDate = (stamp:string|Date) => new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date(stamp));
export default function CardsPage() {
  return <Suspense fallback={<p role="status">Cargando tarjetas…</p>}><Content/></Suspense>;
}
async function Content(){
  const {userId}=await auth.protect();
  let data:CardsViewData;
  try {
    const client=createServerSupabaseClient();
    const [accounts,categories,profile,bundle,[rows,receipts]]=await Promise.all([listOwnAccounts(client,userId),listOwnCategories(client,userId),getOwnProfile(client,userId),listCreditCardData(client,userId),listMovementHistory(client,userId)]);
    const q=await getQuote(profile.dollar_type).catch(()=>null);
    const balances=calculateBalances(accounts,rows);
    const cards:CardView[]=bundle.configs.flatMap(config=>{
      const a=accounts.find(a=>a.kind==="credit"&&a.id===config.account_id);
      if(!a)return [];
      const ledgerCents=-Number(balances.get(a.id)??0n);
      if(!Number.isSafeInteger(ledgerCents))throw new Error("Invalid balance");
      return [{id:a.id,name:a.name,currency:a.currency_code,bank:config.bank??"",network:config.network,lastFour:config.last_four,limitCents:config.credit_limit===null?null:cents(config.credit_limit),debtCents:Math.max(0,ledgerCents),ledgerCents,trackingFrom:config.tracking_from,closingDay:config.closing_day,dueDay:config.due_day}];
    });
    const ids=new Set(cards.map(c=>c.id));
    const sources:Source[]=accounts.map(a=>({id:a.id,name:a.name,currency:a.currency_code,kind:a.kind,icon:a.icon,icon_color:a.icon_color,balanceCents:cents(centsToDecimal(balances.get(a.id)??0n))}));
    const statements:StatementView[]=bundle.statements.map(s=>({id:s.id,accountId:s.account_id,start:s.cycle_start,close:s.closing_date,due:s.due_date,recorded:cents(s.recorded_total),official:s.official_total==null?null:cents(s.official_total),adjustment:cents(s.adjustment_total),paid:cents(s.paid_total),confirmedAt:s.confirmed_at,confirmedAvailable:s.confirmed_available==null?null:cents(s.confirmed_available)})).sort((a,b)=>b.close.localeCompare(a.close));
    const payments=new Set(bundle.payments.flatMap(p=>[p.income_id,p.expense_id,p.reverse_income_id,p.reverse_expense_id]));
    const adjustments=new Map(bundle.adjustments.map(a=>[a.transaction_id,a]));
    const categoryNames=new Map(categories.map(c=>[c.id,c.name]));
    const history:Entry[]=[];
    for(const h of buildMovementHistory(rows,receipts,categories)){
      if(h.type==="transfer"){
        if(h.rows.some(r=>payments.has(r.id)))continue;
        for(const row of h.rows) for(const id of new Set([row.account_id,row.transfer_account_id])){
          if(id&&ids.has(id))history.push({id:"t:"+row.id+":"+id,accountId:id,date:localDate(row.occurred_at),title:row.note||"Traspaso entre cuentas",kind:"Traspaso",cents:cents(row.amount)});
        }
        continue;
      }
      const r=h.data;if(!r.account_id||!ids.has(r.account_id)||payments.has(r.id))continue;
      const adj=adjustments.get(r.id);
      const kind=adj?({interest:"Interés",tax:"Impuesto",fee:"Comisión"} as const)[adj.kind]:r.kind==="expense"?"Consumo":"Abono";
      history.push({id:r.id,accountId:r.account_id,date:localDate(r.occurred_at),title:r.note||categoryNames.get(r.category_id)||kind,kind,cents:cents(r.amount)});
    }
    for(const p of bundle.payments) if(ids.has(p.account_id))history.push({id:"p:"+p.id,accountId:p.account_id,date:p.paid_on,title:p.reversed_at?"Pago revertido":"Pago de resumen",kind:p.reversed_at?"Revertido":"Pago",cents:cents(p.amount),paymentId:p.id,statementId:p.statement_id,reversed:Boolean(p.reversed_at)});
    history.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
    data={cards,legacy:sources.filter(a=>a.kind==="credit"&&!ids.has(a.id)),sources:sources.filter(a=>a.kind!=="credit"),categories,statements,history,today:localDate(new Date()),currency:profile.default_currency,quote:q?{rate:q.rate,label:dollarTypes[q.type],date:localDate(q.updatedAt),stale:q.stale}:null};
  }catch{
    return <section><Link href="/dashboard">← Inicio</Link><h1 className="mt-4 text-2xl">Tarjetas de crédito</h1><p role="alert" className="my-4">No se pudieron cargar las tarjetas. No se modificaron tus datos.</p><RetryLoad/></section>;
  }
  return <CardsDashboard data={data} onAction={runCardAction}/>;
}