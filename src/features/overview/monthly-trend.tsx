"use client";

import { useId, useRef, useState } from "react";
import { decimalToCents, formatMoney } from "@/lib/money";
import type { listBalanceMovements } from "@/features/movements/transactions/transactions";

type DayEntry = {
  day: number;
  income: bigint;
  expense: bigint;
  delta: bigint;
  count: number;
  cumulative: bigint;
};

function signedMoney(cents: bigint, currency: string) {
  return `${cents > 0n ? "+" : ""}${formatMoney(cents, currency)}`;
}

export function MonthlyTrend({ movements, currency, month, now }: {
  movements: Awaited<ReturnType<typeof listBalanceMovements>>;
  currency: string;
  now: Date;
  month: { from: string; to: string; label: string };
}) {
  const fillId = useId();
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const lastPointerType = useRef<string>("mouse");

  const start = Date.parse(month.from);
  const end = Date.parse(month.to);
  const dayMs = 86_400_000;
  const totalDays = Math.max(1, Math.round((end - start) / dayMs));

  const dailyIncome = Array<bigint>(totalDays).fill(0n);
  const dailyExpense = Array<bigint>(totalDays).fill(0n);
  const dailyCount = Array<number>(totalDays).fill(0);

  const nowTime = now instanceof Date ? now.getTime() : Date.parse(String(now));
  let plottedDays = nowTime < start
    ? 0
    : nowTime >= end
      ? totalDays
      : Math.min(totalDays, Math.floor((nowTime - start) / dayMs) + 1);

  let hasActivity = false;

  for (const movement of movements) {
    if (movement.currency_code !== currency || movement.kind === "transfer") continue;
    const time = Date.parse(movement.occurred_at);
    if (!(time >= start && time < end)) continue;
    const index = Math.floor((time - start) / dayMs);
    if (index < 0 || index >= totalDays) continue;
    const amount = decimalToCents(movement.amount);
    if (movement.kind === "income") {
      dailyIncome[index] += amount;
    } else {
      dailyExpense[index] += amount;
    }
    dailyCount[index] += 1;
    plottedDays = Math.max(plottedDays, index + 1);
    hasActivity = true;
  }

  if (!hasActivity || plottedDays === 0) return null;

  const entries: DayEntry[] = [];
  let running = 0n;
  for (let i = 0; i < plottedDays; i++) {
    const delta = dailyIncome[i] - dailyExpense[i];
    running += delta;
    entries.push({
      day: i + 1,
      income: dailyIncome[i],
      expense: dailyExpense[i],
      delta,
      count: dailyCount[i],
      cumulative: running,
    });
  }

  let min = 0n;
  let max = 0n;
  for (const entry of entries) {
    if (entry.cumulative < min) min = entry.cumulative;
    if (entry.cumulative > max) max = entry.cumulative;
  }

  const width = 360;
  const height = 92;
  const padX = 10;
  const padTop = 10;
  const padBottom = 10;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const xForDay = (dayNumber: number) =>
    totalDays <= 1 ? padX : padX + ((dayNumber - 1) / (totalDays - 1)) * innerW;

  const yForValue = (value: bigint) =>
    max === min
      ? padTop + innerH / 2
      : padTop + innerH - (Number(value - min) / Number(max - min)) * innerH;

  const points = entries
    .map((entry) => `${xForDay(entry.day)},${yForValue(entry.cumulative)}`)
    .join(" ");

  const firstX = xForDay(1);
  const lastX = xForDay(plottedDays);
  const bottomY = padTop + innerH;
  const zeroY = yForValue(0n);

  const ticks = [1, 8, 15, 22, totalDays];
  const selected = activeDay !== null ? entries.find((e) => e.day === activeDay) ?? null : null;
  const stepWidth = totalDays > 1 ? innerW / (totalDays - 1) : innerW;

  return (
    <figure
      className="monthly-trend"
      onPointerLeave={event => {
        if (event.pointerType === "mouse") setActiveDay(null);
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Movimientos diarios de ${month.label}, mínimo acumulado ${formatMoney(min, currency)}, máximo acumulado ${formatMoney(max, currency)}`}
        onPointerLeave={event => {
          if (event.pointerType === "mouse") setActiveDay(null);
        }}
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#38bdf8" stopOpacity=".45" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity=".04" />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="rgb(255 255 255 / 0.36)"
          strokeDasharray="3 4"
          strokeWidth="1.15"
        />

        {plottedDays > 1 && (
          <polygon
            points={`${firstX},${bottomY} ${points} ${lastX},${bottomY}`}
            fill={"url(#" + fillId + ")"}
          />
        )}

        {plottedDays > 1 && (
          <polyline
            points={points}
            stroke="#a5f3fc"
            strokeWidth="2.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {selected && (
          <>
            <line
              x1={xForDay(selected.day)}
              y1={padTop - 4}
              x2={xForDay(selected.day)}
              y2={bottomY + 4}
              stroke="rgb(255 255 255 / 0.55)"
              strokeDasharray="2 3"
              strokeWidth="1.2"
            />
            <circle
              cx={xForDay(selected.day)}
              cy={yForValue(selected.cumulative)}
              r={7}
              fill="rgb(165 243 252 / 0.28)"
              pointerEvents="none"
            />
            <circle
              cx={xForDay(selected.day)}
              cy={yForValue(selected.cumulative)}
              r={3.5}
              fill="#ecfeff"
              stroke="#0ea5e9"
              strokeWidth="1.5"
              pointerEvents="none"
            />
          </>
        )}

        {entries.map((entry) => {
          const x = xForDay(entry.day);
          const isSelected = activeDay === entry.day;
          const hasMovements = entry.count > 0;

          return (
            <rect
              key={entry.day}
              x={Math.max(0, x - stepWidth / 2)}
              y={0}
              width={Math.max(stepWidth, 10)}
              height={height}
              fill="transparent"
              className="monthly-trend-hit"
              tabIndex={hasMovements ? 0 : undefined}
              role={hasMovements ? "button" : undefined}
              aria-label={
                hasMovements
                  ? `Día ${entry.day}: ${entry.count} ${entry.count === 1 ? "movimiento" : "movimientos"}, neto ${signedMoney(entry.delta, currency)}, acumulado ${signedMoney(entry.cumulative, currency)}`
                  : undefined
              }
              onPointerDown={event => {
                lastPointerType.current = event.pointerType;
                if (event.pointerType === "mouse") event.preventDefault();
              }}
              onPointerEnter={event => {
                lastPointerType.current = event.pointerType;
                if (event.pointerType === "mouse") setActiveDay(entry.day);
              }}
              onPointerLeave={event => {
                if (event.pointerType === "mouse") {
                  setActiveDay(current => (current === entry.day ? null : current));
                }
              }}
              onClick={() => {
                if (lastPointerType.current !== "mouse") {
                  setActiveDay(isSelected ? null : entry.day);
                }
              }}
              onFocus={event => {
                if (event.currentTarget.matches(":focus-visible")) {
                  setActiveDay(entry.day);
                }
              }}
              onBlur={() => setActiveDay(current => (current === entry.day ? null : current))}
              onKeyDown={(event) => {
                if (event.key === "Escape") setActiveDay(null);
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setActiveDay(entry.day);
                }
              }}
            />
          );
        })}
      </svg>

      <div className="monthly-trend-axis" aria-hidden="true">
        {ticks.map((dayNumber) => (
          <span
            key={dayNumber}
            style={{ left: `${((dayNumber - 1) / Math.max(1, totalDays - 1)) * 100}%` }}
            data-active={activeDay === dayNumber ? "true" : undefined}
          >
            {dayNumber}
          </span>
        ))}
      </div>

      <figcaption className="monthly-trend-caption">
        {selected ? (
          selected.count > 0 ? (
            <>
              <span className="monthly-trend-day">Día {selected.day}</span>
              {" · "}
              {selected.count} {selected.count === 1 ? "mov." : "movs."}
              {" · "}
              <span className="monthly-trend-value tabular-nums">
                {signedMoney(selected.delta, currency)}
              </span>
              {" · "}
              <span className="tabular-nums">
                Acum. {signedMoney(selected.cumulative, currency)}
              </span>
            </>
          ) : (
            <>
              <span className="monthly-trend-day">Día {selected.day}</span>
              {" · Sin movimientos · "}
              <span className="tabular-nums">
                Acum. {signedMoney(selected.cumulative, currency)}
              </span>
            </>
          )
        ) : (
          <>
            Movimientos por día · {month.label}
          </>
        )}
      </figcaption>
    </figure>
  );
}
