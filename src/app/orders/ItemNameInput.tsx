"use client";

import { useState } from "react";

export type ServicePick = { id: string; name: string; price: number };

// 訂單項目名稱：打字就列出名稱含有這些字的服務項目，點一下帶入名稱和價格；
// 也可以直接打一個清單裡沒有的名稱（例如臨時的品項）
export default function ItemNameInput({
  value,
  services,
  className,
  onType,
  onPick,
}: {
  value: string;
  services: ServicePick[];
  className?: string;
  onType: (name: string) => void;
  onPick: (s: ServicePick) => void;
}) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const matches = q ? services.filter((s) => (s.name ?? "").toLowerCase().includes(q)).slice(0, 8) : [];

  return (
    <div className="relative flex-1 min-w-0">
      <input
        value={value}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        // 等點選清單的動作先完成再收起來
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="打字搜尋項目"
        autoComplete="off"
        className={`${className ?? ""} w-full`}
      />
      {open && matches.length > 0 && (
        <div className="absolute z-20 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-lg border border-primary-light bg-white shadow-md">
          {matches.map((s) => (
            <button
              key={s.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick({ ...s, price: s.price ?? 0 });
                setOpen(false);
              }}
              className="block w-full text-left px-3 py-2 text-sm hover:bg-primary-light touch-manipulation"
            >
              {s.name}
              <span className="text-foreground/50 ml-2">${(s.price ?? 0).toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
