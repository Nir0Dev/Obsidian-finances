"use client";

import { useId, useRef, useState } from "react";
import { formatMoney } from "@/lib/money";
import type { PatrimonySummary } from "@/features/accounts/patrimony";

const colors = ["#c084fc", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#22d3ee", "#fb923c", "#a3e635"];
const percentage = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

export function PatrimonyChart({ summary, caption = "Saldos positivos", centerAmount, legendLabel, showCenterSign = true, emptyMessage = "Sin saldos positivos para graficar.", sliceColors = colors, legendGroups }: {
  summary: PatrimonySummary;
  caption?: string;
  centerAmount?: bigint;
  showCenterSign?: boolean;
  legendLabel?: string;
  emptyMessage?: string;
  sliceColors?: string[];
  legendGroups?: { label: string; ids: string[] }[];
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const lastPointerType = useRef<string>("mouse");
  const legendRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const tooltipId = useId();
  const active = summary.slices.find(slice => slice.id === activeId);
  const total = summary.slices.reduce((sum, slice) => sum + slice.balance, 0n);

  function revealInLegend(id: string) {
    const container = legendRef.current;
    const item = itemRefs.current.get(id);
    if (!container || !item || container.scrollHeight <= container.clientHeight) return;
    const containerRect = container.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (itemRect.top < containerRect.top) {
      container.scrollBy({
        top: itemRect.top - containerRect.top - 6,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    } else if (itemRect.bottom > containerRect.bottom) {
      container.scrollBy({
        top: itemRect.bottom - containerRect.bottom + 6,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }
  }

  return (
    <section
      aria-label={`Distribución en ${summary.currency}`}
      className="min-w-0"
      onPointerLeave={event => {
        if (event.pointerType === "mouse") setActiveId(null);
      }}
    >
      {summary.slices.length > 0 ? (
        <div className="patrimony-chart-content">
          <div
            className="patrimony-chart-ring"
            onPointerLeave={event => {
              if (event.pointerType === "mouse") setActiveId(null);
            }}
          >
            <svg
              viewBox="0 0 220 220"
              role="group"
              aria-label={`${legendLabel ?? "Distribución de saldos positivos"} en ${summary.currency}`}
              onPointerLeave={event => {
                if (event.pointerType === "mouse") setActiveId(null);
              }}
            >
              <circle cx="110" cy="110" r="86" fill="none" stroke="var(--raised)" strokeWidth="34" />
              {summary.slices.map((slice, index) => {
                const share = slice.endBp - slice.startBp;
                if (share === 0) return null;
                const startAngle = slice.startBp / 10000 * Math.PI * 2 - Math.PI / 2;
                const endAngle = slice.endBp / 10000 * Math.PI * 2 - Math.PI / 2;
                const middleAngle = (startAngle + endAngle) / 2;
                const startX = 110 + 86 * Math.cos(startAngle);
                const startY = 110 + 86 * Math.sin(startAngle);
                const middleX = 110 + 86 * Math.cos(middleAngle);
                const middleY = 110 + 86 * Math.sin(middleAngle);
                const endX = 110 + 86 * Math.cos(endAngle);
                const endY = 110 + 86 * Math.sin(endAngle);
                const label = `${slice.name}, ${percentage.format(share / 100)} %, ${formatMoney(slice.balance, summary.currency)}`;

                return (
                  <g
                    key={slice.id}
                    className="patrimony-chart-segment"
                    style={{ color: sliceColors[index % sliceColors.length] }}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    aria-describedby={activeId === slice.id ? tooltipId : undefined}
                    data-active={activeId === slice.id}
                    onPointerDown={event => {
                      lastPointerType.current = event.pointerType;
                      if (event.pointerType === "mouse") event.preventDefault();
                    }}
                    onPointerEnter={event => {
                      lastPointerType.current = event.pointerType;
                      if (event.pointerType === "mouse") {
                        setActiveId(slice.id);
                        revealInLegend(slice.id);
                      }
                    }}
                    onPointerLeave={event => {
                      if (event.pointerType === "mouse") {
                        setActiveId(current => (current === slice.id ? null : current));
                      }
                    }}
                    onFocus={event => {
                      if (event.currentTarget.matches(":focus-visible")) {
                        setActiveId(slice.id);
                        revealInLegend(slice.id);
                      }
                    }}
                    onBlur={() => setActiveId(current => (current === slice.id ? null : current))}
                    onClick={() => {
                      if (lastPointerType.current !== "mouse") {
                        setActiveId(current => {
                          const next = current === slice.id ? null : slice.id;
                          if (next) revealInLegend(slice.id);
                          return next;
                        });
                      }
                    }}
                    onKeyDown={event => {
                      if (event.key === "Escape") setActiveId(null);
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setActiveId(slice.id);
                        revealInLegend(slice.id);
                      }
                    }}
                  >
                    <path
                      d={`M ${startX} ${startY} A 86 86 0 0 1 ${middleX} ${middleY} A 86 86 0 0 1 ${endX} ${endY}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="34"
                    />
                    {share >= 600 && (
                      <text x={middleX} y={middleY} textAnchor="middle" dominantBaseline="central" className="patrimony-chart-percentage" aria-hidden="true">
                        {Math.round(share / 100)}%
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            <div className="patrimony-chart-center" data-has-active={active ? "true" : undefined} role={active ? "tooltip" : undefined} id={active ? tooltipId : undefined}>
              <p className="patrimony-chart-caption">{active ? active.name : caption}</p>
              <p
                className="patrimony-chart-amount"
                style={
                  active || centerAmount === undefined || !showCenterSign
                    ? undefined
                    : { color: centerAmount > 0n ? "var(--positive)" : centerAmount < 0n ? "var(--negative)" : "var(--ink)" }
                }
              >
                {!active && showCenterSign && centerAmount !== undefined && centerAmount > 0n ? "+" : ""}
                {formatMoney(active ? active.balance : (centerAmount ?? total), summary.currency)}
              </p>
              {active && <p className="patrimony-chart-share">{percentage.format((active.endBp - active.startBp) / 100)} %</p>}
            </div>
          </div>

          <div
            ref={legendRef}
            className="patrimony-chart-legend"
            onPointerLeave={event => {
              if (event.pointerType === "mouse") setActiveId(null);
            }}
          >
          {(legendGroups ?? [{ label: "", ids: summary.slices.map(slice => slice.id) }]).map(group => (
            <section key={group.label} aria-label={group.label || legendLabel || "Saldos por cuenta"} className="patrimony-legend-group">
              {group.label && <h3 className="mb-2 text-sm font-medium text-[var(--ink)]">{group.label}</h3>}
              {group.label && !summary.slices.some(slice => group.ids.includes(slice.id)) && <p className="py-2 text-sm text-[var(--muted)]">Sin movimientos.</p>}
              <ul>
            {summary.slices.map((slice, index) => group.ids.includes(slice.id) && (
              <li key={slice.id}>
                <button
                  ref={node => {
                    if (node) itemRefs.current.set(slice.id, node);
                    else itemRefs.current.delete(slice.id);
                  }}
                  type="button"
                  className="patrimony-chart-account"
                  data-active={activeId === slice.id}
                  onPointerDown={event => {
                    lastPointerType.current = event.pointerType;
                  }}
                  onPointerEnter={event => {
                    lastPointerType.current = event.pointerType;
                    if (event.pointerType === "mouse") setActiveId(slice.id);
                  }}
                  onPointerLeave={event => {
                    if (event.pointerType === "mouse") {
                      setActiveId(current => (current === slice.id ? null : current));
                    }
                  }}
                  onFocus={event => {
                    if (event.currentTarget.matches(":focus-visible")) {
                      setActiveId(slice.id);
                    }
                  }}
                  onBlur={() => setActiveId(current => (current === slice.id ? null : current))}
                  onClick={() => {
                    if (lastPointerType.current !== "mouse") {
                      setActiveId(current => (current === slice.id ? null : slice.id));
                    }
                  }}
                  onKeyDown={event => {
                    if (event.key === "Escape") setActiveId(null);
                  }}
                >
                  <span aria-hidden="true" className="patrimony-chart-dot" style={{ backgroundColor: sliceColors[index % sliceColors.length] }} />
                  <span className="patrimony-chart-name">{slice.name}</span>
                  <span className="patrimony-chart-account-share">{percentage.format((slice.endBp - slice.startBp) / 100)} %</span>
                  <span className="patrimony-chart-account-amount">{formatMoney(slice.balance, summary.currency)}</span>
                  <span className="share-track" aria-hidden="true">
                    <span style={{ width: (slice.endBp - slice.startBp) / 100 + "%" }} />
                  </span>
                </button>
              </li>
            ))}
              </ul>
            </section>
          ))}
          </div>
        </div>
      ) : (
        <p className="mt-6 rounded-lg bg-[var(--raised)] px-4 py-5 text-sm leading-6 text-[var(--muted)]">{emptyMessage}</p>
      )}

      {summary.negativeCount > 0 && (
        <p className="mt-6 border-t border-[var(--line)] pt-4 text-sm leading-6 text-[var(--muted)]">
          Las cuentas con saldo negativo y los movimientos sin método de pago con saldo negativo reducen el total neto. Los porcentajes representan solo los saldos positivos.
        </p>
      )}
    </section>
  );
}
