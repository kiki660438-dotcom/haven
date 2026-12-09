import { createClient } from "@/lib/supabase-server";
import MonthlyLedger from "../components/MonthlyLedger";
import { paymentSplit } from "@/lib/payment";

function monthStartTaipei() {
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
  }).format(new Date());
  const monthStr = dateStr.slice(0, 7);
  return `${monthStr}-01T00:00:00+08:00`;
}

async function fetchAllOrders(supabase: Awaited<ReturnType<typeof createClient>>) {
  const pageSize = 1000;
  let from = 0;
  const all: {
    total: number;
    status: string;
    payment_method: string | null;
    cash_amount: number | null;
    transfer_amount: number | null;
    created_at: string;
    order_items: { service_name: string; price: number; quantity: number; unit_cost: number | null }[];
  }[] = [];

  while (true) {
    const { data, error } = await supabase
      .from("orders")
      .select(
        "total, status, payment_method, cash_amount, transfer_amount, created_at, order_items(service_name, price, quantity, unit_cost)"
      )
      .range(from, from + pageSize - 1);

    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return all;
}

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const currentMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date()).slice(0, 7);
  const { month: monthParam } = await searchParams;
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth;
  const monthStart = monthStartTaipei();

  const supabase = await createClient();
  const orders = await fetchAllOrders(supabase);

  const paidOrders = orders.filter((o) => o.status === "paid");
  const unpaidOrders = orders.filter((o) => o.status !== "paid");

  const totalRevenue = paidOrders.reduce((sum, o) => sum + o.total, 0);
  const outstanding = unpaidOrders.reduce((sum, o) => sum + o.total, 0);
  const monthRevenue = paidOrders
    .filter((o) => o.created_at >= monthStart)
    .reduce((sum, o) => sum + o.total, 0);

  const orderCost = (o: (typeof paidOrders)[number]) =>
    (o.order_items ?? []).reduce((sum, it) => sum + (it.unit_cost ?? 0) * it.quantity, 0);
  const totalCost = paidOrders.reduce((sum, o) => sum + orderCost(o), 0);
  const grossProfit = totalRevenue - totalCost;

  const cashRevenue = paidOrders.reduce((sum, o) => sum + paymentSplit(o).cash, 0);
  const transferRevenue = paidOrders.reduce((sum, o) => sum + paymentSplit(o).transfer, 0);

  const byService = new Map<string, number>();
  for (const o of paidOrders) {
    for (const item of o.order_items ?? []) {
      byService.set(
        item.service_name,
        (byService.get(item.service_name) ?? 0) + item.price * item.quantity
      );
    }
  }
  const serviceRanking = Array.from(byService.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const maxServiceRevenue = serviceRanking[0]?.[1] ?? 1;

  return (
    <main className="max-w-4xl mx-auto p-8">
      <h1 className="text-2xl font-bold text-primary-dark mb-6">營業額總覽</h1>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
        <div className="p-5 rounded-xl border border-primary-light bg-white">
          <p className="text-sm text-foreground/60 mb-1">累計總營業額</p>
          <p className="text-2xl font-bold text-primary-dark">${totalRevenue}</p>
        </div>
        <div className="p-5 rounded-xl border border-primary-light bg-white">
          <p className="text-sm text-foreground/60 mb-1">本月營業額</p>
          <p className="text-2xl font-bold text-primary-dark">${monthRevenue}</p>
        </div>
        <div className="p-5 rounded-xl border border-primary-light bg-white">
          <p className="text-sm text-foreground/60 mb-1">未收款金額</p>
          <p className="text-2xl font-bold text-primary-dark">${outstanding}</p>
        </div>
      </div>

      {totalCost > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div className="p-5 rounded-xl border border-primary-light bg-white">
            <p className="text-sm text-foreground/60 mb-1">累計材料成本</p>
            <p className="text-xl font-bold text-red-500">${totalCost.toFixed(0)}</p>
          </div>
          <div className="p-5 rounded-xl border border-primary-light bg-white">
            <p className="text-sm text-foreground/60 mb-1">毛利（營業額－材料成本）</p>
            <p className="text-xl font-bold text-primary-dark">${grossProfit.toFixed(0)}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <div className="p-5 rounded-xl border border-primary-light bg-white">
          <p className="text-sm text-foreground/60 mb-1">現金收入</p>
          <p className="text-xl font-bold text-primary-dark">${cashRevenue}</p>
        </div>
        <div className="p-5 rounded-xl border border-primary-light bg-white">
          <p className="text-sm text-foreground/60 mb-1">匯款收入</p>
          <p className="text-xl font-bold text-primary-dark">${transferRevenue}</p>
        </div>
      </div>

      <MonthlyLedger month={month} currentMonth={currentMonth} basePath="/revenue" />

      <h2 className="font-semibold mb-3">服務項目營業額排行</h2>
      <div className="flex flex-col gap-2">
        {serviceRanking.map(([name, revenue]) => (
          <div key={name} className="flex items-center gap-3">
            <span className="w-24 text-sm text-foreground/70 shrink-0">{name}</span>
            <div className="flex-1 bg-primary-light rounded-full h-5 overflow-hidden">
              <div
                className="bg-primary-dark h-full rounded-full"
                style={{ width: `${(revenue / maxServiceRevenue) * 100}%` }}
              />
            </div>
            <span className="w-20 text-sm text-right shrink-0">${revenue}</span>
          </div>
        ))}
        {serviceRanking.length === 0 && (
          <p className="text-center text-foreground/50 py-6">還沒有已付款的訂單資料</p>
        )}
      </div>
    </main>
  );
}
