"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FinanceSelect, accountOption, categoryOption } from "@/components/finance-select";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { decimalToCents, parsePositiveAmount } from "@/lib/money";
import { statementDatesFor, statementReconciliation } from "./domain";
import { brands, money, shortDate, type CardNetwork, type CardSubmit, type CardsViewData, type DialogState, type Operation, type StatementView, type Unit } from "./cards-ui-types";

type Props={data:CardsViewData;dialog:DialogState;open:(op:Operation,cardId?:string,statementId?:string,paymentId?:string)=>void;onDismiss:(message?:string)=>void;onAction:CardSubmit};
function Field({label,children}:{label:string;children:ReactNode}){return <label className="cc-field"><span>{label}</span>{children}</label>;}
function Num({name,label,defaultValue="",required=false,nonnegative=false,onValue,describedBy}:{name:string;label:string;defaultValue?:string;required?:boolean;nonnegative?:boolean;onValue?:(value:string)=>void;describedBy?:string}){
  return <Field label={label}><input type="number" inputMode="decimal" name={name} defaultValue={defaultValue} min={nonnegative?0:0.01} step="0.01" required={required} onChange={onValue&&(e=>onValue(e.target.value))} aria-describedby={describedBy}/></Field>;
}
function DateField({name,label,initial,required=true,min,max}:{name:string;label:string;initial?:string;required?:boolean;min?:string;max?:string}){
  return <Field label={label}><input type="date" name={name} defaultValue={initial} required={required} min={min} max={max}/></Field>;
}
const heading:Record<Operation,string>={create:"Agregar tarjeta",edit:"Configurar tarjeta",purchase:"Registrar consumo",refund:"Registrar devolución",payment:"Registrar pago",summary:"Resumen de la tarjeta",close:"Cerrar ciclo",reconcile:"Conciliar resumen",charge:"Identificar cargo",reverse:"Revertir pago"};
const rec=(s:StatementView)=>statementReconciliation({recordedCents:s.recorded,officialCents:s.official,adjustmentCents:s.adjustment,paidCents:s.paid});
export function CardDialog({data,dialog,open,onDismiss,onAction}:Props){
  const ref=useRef<HTMLDialogElement>(null),submitting=useRef(false);
  const [pending,setPending]=useState(false),[error,setError]=useState(""),[net,setNet]=useState<CardNetwork>(()=>data.cards.find(c=>c.id===dialog.cardId)?.network??"other");
  const card=data.cards.find(c=>c.id===dialog.cardId),legacy=data.legacy.find(c=>c.id===dialog.cardId);
  const currency=card?.currency??legacy?.currency??data.currency;
  const [newCurrency,setNewCurrency]=useState<Unit>(currency),[usualClose,setUsualClose]=useState(card?.closingDay?.toString()??""),[usualDue,setUsualDue]=useState(card?.dueDay?.toString()??"");
  const [sourceId,setSourceId]=useState(""),[typedAmount,setTypedAmount]=useState<string|null>(null);
  const [showAllCycles,setShowAllCycles]=useState(false);
  const statements=data.statements.filter(s=>s.accountId===card?.id);
  const [chosen,setChosen]=useState(dialog.statementId??statements.find(s=>rec(s).pendingCents>0)?.id??statements[0]?.id??"");
  const cycle=statements.find(s=>s.id===chosen),amounts=cycle?rec(cycle):null;
  const validDay=(s:string)=>/^([1-9]|[12][0-9]|3[01])$/.test(s)?Number(s):null;
  const anticipated=statementDatesFor(data.today,validDay(usualClose),validDay(usualDue));
  const unresolved=statements.some(s=>Boolean(rec(s).differenceCents));
  const creditBalance=card&&card.ledgerCents<0&&!unresolved?Math.min(-card.ledgerCents,statements.reduce((sum,s)=>sum+(rec(s).paymentExcessCents??0),0)):0;
  const router=useRouter(),op=dialog.op;
  const sourceOptions=data.sources.filter(s=>s.currency===currency).map(s=>accountOption(s));
  const controls=op==="create"||op==="edit";
  const creditOps=op==="purchase"||op==="refund"||op==="charge";
  const optional=(n:number|null|undefined)=>n==null?"":(n/100).toFixed(2);
  const paySource=op==="payment"?data.sources.find(s=>s.id===sourceId):undefined;
  const pendingAmount=amounts&&amounts.pendingCents>0?optional(amounts.pendingCents):"";
  const payAmount=parsePositiveAmount(typedAmount??pendingAmount);
  const exceedsBalance=Boolean(paySource&&payAmount&&decimalToCents(payAmount)>BigInt(paySource.balanceCents));
  const matchedPayment=data.history.find(h=>h.paymentId===dialog.paymentId);
  useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{d?.close();};},[]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(submitting.current)return;
    const f=new FormData(e.currentTarget);const confirmedLocal=f.get("confirmed_at");
    if(typeof confirmedLocal==="string"&&confirmedLocal)f.set("confirmed_at",confirmedLocal+":00-03:00");
    setError("");setPending(true);submitting.current=true;
    try{
      const r=await onAction({status:"idle",message:""},f);
      if(r.status!=="success"){setError(r.message||"No se guardó el cambio. Intentá nuevamente.");return;}
      router.refresh();onDismiss(r.message||"Cambio guardado.");
    }catch{setError("No se pudo confirmar la operación. Podés reintentar sin duplicarla.");}
    finally{submitting.current=false;setPending(false);}
  }
  const openFor=(o:Operation,s?:StatementView,paymentId?:string)=>open(o,card?.id,s?.id,paymentId);
  const blocked=op==="payment"&&(!cycle||!sourceOptions.length)||op==="charge"&&!cycle||op==="reconcile"&&!cycle||op==="reverse"&&!matchedPayment;
  return <dialog ref={ref} className="cc-dialog" aria-labelledby="cc-dialog-title" onClick={e=>{if(!pending)closeDialogOnBackdropClick(e);}} onCancel={e=>{if(pending)e.preventDefault();}} onClose={()=>{if(ref.current&&!ref.current.open&&ref.current.isConnected)onDismiss();}}>
    <div className="cc-dialog-head"><div><small>{card?.name??legacy?.name??"Patrimonio"}{card&&" · "+currency}</small><h2 id="cc-dialog-title">{heading[op]}</h2></div><button type="button" className="cc-close" aria-label="Cerrar" disabled={pending} onClick={()=>onDismiss()}>×</button></div>
    {op==="summary"&&card?<><div className="cc-dialog-tools"><button onClick={()=>openFor("close")}>Cerrar ciclo</button><button onClick={()=>openFor("edit")}>Editar tarjeta</button><button onClick={()=>openFor("refund")}>Registrar devolución</button></div>
      <dl className="cc-snapshot"><div><dt>Deuda del registro</dt><dd>{money(card.debtCents,currency)}</dd></div>{creditBalance>0&&<div><dt>Saldo a favor confirmado</dt><dd>{money(creditBalance,currency)}</dd></div>}<div><dt>Compras posteriores al último cierre</dt><dd>{money(data.history.filter(h=>h.accountId===card.id&&h.kind==="Consumo"&&h.date>=(card.trackingFrom)&&(!statements[0]||h.date>statements[0].close)).reduce((a,h)=>a+h.cents,0),currency)}</dd></div></dl>
      {statements.length===0?<p className="cc-empty-note">Sin resúmenes cerrados. Cerrá el primer ciclo para registrar su pago o compararlo con el banco.</p>:<><Field label="Ciclo"><select value={chosen} onChange={e=>setChosen(e.target.value)}>{statements.map(s=><option key={s.id} value={s.id}>{shortDate(s.close)} · {rec(s).pendingCents>0?"Pendiente":"Pagado"}</option>)}</select></Field>
        {cycle&&amounts&&<><dl className="cc-snapshot"><div><dt>Cierre</dt><dd>{shortDate(cycle.close)}</dd></div><div><dt>Vencimiento</dt><dd>{shortDate(cycle.due)}</dd></div><div><dt>Deuda registrada al corte</dt><dd>{money(amounts.recordedCents,currency)}</dd></div><div><dt>Total oficial del banco</dt><dd>{cycle.official===null?"Sin confirmar":money(cycle.official,currency)}</dd></div><div><dt>Pagos acreditados</dt><dd>{money(cycle.paid,currency)}</dd></div><div><dt>Pendiente de este resumen</dt><dd>{money(amounts.pendingCents,currency)}</dd></div>{amounts.differenceCents!==null&&<div><dt>Diferencia por conciliar</dt><dd>{money(amounts.differenceCents,currency)}</dd></div>}{cycle.confirmedAvailable!==null&&<div><dt>Disponible informado por el banco</dt><dd>{money(cycle.confirmedAvailable,currency)}{cycle.confirmedAt&&" · "+shortDate(cycle.confirmedAt)}</dd></div>}</dl>
          <div className="cc-dialog-tools"><button onClick={()=>openFor("reconcile",cycle)}>Conciliar resumen</button><button onClick={()=>openFor("charge",cycle)}>Identificar cargo</button><button onClick={()=>openFor("payment",cycle)}>Registrar pago</button></div>
          {data.history.some(h=>h.statementId===cycle.id&&h.paymentId)&&<div className="cc-payments"><button className="cc-link" onClick={()=>setShowAllCycles(!showAllCycles)}>{showAllCycles?"Ocultar pagos":"Ver pagos de este resumen"}</button>{showAllCycles&&data.history.filter(h=>h.statementId===cycle.id&&h.paymentId).map(h=><div key={h.id}><span>{shortDate(h.date)} · {money(h.cents,currency)}</span>{h.reversed?<small>Revertido</small>:<button className="cc-link" onClick={()=>openFor("reverse",cycle,h.paymentId)}>Revertir pago</button>}</div>)}</div>}
        </>}
      </>}
    </>:<form onSubmit={submit} className="cc-form">
      <input type="hidden" name="request_id" value={dialog.key}/><input type="hidden" name="operation" value={controls?"configure":op}/>
      {dialog.cardId&&<input type="hidden" name="account_id" value={dialog.cardId}/>}
      {controls?<><div className="cc-preview" data-network={net}><strong>{brands[net]}</strong><small>Tarjeta de crédito · {newCurrency}</small></div><div className="cc-form-grid">
        <Field label="Nombre de la tarjeta"><input name="name" required maxLength={120} defaultValue={card?.name??legacy?.name??""} placeholder="Ej. Visa de todos los días"/></Field>
        <Field label="Banco o emisor"><input name="bank" maxLength={100} defaultValue={card?.bank??""} placeholder="Ej. Banco Nación"/></Field>
        <Field label="Red"><select name="network" value={net} onChange={e=>setNet(e.target.value as CardNetwork)}>{Object.entries(brands).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></Field>
        <Field label="Últimos 4 dígitos (opcional)"><input name="last_four" inputMode="numeric" autoComplete="off" maxLength={4} minLength={4} pattern="[0-9]{4}" defaultValue={card?.lastFour??""} placeholder="0427"/></Field>
        <Field label="Moneda"><select name={card||legacy?undefined:"currency_code"} disabled={Boolean(card||legacy)} value={newCurrency} onChange={e=>setNewCurrency(e.target.value as Unit)}><option>ARS</option><option>USD</option></select></Field>
        {(card||legacy)&&<input type="hidden" name="currency_code" value={currency}/>}
        <Num name="credit_limit" label="Límite (opcional)" defaultValue={optional(card?.limitCents)}/>
        {!card&&!legacy&&<Num nonnegative name="opening_debt" label="Deuda inicial (opcional)"/>}
        {card?<><input type="hidden" name="tracking_from" value={card.trackingFrom}/><DateField name="effective_on" label="Vigencia del cambio de límite" initial={data.today} max={data.today}/></>:<DateField name="tracking_from" label="Registrar ciclos desde" initial={data.today} max={data.today}/>}
        <Field label="Día habitual de cierre"><input type="number" name="closing_day" min={1} max={31} value={usualClose} onChange={e=>setUsualClose(e.target.value)} placeholder="Opcional"/></Field>
        <Field label="Día habitual de vencimiento"><input type="number" name="due_day" min={1} max={31} value={usualDue} onChange={e=>setUsualDue(e.target.value)} placeholder="Opcional"/></Field>
      </div>{anticipated.closeDate&&<p className="cc-foot">Próximo cierre estimado: {shortDate(anticipated.closeDate)}{anticipated.dueDate&&" · Vence "+shortDate(anticipated.dueDate)}</p>}{legacy&&<p className="cc-foot">Se conservan el saldo y los movimientos existentes.</p>}</>:
      op==="close"?<><p className="cc-foot">Guardá el estado del ciclo al cierre. Esto no registra un pago.</p><div className="cc-form-grid"><DateField name="closing_date" label="Fecha de cierre efectiva" initial={data.today} min={card?.trackingFrom} max={data.today}/><DateField name="due_date" label="Vencimiento del resumen" initial={anticipated.dueDate??undefined}/></div></>:
      op==="payment"?<>{!cycle?<><p>Cerrá un ciclo antes de registrar su pago.</p><button type="button" className="cc-link" onClick={()=>openFor("close")}>Cerrar ciclo</button></>:<><Field label="Resumen"><select name="statement_id" value={chosen} onChange={e=>{setChosen(e.target.value);setTypedAmount(null);}}>{statements.map(s=><option key={s.id} value={s.id}>{shortDate(s.close)} · {money(rec(s).pendingCents,currency)} pendiente</option>)}</select></Field>
      {sourceOptions.length?<div><FinanceSelect label="Cuenta de origen" name="source_account_id" options={sourceOptions} value={sourceId} onChange={setSourceId} required placeholder="Elegí una cuenta"/>{paySource&&<p className="cc-foot" aria-live="polite">Saldo total: {money(paySource.balanceCents,currency)}</p>}</div>:<p role="alert">Necesitás una cuenta propia en {currency} para registrar este pago.</p>}
      <div className="cc-form-grid"><Num key={chosen} name="amount" label={"Pago acreditado ("+currency+")"} required defaultValue={pendingAmount} onValue={setTypedAmount} describedBy={exceedsBalance?"cc-balance-error":undefined}/><DateField name="paid_on" label="Fecha de acreditación" initial={data.today} min={cycle.close} max={data.today}/></div>{exceedsBalance&&<p id="cc-balance-error" role="alert" className="cc-form-error">El importe supera el saldo de la cuenta de origen.</p>}<p className="cc-foot">Registra un pago ya acreditado. No envía dinero ni suma un gasto.</p></>}</>:
      op==="reconcile"&&cycle?<><input type="hidden" name="statement_id" value={cycle.id}/><p className="cc-foot">Compará el mismo cierre y moneda. Una diferencia no genera gastos automáticamente.</p><div className="cc-form-grid"><Num name="official_total" nonnegative required label={"Total oficial ("+currency+")"} defaultValue={optional(cycle.official)}/><Num name="confirmed_available" nonnegative label="Disponible informado (opcional)" defaultValue={optional(cycle.confirmedAvailable)}/><DateField name="closing_date" label="Cierre del emisor" initial={cycle.close} max={data.today}/><DateField name="due_date" label="Vencimiento del emisor" initial={cycle.due}/><Field label="Referencia del disponible (hora argentina)"><input name="confirmed_at" type="datetime-local" defaultValue={cycle.confirmedAt?new Date(Date.parse(cycle.confirmedAt)-3*60*60*1000).toISOString().slice(0,16):undefined}/></Field></div></>:
      creditOps?<>{cycle&&op==="charge"&&<input type="hidden" name="statement_id" value={cycle.id}/>}<div className="cc-form-grid"><Num name="amount" label={"Importe ("+currency+")"} required/><DateField name="posted_on" label="Fecha de registro" initial={op==="charge"?cycle?.close:data.today} min={op==="charge"?cycle?.start:card?.trackingFrom} max={op==="charge"?cycle?.close:data.today}/></div>
        {op==="charge"&&<Field label="Tipo de cargo"><select name="kind"><option value="interest">Interés</option><option value="tax">Impuesto</option><option value="fee">Comisión</option></select></Field>}
        <FinanceSelect label="Categoría" name="category_id" options={data.categories.filter(c=>c.kind===(op==="refund"?"income":"expense")).map(categoryOption)} required/>
        <Field label="Concepto (opcional)"><input name="note" maxLength={240}/></Field></>:
      op==="reverse"&&matchedPayment?<><input type="hidden" name="payment_id" value={matchedPayment.paymentId}/><p>¿Revertir el pago de {money(matchedPayment.cents,currency)} del {shortDate(matchedPayment.date)}? Se corrigen ambos saldos y el importe pendiente del resumen.</p></>:null}
      {error&&<p role="alert" className="cc-form-error">{error}</p>}
      <div className="cc-modal-footer"><button type="button" onClick={()=>onDismiss()} disabled={pending}>Cancelar</button>{!blocked&&<button type="submit" className="button-primary" disabled={pending||exceedsBalance}>{pending?"Guardando…":op==="reverse"?"Confirmar reversión":op==="payment"?"Confirmar pago":op==="close"?"Confirmar cierre":op==="reconcile"?"Guardar conciliación":"Guardar"}</button>}</div>
    </form>}
  </dialog>;
}
