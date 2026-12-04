"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default function DatePicker({
  name,
  min,
  max,
  closed,
  full = [],
  defaultValue,
  autoSubmit = false,
}: {
  name: string;
  min: string;
  max: string;
  closed: string[];
  // 已經約滿的日期：灰色、不能點
  full?: string[];
  defaultValue?: string;
  // 點日期就直接送出表單（有勾服務才送），客人不用再按「查詢」
  autoSubmit?: boolean;
}) {
  const closedSet = new Set(closed);
  const fullSet = new Set(full);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (d: string) => {
    setSelected(d);
    const input = inputRef.current;
    const form = input?.form;
    if (!autoSubmit || !input || !form) return;
    const hasService = !!form.querySelector('input[name="service_id"]:checked');
    if (!hasService) return;
    input.value = d;
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.submit();
  };
  const initial = defaultValue && defaultValue >= min && defaultValue <= max ? defaultValue : "";
  const [selected, setSelected] = useState(initial);
  const [month, setMonth] = useState((initial || min).slice(0, 7));

  const [y, m] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`),
  ];

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        name={name}
        value={selected}
        onChange={() => {}}
        required
        autoComplete="off"
        inputMode="none"
        placeholder="請從下方月曆選擇日期"
        className="border border-primary-light rounded-lg px-3 py-2 text-sm bg-white focus:outline-none"
      />

      <div className="border border-primary-light rounded-xl p-3 bg-white">
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            disabled={month <= min.slice(0, 7)}
            aria-label="上個月"
            className="p-2 rounded-lg hover:bg-primary-light disabled:opacity-25 touch-manipulation"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="font-medium text-primary-dark">
            {y} 年 {m} 月
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={month >= max.slice(0, 7)}
            aria-label="下個月"
            className="p-2 rounded-lg hover:bg-primary-light disabled:opacity-25 touch-manipulation"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-xs text-foreground/50 mb-1">
          {WEEKDAYS.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <div key={`b${i}`} />;
            const day = Number(d.slice(8));
            const isClosed = closedSet.has(d);
            const isFull = !isClosed && fullSet.has(d);
            const outOfRange = d < min || d > max;
            const isSelected = d === selected && !isFull;

            let style = "text-foreground hover:bg-primary-light";
            if (outOfRange) style = "text-foreground/25";
            else if (isClosed) style = "bg-red-50 text-red-400";
            else if (isFull) style = "bg-gray-100 text-foreground/35";
            if (isSelected) style = "bg-primary-dark text-white";

            return (
              <button
                key={d}
                type="button"
                disabled={outOfRange || isClosed || isFull}
                onClick={() => pick(d)}
                aria-label={`${d}${isClosed ? " 公休" : isFull ? " 已約滿" : ""}`}
                className={`h-11 rounded-lg text-sm flex flex-col items-center justify-center leading-tight touch-manipulation ${style}`}
              >
                <span>{day}</span>
                {isClosed && !outOfRange && <span className="text-[10px]">休</span>}
                {isFull && !outOfRange && <span className="text-[10px]">滿</span>}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-foreground/50 mt-3">
          紅底「休」是公休日，灰底「滿」是已經約滿，都無法預約；淡色日期尚未開放。
        </p>
      </div>
    </div>
  );
}
