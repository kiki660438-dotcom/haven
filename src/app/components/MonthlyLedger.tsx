import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase-server";
import { fetchAllRows } from "@/lib/fetch-all";

// "2026-10" 加減幾個月
function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// 每月營業額＋每日帳：營業總覽、營業額總覽兩頁共用。
// 選月份看總營業額／現金／匯款，下面每一天一列，點開看當天每一筆訂單
export default async function MonthlyLedger({
  month,
  currentMonth,
  basePath,
}: {
  month: string;
  currentMonth: string;
  basePath: string;
}) {
  const supabase = await createClient();

  // 每月營業額：選定月份的所有已付款訂單（一頁一頁抓完，訂單多也不會漏）
  const monthOrders = await fetchAllRows((from, to) =>
    supabase
      .from("orders")
      .select("id, total, payment_method, created_at, customer_name, customers(name), order_items(service_name, price, quantity)")
      .eq("status", "paid")
      .gte("created_at", `${month}-01T00:00:00+08:00`)
      .lt("created_at", `${shiftMonth(month, 1)}-01T00:00:00+08:00`)
      .order("created_at")
      .order("id")
      .range(from, to)
  );
  const monthRevenue = monthOrders.reduce((sum, o) => sum + o.total, 0);
  const monthCash = monthOrders
    .filter((o) => o.payment_method === "cash")
    .reduce((sum, o) => sum + o.total, 0);
  const monthTransfer = monthOrders
    .filter((o) => o.payment_method === "transfer")
    .reduce((sum, o) => sum + o.total, 0);
  // 沒記付款方式的（例如舊資料、只扣商品券 $0 的單）
  const monthOther = monthRevenue - monthCash - monthTransfer;
  const [monthY, monthM] = month.split("-").map(Number);

  // 每日帳：把這個月的訂單依台北日期分組，每天的筆數、總額、現金、匯款，點開看當天每一筆
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" });
  const timeFmt = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const weekdayFmt = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", weekday: "short" });
  const dailyMap = new Map<string, typeof monthOrders>();
  for (const o of monthOrders) {
    const k = dayFmt.format(new Date(o.created_at));
    if (!dailyMap.has(k)) dailyMap.set(k, []);
    dailyMap.get(k)!.push(o);
  }
  const daily = [...dailyMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, list]) => ({
      day,
      list,
      total: list.reduce((s, o) => s + o.total, 0),
      cash: list.filter((o) => o.payment_method === "cash").reduce((s, o) => s + o.total, 0),
      transfer: list.filter((o) => o.payment_method === "transfer").reduce((s, o) => s + o.total, 0),
    }));

  return (
    <section className="mb-8 p-5 rounded-xl border border-primary-light bg-white">
        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <h2 className="font-semibold">每月營業額</h2>
          <div className="flex items-center gap-1">
            <Link
              href={`${basePath}?month=${shiftMonth(month, -1)}`}
              aria-label="上個月"
              className="p-2 rounded-lg hover:bg-primary-light text-primary-dark touch-manipulation"
            >
              <ChevronLeft size={18} />
            </Link>
            <form method="GET" action={basePath}>
              <input
                type="month"
                name="month"
                defaultValue={month}
                key={month}
                className="border border-primary-light rounded-lg px-2 py-1.5 text-sm"
              />
              <button type="submit" className="ml-1 text-sm text-primary-dark underline">
                查詢
              </button>
            </form>
            <Link
              href={`${basePath}?month=${shiftMonth(month, 1)}`}
              aria-label="下個月"
              className="p-2 rounded-lg hover:bg-primary-light text-primary-dark touch-manipulation"
            >
              <ChevronRight size={18} />
            </Link>
          </div>
        </div>

        <p className="text-sm text-foreground/60 mb-3">
          {monthY} 年 {monthM} 月・共 {monthOrders.length} 筆已付款訂單
          {month !== currentMonth && (
            <Link href={basePath} className="ml-2 underline text-primary-dark">
              回到本月
            </Link>
          )}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl bg-primary-light/50">
            <p className="text-sm text-foreground/60 mb-1">總營業額</p>
            <p className="text-2xl font-bold text-primary-dark">${monthRevenue.toLocaleString()}</p>
          </div>
          <div className="p-4 rounded-xl bg-primary-light/50">
            <p className="text-sm text-foreground/60 mb-1">現金</p>
            <p className="text-2xl font-bold text-primary-dark">${monthCash.toLocaleString()}</p>
          </div>
          <div className="p-4 rounded-xl bg-primary-light/50">
            <p className="text-sm text-foreground/60 mb-1">匯款</p>
            <p className="text-2xl font-bold text-primary-dark">${monthTransfer.toLocaleString()}</p>
          </div>
        </div>
        {monthOther !== 0 && (
          <p className="text-xs text-foreground/50 mt-3">
            另有 ${monthOther.toLocaleString()} 沒有記錄付款方式（例如舊資料），已算在總營業額裡。
          </p>
        )}

        <h3 className="font-semibold mt-6 mb-2">每日帳</h3>
        {daily.length === 0 && <p className="text-sm text-foreground/50">這個月還沒有已付款的訂單</p>}
        <div className="flex flex-col gap-2">
          {daily.map((d) => (
            <details key={d.day} className="group rounded-lg border border-primary-light">
              <summary className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 cursor-pointer select-none">
                <span className="font-medium">
                  {Number(d.day.slice(5, 7))}/{Number(d.day.slice(8))}（{weekdayFmt.format(new Date(`${d.day}T12:00:00+08:00`)).replace("週", "")}）
                  <span className="text-xs text-foreground/50 ml-2">{d.list.length} 筆</span>
                </span>
                <span className="text-sm">
                  <span className="font-bold text-primary-dark">${d.total.toLocaleString()}</span>
                  <span className="text-foreground/50 ml-2">
                    現金 ${d.cash.toLocaleString()}・匯款 ${d.transfer.toLocaleString()}
                  </span>
                </span>
              </summary>
              <ul className="px-3 pb-3 flex flex-col gap-2">
                {d.list
                  .slice()
                  .sort((a, b) => a.created_at.localeCompare(b.created_at))
                  .map((o) => {
                    const c = Array.isArray(o.customers) ? o.customers[0] : o.customers;
                    return (
                      <li key={o.id} className="text-sm border-t border-primary-light pt-2">
                        <div className="flex justify-between gap-2">
                          <span>
                            {timeFmt.format(new Date(o.created_at))} {c?.name ?? o.customer_name ?? "現場客"}
                          </span>
                          <span className="whitespace-nowrap">
                            ${o.total.toLocaleString()}
                            <span className="text-xs text-foreground/50 ml-1">
                              {o.payment_method === "cash" ? "現金" : o.payment_method === "transfer" ? "匯款" : "未記錄"}
                            </span>
                          </span>
                        </div>
                        <p className="text-xs text-foreground/50">
                          {(o.order_items ?? []).map((it) => `${it.service_name}${it.quantity > 1 ? ` x${it.quantity}` : ""}`).join("、")}
                        </p>
                      </li>
                    );
                  })}
              </ul>
            </details>
          ))}
        </div>
      </section>
  );
}
