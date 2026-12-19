"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { gsap } from "gsap";
import { cardUsage, dayCountdown, statementDatesFor, statementReconciliation, summarizeCards } from "./domain";
import { brands, cardLabel, money, pct, shortDate, type CardSubmit, type CardView, type CardsViewData, type DialogState, type Operation, type StatementView, type Unit } from "./cards-ui-types";
import { CardDialog } from "./cards-dialog";
import "./cards.css";

type Open = (op:Operation,cardId?:string,statementId?:string,paymentId?:string)=>void;
export function StatementAmounts(s:StatementView){
  return statementReconciliation({recordedCents:s.recorded,officialCents:s.official,adjustmentCents:s.adjustment,paidCents:s.paid});
}
function Bar({percent,label}:{percent:number|null;label:string}){
  if(percent===null)return null;
  return <div className="cc-bar"><span>{pct(percent)} usado</span><div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.max(0,percent))} aria-valuetext={pct(percent)+" usado"+(percent>100?", sobre el límite":"")}><i style={{width:Math.min(100,Math.max(0,percent))+"%"}}/></div></div>;
}
function deadline(date:string|null,today:string,confirmed:boolean,overdue:boolean){
  if(!date)return "Pendiente";
  const n=dayCountdown(date,today);
  const when=n===0?"Hoy":n===null?"":n<0?(overdue?"Vencido":"Cerrado"):n===1?"Mañana":"En "+n+" días";
  return when+" · "+shortDate(date)+" · "+(confirmed?"Confirmado":"Estimado");
}
function Plastic({card,statements,today,open,mobile=false}:{card:CardView;statements:StatementView[];today:string;open:Open;mobile?:boolean}){
  const usage=cardUsage(card);
  const pending=statements.find(s=>StatementAmounts(s).pendingCents>0);
  const latest=statements[0];
  const nextDay=(x:string)=>new Date(Date.parse(x+"T12:00:00Z")+86400000).toISOString().slice(0,10);
  const base=latest&&latest.close>=today?nextDay(latest.close):today;
  const suggested=statementDatesFor(base,card.closingDay,card.dueDay);
  const due=pending?.due??suggested.dueDate;
  const hasDifference=statements.some(s=>Boolean(StatementAmounts(s).differenceCents));
  return <article className="cc-plastic" data-network={card.network} data-mobile={mobile||undefined} aria-label={cardLabel(card)}>
    <div className="cc-physical">
      <div className="cc-physical-top"><div className="cc-physical-bank">{card.bank||"Tarjeta de crédito"}</div><span className="cc-chip" aria-hidden="true"/></div>
      <div className="cc-primary-metric"><small>Deuda actual{hasDifference?" · según registro":""}</small><strong>{money(card.debtCents,card.currency)}</strong></div>
      <div className="cc-physical-bottom"><div><h3>{card.name}</h3>{card.lastFour&&<small>•••• {card.lastFour}</small>}</div><b>{brands[card.network]}</b></div>
    </div>
    <div className="cc-physical-info">
    <dl className="cc-pair"><div><dt>Disponible</dt><dd>{usage.availableCents===null?"Sin datos":money(usage.availableCents,card.currency)}</dd></div><div><dt>Límite</dt><dd>{card.limitCents===null?"Sin límite registrado":money(card.limitCents,card.currency)}</dd></div></dl>
    <Bar percent={usage.usedPercent} label={"Uso del límite de "+card.name}/>
    {usage.overLimitCents!==null&&usage.overLimitCents>0&&<p className="cc-warning">Sobre el límite por {money(usage.overLimitCents,card.currency)}</p>}
    {hasDifference&&<p className="cc-warning">Hay una diferencia por conciliar.</p>}
    <dl className="cc-dates"><div><dt>Próximo cierre</dt><dd>{deadline(suggested.closeDate,today,false,false)}</dd></div><div><dt>Vencimiento</dt><dd>{deadline(due,today,Boolean(pending),true)}</dd></div></dl>
    <div className="cc-actions"><button onClick={()=>open("purchase",card.id)}>Registrar consumo</button><button onClick={()=>open("payment",card.id,pending?.id)}>Registrar pago</button><button className="cc-text-action" onClick={()=>open("summary",card.id)}>Ver resumen</button></div>
    </div>
  </article>;
}
function MobileDeck({data,open}:{data:CardsViewData;open:Open}){
  const [index,setIndex]=useState(0);
  const i=Math.max(0,Math.min(index,data.cards.length-1));const card=data.cards[i];
  const ref=useRef<HTMLDivElement>(null);
  const origin=useRef<{x:number;y:number;id:number;axis:"x"|"y"|null}|null>(null);
  const direction=useRef(0);
  const follow=useRef<((value:number)=>void)|null>(null);
  const face=()=>ref.current?.querySelector<HTMLElement>(".cc-physical");
  function move(step:number){
    if(data.cards.length<=1)return;
    direction.current=step;setIndex((i+step+data.cards.length)%data.cards.length);
  }
  function begin(e:PointerEvent<HTMLDivElement>){
    if(data.cards.length<2||!e.isPrimary||e.button!==0||(e.target as HTMLElement).closest("button,a,input,select"))return;
    const target=face();
    if(!target)return;
    origin.current={x:e.clientX,y:e.clientY,id:e.pointerId,axis:null};
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if(!reduced){gsap.killTweensOf(target);gsap.set(target,{clearProps:"opacity"});follow.current=gsap.quickTo(target,"x",{duration:.14,ease:"power2.out"});}
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function drag(e:PointerEvent<HTMLDivElement>){
    const o=origin.current;
    if(!o||o.id!==e.pointerId)return;
    const dx=e.clientX-o.x,dy=e.clientY-o.y;
    if(!o.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8)o.axis=Math.abs(dx)>Math.abs(dy)*1.25?"x":"y";
    if(o.axis!=="x")return;
    const width=face()?.offsetWidth??180;
    follow.current?.(Math.max(-width*.56,Math.min(width*.56,dx*.88)));
  }
  function end(e:PointerEvent<HTMLDivElement>,cancelled=false){
    const o=origin.current;
    if(!o||o.id!==e.pointerId)return;
    origin.current=null;follow.current=null;
    const dx=e.clientX-o.x,dy=e.clientY-o.y,target=face();
    if(target)gsap.killTweensOf(target);
    if(!cancelled&&o.axis!=="y"&&Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy)*1.45){move(dx<0?1:-1);return;}
    if(target&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      gsap.to(target,{x:0,duration:.25,ease:"power3.out",clearProps:"transform"});
  }
  useLayoutEffect(()=>{
    const target=ref.current?.querySelector<HTMLElement>(".cc-physical");
    if(!target||!direction.current)return;
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){gsap.set(target,{clearProps:"transform,opacity"});return;}
    const tween=gsap.fromTo(target,{x:0,xPercent:direction.current*19,opacity:.82},{x:0,xPercent:0,opacity:1,duration:.30,ease:"power3.out",clearProps:"transform,opacity"});
    return ()=>{tween.kill();};
  },[i]);
  if(!card)return null;
  return <div className="cc-mobile" role="region" aria-roledescription="carrusel" aria-label="Tus tarjetas de crédito" tabIndex={data.cards.length>1?0:undefined}
    onKeyDown={e=>{if(e.target!==e.currentTarget||data.cards.length<2)return;if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();move(e.key==="ArrowRight"?1:-1);}}}>
    <div className="cc-stack" data-many={data.cards.length>1} onPointerDown={begin} onPointerMove={drag} onPointerUp={end} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}>
      {data.cards.length>1&&<div aria-hidden="true" className="cc-peek" data-network={data.cards[(i+1)%data.cards.length].network}/>}
      <div ref={ref}><Plastic mobile card={card} statements={data.statements.filter(s=>s.accountId===card.id)} today={data.today} open={open}/></div>
    </div>
    {data.cards.length>1&&<><p className="cc-counter" aria-live="polite" aria-atomic="true">Tarjeta {i+1} de {data.cards.length} · Deslizá</p><div className="sr-only"><button onClick={()=>move(-1)}>Tarjeta anterior</button><button onClick={()=>move(1)}>Tarjeta siguiente</button></div></>}
  </div>;
}
export function CardsDashboard({data,onAction}:{data:CardsViewData;onAction:CardSubmit}){
  const [unit,setUnit]=useState<Unit>(data.currency),[dialog,setDialog]=useState<DialogState|null>(null),[visible,setVisible]=useState(12),[notice,setNotice]=useState("");
  const trigger=useRef<HTMLElement|null>(null);
  const open:Open=(op,cardId,statementId,paymentId)=>{if(!dialog)trigger.current=document.activeElement as HTMLElement;setDialog({op,cardId,statementId,paymentId,key:crypto.randomUUID()});};
  function dismiss(message?:string){setDialog(null);if(message)setNotice(message);requestAnimationFrame(()=>trigger.current?.isConnected&&trigger.current.focus());}
  useEffect(()=>{if(!notice)return;const id=setTimeout(()=>setNotice(""),6500);return()=>clearTimeout(id);},[notice]);
  const summary=summarizeCards(data.cards,unit,data.quote&&!data.quote.stale?data.quote.rate:null);
  const native=(field:"debtCents"|"limitCents"|"availableCents")=> (["ARS","USD"] as const).filter(c=>field==="debtCents"?summary.native[c].count>0:summary.native[c].knownLimits>0).map(c=>money(summary.native[c][field],c)).join(" + ")||"Sin datos";
  return <div className="cc-root" aria-label="Tarjetas de crédito"><Link className="cc-back" href="/dashboard">← Inicio</Link>
    <header className="cc-page-head"><div><h1>Tarjetas de crédito</h1><p>{data.cards.length} {data.cards.length===1?"tarjeta registrada":"tarjetas registradas"}</p></div><button className="button-primary" onClick={()=>open("create")}>Agregar tarjeta</button></header>
    <p className={notice?"cc-notice":"sr-only"} role="status">{notice}</p>
    {data.cards.length>0&&<><section className="cc-summary" aria-labelledby="cc-overview"><div className="cc-summary-heading"><h2 id="cc-overview">Resumen de tarjetas</h2><div role="group" aria-label="Moneda del resumen" className="cc-toggle">{(["ARS","USD"] as const).map(c=><button key={c} aria-pressed={unit===c} onClick={()=>setUnit(c)}>{c}</button>)}</div></div>
      <dl className="cc-big"><dt>Deuda total</dt><dd>{summary.debtCents===null?native("debtCents"):money(summary.debtCents,unit)}</dd></dl><dl className="cc-pair"><div><dt>Disponible total</dt><dd className="cc-green">{summary.availableCents===null?native("availableCents"):money(summary.availableCents,unit)}</dd></div><div><dt>Límite total</dt><dd>{summary.limitCents===null?native("limitCents"):money(summary.limitCents,unit)}</dd></div></dl>
      <Bar percent={summary.usedPercent} label="Uso consolidado de límites conocidos"/>
      {summary.partial&&<p className="cc-foot">Parcial · {summary.knownLimits} de {summary.count} tarjetas con límite.</p>}
      {summary.estimated&&data.quote&&<p className="cc-foot">Equivalente estimado · Dólar {data.quote.label} · ARS {Number(data.quote.rate).toLocaleString("es-AR")} por USD · {shortDate(data.quote.date)}</p>}
      {data.cards.some(c=>c.currency!==unit)&&(!data.quote||data.quote.stale)&&<p className="cc-foot">Sin cotización vigente. Los importes sin conversión se muestran por moneda.</p>}
    </section>
    <section aria-label="Tarjetas"><div className="cc-grid">{data.cards.map(c=><Plastic key={c.id} card={c} today={data.today} statements={data.statements.filter(s=>s.accountId===c.id)} open={open}/>)}</div><MobileDeck data={data} open={open}/></section>
    <section className="cc-history" aria-labelledby="cc-history-title"><h2 id="cc-history-title">Movimientos con tarjeta</h2>{data.history.length===0?<p className="cc-foot">Todavía no hay movimientos.</p>:<ul>{data.history.slice(0,visible).map(row=>{const card=data.cards.find(c=>c.id===row.accountId);if(!card)return null;return <li key={row.id}><div><strong>{row.title}</strong><small>{shortDate(row.date)} · {row.kind}</small><small><span className="cc-dot" data-network={card.network}/> {cardLabel(card)}</small></div><b>{money(row.cents,card.currency)}</b></li>;})}</ul>}{visible<data.history.length&&<button className="cc-link" onClick={()=>setVisible(visible+24)}>Ver más movimientos</button>}</section></>}
    {data.cards.length===0&&<div className="cc-empty"><h2>Tus tarjetas, en un solo lugar</h2><p>Agregá tu primera tarjeta para registrar consumos, pagos y resúmenes.</p></div>}
    {data.legacy.length>0&&<section className="cc-legacy"><h2>Cuentas de crédito sin configurar</h2>{data.legacy.map(a=><div key={a.id}><span>{a.name} · {a.currency}</span><button className="cc-link" onClick={()=>open("edit",a.id)}>Configurar</button></div>)}</section>}
    {dialog&&<CardDialog key={dialog.key} data={data} dialog={dialog} open={open} onDismiss={dismiss} onAction={onAction}/>}
  </div>;
}