import { createClient } from "@/lib/supabase-server";
import { fetchAllRows } from "@/lib/fetch-all";
import CustomerPicker from "./CustomerPicker";
import CheckoutForm from "./CheckoutForm";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ appointment?: string; customer_id?: string; error?: string }>;
}) {
  const { appointment: appointmentId, customer_id: selectedCustomerId, error } = await searchParams;
  const supabase = await createClient();

  let appointment: {
    id: string;
    customer_id: string | null;
    service_id: string | null;
    staff_id: string | null;
    start_time: string;
    appointment_services: { service_id: string }[] | null;
  } | null = null;
  if (appointmentId) {
    const { data } = await supabase
      .from("appointments")
      .select("id, customer_id, service_id, staff_id, start_time, appointment_services(service_id)")
      .eq("id", appointmentId)
      .maybeSingle();
    appointment = data;
  }

  const customerId = appointment?.customer_id ?? selectedCustomerId ?? "";

  // 開單日期時間預設：補開以前的預約就用預約時間，其他用現在（台北時間，給 datetime-local 用的格式）
  const toLocal = (d: Date) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .format(d)
      .replace(" ", "T");
  const nowLocal = toLocal(new Date());
  const apptLocal = appointment?.start_time ? toLocal(new Date(appointment.start_time)) : null;
  const defaultOrderAt = apptLocal && apptLocal.slice(0, 10) < nowLocal.slice(0, 10) ? apptLocal : nowLocal;

  const [{ data: services }, { data: staffList }, customersResult, customerResult, vouchersResult, lastRecordResult] =
    await Promise.all([
      supabase.from("services").select("id, name, price, total_sessions").order("name"),
      supabase.from("staff").select("id, name").eq("active", true).order("name"),
      appointment
        ? Promise.resolve({ data: null })
        : fetchAllRows((from, to) =>
            supabase.from("customers").select("id, name, phone").order("name").order("id").range(from, to)
          ).then((data) => ({ data })),
      customerId
        ? supabase.from("customers").select("name, phone").eq("id", customerId).maybeSingle()
        : Promise.resolve({ data: null }),
      customerId
        ? supabase
            .from("vouchers")
            .select("id, service_name, total_sessions, remaining_sessions")
            .eq("customer_id", customerId)
            .eq("status", "active")
            .gt("remaining_sessions", 0)
            .order("purchased_at")
        : Promise.resolve({ data: [] }),
      customerId
        ? supabase
            .from("customer_records")
            .select("visit_date, content")
            .eq("customer_id", customerId)
            .order("visit_date", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [] }),
    ]);

  const lastRecord = lastRecordResult.data?.[0]
    ? { date: lastRecordResult.data[0].visit_date as string, content: lastRecordResult.data[0].content as string }
    : null;

  const customer = customerResult.data;
  const customerLabel = customer ? `${customer.name}（${customer.phone ?? ""}）` : "";

  const initialServiceIds = appointment?.appointment_services?.length
    ? appointment.appointment_services.map((row) => row.service_id)
    : appointment?.service_id
      ? [appointment.service_id]
      : [];

  return (
    <main className="max-w-2xl mx-auto p-4 sm:p-8">
      <h1 className="text-2xl font-bold text-primary-dark mb-6">開單結帳</h1>

      {error && (
        <div className="mb-4 p-4 rounded-xl bg-red-50 text-red-600 text-sm">{decodeURIComponent(error)}</div>
      )}

      {!appointment && (
        <form
          method="GET"
          action="/checkout"
          className="flex flex-col gap-3 mb-5 p-4 border border-primary-light rounded-xl bg-white"
        >
          <label className="block text-sm text-foreground/60">先選客人（會列出他的商品券；現場客可以略過）</label>
          <CustomerPicker
            key={customerId}
            autoSubmit
            customers={customersResult.data ?? []}
            name="customer_id"
            defaultCustomerId={customerId}
            defaultLabel={customerLabel}
          />
          <button
            type="submit"
            className="bg-primary-light text-primary-dark rounded-lg px-4 py-2 hover:bg-primary/30 transition-colors"
          >
            選擇客人
          </button>
        </form>
      )}

      <CheckoutForm
        key={`${appointmentId ?? ""}-${customerId}`}
        services={(services ?? []).map((s) => ({ ...s, name: s.name ?? "", price: s.price ?? 0 }))}
        vouchers={vouchersResult.data ?? []}
        staffList={staffList ?? []}
        appointmentId={appointment?.id ?? ""}
        customerId={customerId}
        customerLabel={customerLabel}
        initialServiceIds={initialServiceIds}
        defaultStaffId={appointment?.staff_id ?? ""}
        lastRecord={lastRecord}
        defaultOrderAt={defaultOrderAt}
      />
    </main>
  );
}
