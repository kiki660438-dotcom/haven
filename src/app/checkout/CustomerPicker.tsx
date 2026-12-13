"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Customer = { id: string; name: string; phone: string | null };

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

export default function CustomerPicker({
  customers,
  name,
  defaultCustomerId,
  defaultLabel,
  autoSubmit = false,
}: {
  customers: Customer[];
  name: string;
  defaultCustomerId?: string;
  defaultLabel?: string;
  // 選好（或清除）客人後直接送出所在的表單。不然選完還要再按「選擇客人」才算數，
  // 常常忘了按，後面的步驟就會以為沒選客人
  autoSubmit?: boolean;
}) {
  const [query, setQuery] = useState(defaultLabel ?? "");
  const [selectedId, setSelectedId] = useState(defaultCustomerId ?? "");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);

  const submitWith = (id: string) => {
    const input = hiddenRef.current;
    const form = input?.form;
    if (!autoSubmit || !input || !form) return;
    input.value = id;
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.submit();
  };

  // 搜尋時不管空白、全形半形、大小寫，電話也不管有沒有打「-」；
  // 名字開頭就符合的排前面，最多列 20 位（原本只列 8 位，常見的字會找不到要的人）
  const matches = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    const qDigits = query.replace(/[^0-9]/g, "");
    const scored: { c: Customer; score: number }[] = [];
    for (const c of customers) {
      const name = normalize(c.name ?? "");
      const phone = (c.phone ?? "").replace(/[^0-9]/g, "");
      if (name.startsWith(q)) scored.push({ c, score: 0 });
      else if (name.includes(q)) scored.push({ c, score: 1 });
      else if (qDigits.length >= 3 && phone.includes(qDigits)) scored.push({ c, score: 2 });
    }
    return scored.sort((a, b) => a.score - b.score).slice(0, 20).map((x) => x.c);
  }, [query, customers]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <input ref={hiddenRef} type="hidden" name={name} value={selectedId} />
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelectedId("");
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="輸入姓名或電話搜尋（不選則為現場客）"
        className="w-full border border-primary-light rounded-lg px-3 py-2 focus:outline-none focus:border-primary"
      />
      {open && matches.length > 0 && (
        <div className="absolute z-10 mt-1 w-full max-h-64 overflow-y-auto border border-primary-light rounded-lg bg-white shadow-md">
          {matches.map((c) => (
            <button
              type="button"
              key={c.id}
              onClick={() => {
                setSelectedId(c.id);
                setQuery(`${c.name}（${c.phone ?? ""}）`);
                setOpen(false);
                submitWith(c.id);
              }}
              className="block w-full text-left px-3 py-2 text-sm hover:bg-primary-light"
            >
              {c.name}
              <span className="text-foreground/50"> {c.phone}</span>
            </button>
          ))}
        </div>
      )}
      {selectedId && (
        <p className="text-xs text-primary-dark mt-1">
          已選擇會員
          <button
            type="button"
            onClick={() => {
              setSelectedId("");
              setQuery("");
              submitWith("");
            }}
            className="ml-2 underline text-foreground/50"
          >
            清除改為現場客
          </button>
        </p>
      )}
    </div>
  );
}
