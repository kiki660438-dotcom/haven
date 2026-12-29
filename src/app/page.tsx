import Link from "next/link";
import { createClient } from "@/lib/supabase-server";
import { updateAppointmentStatus } from "./appointments/actions";
import {
  LayoutDashboard,
  Users,
  Receipt,
  Scissors,
  CalendarPlus,
  CalendarCheck,
  ShoppingCart,
  ClipboardList,
  Ticket,
  Package,
  Wallet,
  TrendingUp,
  UserCog,
  Coins,
  type LucideIcon,
} from "lucide-react";

const cards: { href: string; title: string; desc: string; icon: LucideIcon }[] = [
  { href: "/dashboard", title: "營業總覽", desc: "今日預約、開單數、營業額一目了然", icon: LayoutDashboard },
  { href: "/customers", title: "客戶資料", desc: "新增與查詢客戶基本資料", icon: Users },
  { href: "/members", title: "會員消費紀錄", desc: "查看每位會員的累計消費與明細", icon: Receipt },
  { href: "/services", title: "服務項目", desc: "管理剪髮、染髮等服務與價格", icon: Scissors },
  { href: "/book", title: "線上預約", desc: "客人選服務、選時段送出預約", icon: CalendarPlus },
  { href: "/appointments", title: "預約管理", desc: "查看與確認所有預約", icon: CalendarCheck },
  { href: "/checkout", title: "開單結帳", desc: "到店開單、選服務、結帳", icon: ShoppingCart },
  { href: "/orders", title: "訂單紀錄", desc: "查看歷史消費紀錄", icon: ClipboardList },
  { href: "/vouchers", title: "商品券", desc: "查詢客戶的商品券堂數與狀態", icon: Ticket },
  { href: "/purchases", title: "進貨紀錄", desc: "記錄商品進貨與庫存", icon: Package },
  { href: "/expenses", title: "固定支出", desc: "房租、水電、稅金等固定支出紀錄", icon: Wallet },
  { href: "/revenue", title: "營業額總覽", desc: "營業額統計與服務項目排行", icon: TrendingUp },
  { href: "/staff", title: "員工資料", desc: "管理員工名單與抽成%數", icon: UserCog },
  { href: "/payroll", title: "業績薪資", desc: "依業績試算每位員工的抽成薪資", icon: Coins },
];

// 昨天這個時間以後的預約（剛過去一點的也還看得到）
function sinceYesterday() {
  return new Date(Date.now() - 86_400_000).toISOString();
}

const whenFmt = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export default async function Home() {
  // 一打開系統就看到還沒確認的預約（客人線上送出的），可以直接在這裡確認
  const supabase = await createClient();
  const { data: pending } = await supabase
    .from("appointments")
    .select(
      "id, start_time, party_size, note, customers(name, phone), services(name), appointment_services(services(name))"
    )
    .eq("status", "pending")
    .gte("start_time", sinceYesterday())
    .order("start_time", { ascending: true })
    .limit(30);
  const first = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v);

  return (
    <main className="max-w-5xl mx-auto p-8">
      <h1 className="text-3xl font-bold text-primary-dark mb-2">歡迎回來</h1>
      <p className="text-foreground/70 mb-6">選擇一個功能開始</p>

      {pending && pending.length > 0 && (
        <section className="mb-8 p-4 rounded-xl border-2 border-amber-300 bg-amber-50">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-amber-800">待確認的預約（{pending.length}）</h2>
            <Link href="/appointments?filter=pending" className="text-sm underline text-amber-800">
              到預約管理處理
            </Link>
          </div>
          <div className="flex flex-col gap-2">
            {pending.map((a) => {
              const c = first(a.customers);
              const linked = (a.appointment_services ?? [])
                .map((row) => first(row.services)?.name)
                .filter(Boolean);
              const services = linked.length > 0 ? linked : [first(a.services)?.name].filter(Boolean);
              return (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-white">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {whenFmt.format(new Date(a.start_time))}　{c?.name}
                      {(a.party_size ?? 1) > 1 && <span className="ml-1 text-xs text-orange-700">（{a.party_size} 位）</span>}
                      <span className="ml-2 text-xs text-foreground/50">{c?.phone}</span>
                    </p>
                    <p className="text-sm text-foreground/60">{services.join("、")}</p>
                    {a.note && <p className="text-xs text-foreground/50">備註：{a.note}</p>}
                  </div>
                  <form action={updateAppointmentStatus.bind(null, a.id, "confirmed", "/")}>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-primary-dark text-white text-sm touch-manipulation"
                    >
                      確認
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        </section>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.href}
              href={c.href}
              className="flex items-start gap-3 p-5 rounded-xl border border-primary-light bg-white hover:border-primary hover:shadow-md transition-all"
            >
              <span className="shrink-0 flex items-center justify-center w-10 h-10 rounded-full bg-primary-light text-primary-dark">
                <Icon size={20} strokeWidth={2} />
              </span>
              <span>
                <h2 className="font-semibold text-lg mb-1">{c.title}</h2>
                <p className="text-sm text-foreground/60">{c.desc}</p>
              </span>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
