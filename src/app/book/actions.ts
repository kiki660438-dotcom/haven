"use server";

import { supabase } from "@/lib/supabase";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { cookies } from "next/headers";
import {
  CUSTOMER_COOKIE,
  CUSTOMER_COOKIE_MAX_AGE,
  signCustomerToken,
} from "@/lib/customer-identity";
import { isNotificationOn, pushLineMessage } from "@/lib/line";
import { fetchAllRows } from "@/lib/fetch-all";
import { normalizePhone } from "@/lib/phone";
import { clampPartySize, earliestBookingDate, monthlyOpenMaxDate, parseMonthlyOpen } from "@/lib/booking-window";

const OPEN_HOUR = 11;
const CLOSE_HOUR = 18;
// 後台代客預約可以排的最早時間（10 點只有店長自己能排，客人預約頁不開放）
const STAFF_OPEN_HOUR = 10;
const SLOT_STEP_MINUTES = 30;

type BusyInterval = { start: number; end: number };
type ServiceDuration = { duration_minutes: number; buffer_minutes: number | null };

// 選多項服務時，用時間最長的那一項來抓時長（不是把每項時間加總）
function combinedDurationBuffer(services: ServiceDuration[]) {
  const duration = services.reduce((max, s) => Math.max(max, s.duration_minutes ?? 60), 0);
  const maxBuffer = services.reduce((max, s) => Math.max(max, s.buffer_minutes ?? 0), 0);
  return { duration, maxBuffer };
}

export async function getServicesDuration(serviceIds: string[]) {
  const { data } = await supabase
    .from("services")
    .select("duration_minutes, buffer_minutes")
    .in("id", serviceIds);
  return combinedDurationBuffer(data ?? []);
}

type LeaveRow = { all_day: boolean; start_time: string | null; end_time: string | null };
type ApptRow = {
  start_time: string;
  buffer_minutes: number | null;
  party_size: number | null;
  services: ServiceDuration | ServiceDuration[] | null;
  appointment_services: { services: ServiceDuration | ServiceDuration[] | null }[] | null;
};

// 一筆請假在某一天擋掉的時間（整天或某個時段）
function leaveInterval(l: LeaveRow, date: string): BusyInterval {
  if (l.all_day || !l.start_time || !l.end_time) {
    return {
      start: new Date(`${date}T00:00:00+08:00`).getTime(),
      end: new Date(`${date}T23:59:59+08:00`).getTime(),
    };
  }
  return {
    start: new Date(`${date}T${l.start_time}+08:00`).getTime(),
    end: new Date(`${date}T${l.end_time}+08:00`).getTime(),
  };
}

// 一筆預約實際佔用的時間＝服務時長（多人 × 人數）＋緩衝時間
function appointmentInterval(a: ApptRow): BusyInterval {
  const linked = (a.appointment_services ?? [])
    .map((row) => (Array.isArray(row.services) ? row.services[0] : row.services))
    .filter((s): s is ServiceDuration => !!s);

  let duration: number;
  let serviceBuffer: number;
  if (linked.length > 0) {
    const combo = combinedDurationBuffer(linked);
    duration = combo.duration;
    serviceBuffer = combo.maxBuffer;
  } else {
    const service = Array.isArray(a.services) ? a.services[0] : a.services;
    duration = service?.duration_minutes ?? 60;
    serviceBuffer = service?.buffer_minutes ?? 0;
  }

  const start = new Date(a.start_time).getTime();
  // 每筆預約可以自己覆寫緩衝時間（在「預約管理」設定），沒設過就用服務項目的預設值
  const buffer = a.buffer_minutes ?? serviceBuffer;
  // 多人同時預約時，設計師要一個一個做，占用時間＝人數 × 服務時長
  const partySize = a.party_size ?? 1;
  return { start, end: start + (duration * partySize + buffer) * 60_000 };
}

// 線上預約：某天每一個可以開始的時段，只要有一位設計師（busyLists 的其中一份）在
// [開始, 開始＋時長] 之間沒有被擋住，就算可以約
function openSlots(date: string, durationMs: number, busyLists: BusyInterval[][]) {
  const dayOpen = new Date(`${date}T${String(OPEN_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();
  const dayClose = new Date(`${date}T${String(CLOSE_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();

  // 最晚可以「開始」的時間是打烊時間本身（例如6點還能接客），不要求服務要在打烊前做完——
  // 只要客人是在打烊前上門，做多久都沒關係
  const slots: string[] = [];
  for (let slotStart = dayOpen; slotStart <= dayClose; slotStart += SLOT_STEP_MINUTES * 60_000) {
    const slotEnd = slotStart + durationMs;
    const freeSomewhere = busyLists.some((busy) => !overlaps(slotStart, slotEnd, busy));
    if (freeSomewhere) {
      const d = new Date(slotStart);
      const hh = String((d.getUTCHours() + 8) % 24).padStart(2, "0");
      const mm = String(d.getUTCMinutes()).padStart(2, "0");
      slots.push(`${hh}:${mm}`);
    }
  }
  return slots;
}

// 請假/排休會擋掉某位設計師（或全門店，staff_id 是 null）在指定日期整天或某個時段的空檔
async function getLeaveIntervals(date: string, staffId?: string | null): Promise<BusyInterval[]> {
  let query = supabase
    .from("staff_leave")
    .select("all_day, start_time, end_time")
    .lte("start_date", date)
    .gte("end_date", date);

  query = staffId ? query.or(`staff_id.eq.${staffId},staff_id.is.null`) : query.is("staff_id", null);

  const { data } = await query;

  return (data ?? []).map((l) => leaveInterval(l, date));
}

// 某個時段一旦被預約走，實際佔用的時間＝服務時長＋緩衝時間，這段期間內都不能再被約
async function getBusyIntervals(
  date: string,
  staffId?: string | null,
  excludeAppointmentId?: string
): Promise<BusyInterval[]> {
  const dayStart = `${date}T00:00:00+08:00`;
  const dayEnd = `${date}T23:59:59+08:00`;

  let query = supabase
    .from("appointments")
    .select(
      "id, start_time, status, staff_id, buffer_minutes, party_size, services(duration_minutes, buffer_minutes), appointment_services(services(duration_minutes, buffer_minutes))"
    )
    .neq("status", "cancelled")
    .gte("start_time", dayStart)
    .lte("start_time", dayEnd);

  if (staffId) {
    query = query.eq("staff_id", staffId);
  }

  const [{ data: appointments }, leaveIntervals] = await Promise.all([
    query,
    getLeaveIntervals(date, staffId),
  ]);

  const appointmentIntervals = (appointments ?? [])
    .filter((a) => a.id !== excludeAppointmentId)
    .map((a) => appointmentInterval(a));

  return [...appointmentIntervals, ...leaveIntervals];
}

function overlaps(startA: number, endA: number, busy: BusyInterval[]) {
  return busy.some((b) => startA < b.end && endA > b.start);
}

export async function getActiveStaffIds(): Promise<string[]> {
  const { data } = await supabase.from("staff").select("id").eq("active", true);
  return data?.map((s) => s.id) ?? [];
}

// 找出在指定時段有空的員工：客人有指定設計師就只看那個人；沒指定就從所有在職員工裡找一個有空的（找不到就退回「全店共用行事曆」判斷，適用還沒建立員工資料的情況）
export async function findAvailableStaff(
  date: string,
  startMs: number,
  endMs: number,
  requestedStaffId?: string | null,
  excludeAppointmentId?: string
): Promise<{ ok: boolean; staffId: string | null }> {
  if (requestedStaffId) {
    const busy = await getBusyIntervals(date, requestedStaffId, excludeAppointmentId);
    return { ok: !overlaps(startMs, endMs, busy), staffId: requestedStaffId };
  }

  const activeStaffIds = await getActiveStaffIds();
  if (activeStaffIds.length === 0) {
    const busy = await getBusyIntervals(date, null, excludeAppointmentId);
    return { ok: !overlaps(startMs, endMs, busy), staffId: null };
  }

  for (const staffId of activeStaffIds) {
    const busy = await getBusyIntervals(date, staffId, excludeAppointmentId);
    if (!overlaps(startMs, endMs, busy)) {
      return { ok: true, staffId };
    }
  }
  return { ok: false, staffId: null };
}

// 客人最多能約到哪一天，優先順序：
// 1) 店主指定的固定日期（booking_open_until）
// 2) 每月固定日開放下個月（booking_monthly_open，例如 "15:20" = 每月 15 號晚上 8 點）
// 3) 從今天起算 N 天（booking_max_advance_days，預設 30）
export async function getMaxAdvanceBookingDate() {
  const { data } = await supabase
    .from("app_settings")
    .select("key, value")
    .in("key", ["booking_open_until", "booking_monthly_open", "booking_max_advance_days"]);
  const get = (k: string) => data?.find((r) => r.key === k)?.value;

  const fixed = get("booking_open_until");
  if (fixed && /^\d{4}-\d{2}-\d{2}$/.test(fixed)) return fixed;

  const monthly = parseMonthlyOpen(get("booking_monthly_open"));
  if (monthly) return monthlyOpenMaxDate(monthly.day, monthly.hour);

  const days = Number(get("booking_max_advance_days")) || 30;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const max = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  return max.toISOString().slice(0, 10);
}

// 從 from 起算半年內「整天都不能預約」的日期：全店公休，或每一位在職設計師都整天請假。
// 預約頁的月曆用它把公休日標紅、不讓客人點到
export async function getClosedDates(from: string): Promise<string[]> {
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = startMs + 180 * 86_400_000;
  const to = new Date(endMs).toISOString().slice(0, 10);

  const [{ data: leaves }, activeStaffIds] = await Promise.all([
    supabase
      .from("staff_leave")
      .select("staff_id, start_date, end_date")
      .eq("all_day", true)
      .lte("start_date", to)
      .gte("end_date", from),
    getActiveStaffIds(),
  ]);

  const coverage = new Map<string, Set<string | null>>();
  for (const l of leaves ?? []) {
    const first = Math.max(Date.parse(`${l.start_date}T00:00:00Z`), startMs);
    const last = Math.min(Date.parse(`${l.end_date}T00:00:00Z`), endMs);
    for (let t = first; t <= last; t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (!coverage.has(d)) coverage.set(d, new Set());
      coverage.get(d)!.add(l.staff_id);
    }
  }

  return [...coverage.entries()]
    .filter(([, who]) => who.has(null) || (activeStaffIds.length > 0 && activeStaffIds.every((id) => who.has(id))))
    .map(([d]) => d)
    .sort();
}

// 全門店整天請假（公休）才回傳資訊，用來在頁面上顯示明確的「公休」訊息；
// 單一設計師或部分時段的請假只會讓時段選項變少，不會顯示這個訊息
export async function getFullDayClosureInfo(date: string) {
  const { data } = await supabase
    .from("staff_leave")
    .select("note")
    .is("staff_id", null)
    .eq("all_day", true)
    .lte("start_date", date)
    .gte("end_date", date)
    .limit(1);
  return data?.[0] ?? null;
}

export async function getAvailableSlots(
  serviceIds: string[],
  date: string,
  staffId?: string,
  partySize = 1
) {
  if (serviceIds.length === 0) return [];
  if (date < earliestBookingDate()) return [];

  // 這三個查詢互不依賴，平行查比一個一個等快很多
  const [closed, { duration, maxBuffer }, activeStaffIds] = await Promise.all([
    getFullDayClosureInfo(date),
    getServicesDuration(serviceIds),
    staffId ? Promise.resolve([]) : getActiveStaffIds(),
  ]);
  if (closed) return [];
  if (duration === 0) return [];

  const durationMs = (duration * clampPartySize(partySize) + maxBuffer) * 60_000;

  let busyLists: BusyInterval[][];
  if (staffId) {
    busyLists = [await getBusyIntervals(date, staffId)];
  } else if (activeStaffIds.length > 0) {
    busyLists = await Promise.all(activeStaffIds.map((id) => getBusyIntervals(date, id)));
  } else {
    busyLists = [await getBusyIntervals(date, null)];
  }

  return openSlots(date, durationMs, busyLists);
}

// 預約頁月曆用：from～to 之間「已經約滿」的日期（任何設計師都排不進去），標成灰色不能點。
// 有選服務就用選的服務算；還沒選就用「最短的那一項服務」算——連最短的都排不進去才算約滿。
// 一次把整段期間的預約和請假抓回來在記憶體算，不用每一天各查一次
export async function getFullyBookedDates(
  from: string,
  to: string,
  serviceIds: string[],
  partySize = 1
): Promise<string[]> {
  if (from > to) return [];

  let durationMin: number;
  if (serviceIds.length > 0) {
    const { duration, maxBuffer } = await getServicesDuration(serviceIds);
    if (duration === 0) return [];
    durationMin = duration * clampPartySize(partySize) + maxBuffer;
  } else {
    const { data: services } = await supabase
      .from("services")
      .select("duration_minutes, buffer_minutes, total_sessions, hide_from_booking");
    const bookable = (services ?? []).filter((s) => !s.total_sessions && !s.hide_from_booking);
    if (bookable.length === 0) return [];
    durationMin = Math.min(...bookable.map((s) => (s.duration_minutes ?? 60) + (s.buffer_minutes ?? 0)));
  }
  const durationMs = durationMin * 60_000;

  const [appointments, { data: leaves }, activeStaffIds] = await Promise.all([
    fetchAllRows((rangeFrom, rangeTo) =>
      supabase
        .from("appointments")
        .select(
          "id, start_time, staff_id, buffer_minutes, party_size, services(duration_minutes, buffer_minutes), appointment_services(services(duration_minutes, buffer_minutes))"
        )
        .neq("status", "cancelled")
        .gte("start_time", `${from}T00:00:00+08:00`)
        .lte("start_time", `${to}T23:59:59+08:00`)
        .order("start_time")
        .order("id")
        .range(rangeFrom, rangeTo)
    ),
    supabase
      .from("staff_leave")
      .select("staff_id, start_date, end_date, all_day, start_time, end_time")
      .lte("start_date", to)
      .gte("end_date", from),
    getActiveStaffIds(),
  ]);

  const dayKey = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date(iso));
  const apptsByDay = new Map<string, typeof appointments>();
  for (const a of appointments) {
    const k = dayKey(a.start_time);
    if (!apptsByDay.has(k)) apptsByDay.set(k, []);
    apptsByDay.get(k)!.push(a);
  }

  const full: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const dayAppts = apptsByDay.get(date) ?? [];
    const dayLeaves = (leaves ?? []).filter((l) => l.start_date <= date && l.end_date >= date);

    // 跟 getBusyIntervals 一樣：每位設計師只看自己的預約＋自己的請假＋全門店請假；
    // 沒有在職設計師時，就看全部預約＋全門店請假
    const staffKeys: (string | null)[] = activeStaffIds.length > 0 ? activeStaffIds : [null];
    const busyLists = staffKeys.map((staffId) => [
      ...dayAppts.filter((a) => (staffId ? a.staff_id === staffId : true)).map((a) => appointmentInterval(a)),
      ...dayLeaves
        .filter((l) => l.staff_id === null || (staffId !== null && l.staff_id === staffId))
        .map((l) => leaveInterval(l, date)),
    ]);

    if (openSlots(date, durationMs, busyLists).length === 0) full.push(date);
  }
  return full;
}

// 後台代客預約給員工自己用的，跟線上預約不一樣：員工可能評估過，知道緩衝時段裡其實可以同時
// 排進別的客人（例如客人在等染劑上色時，順手幫下一位客人剪髮），所以這裡「全部時段都顯示」，
// 只標記哪些已經有預約（busy），不像 getAvailableSlots 那樣直接把它們濾掉
export async function getStaffSlots(serviceIds: string[], date: string, staffId?: string) {
  if (serviceIds.length === 0) return [];

  const { duration, maxBuffer } = await getServicesDuration(serviceIds);
  if (duration === 0) return [];

  const durationMs = (duration + maxBuffer) * 60_000;
  const busy = await getBusyIntervals(date, staffId || null);

  const dayOpen = new Date(`${date}T${String(STAFF_OPEN_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();
  const dayClose = new Date(`${date}T${String(CLOSE_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();

  const slots: { time: string; busy: boolean }[] = [];
  for (let slotStart = dayOpen; slotStart <= dayClose; slotStart += SLOT_STEP_MINUTES * 60_000) {
    const slotEnd = slotStart + durationMs;
    const d = new Date(slotStart);
    const hh = String((d.getUTCHours() + 8) % 24).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    slots.push({ time: `${hh}:${mm}`, busy: overlaps(slotStart, slotEnd, busy) });
  }

  return slots;
}

export async function verifyPhone(formData: FormData) {
  const name = (formData.get("name") as string)?.trim();
  // 一定要是電話號碼（台灣 09 開頭 10 碼，或 +國碼 的外國號碼）；亂打的字（例如把名字打在電話欄）不能過
  const phone = normalizePhone((formData.get("phone") as string) ?? "");
  const birthday = (formData.get("birthday") as string) || null;
  const gender = (formData.get("gender") as string) || null;
  const service_id = (formData.get("service_id") as string) || "";
  const date = (formData.get("date") as string) || "";
  const returnTo = (formData.get("return_to") as string) || `/book?service_id=${service_id}&date=${date}`;

  if (!name) {
    redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}error=no_identity`);
  }
  if (!phone) {
    redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}error=phone`);
  }

  const { data: existingId } = await supabase.rpc("find_customer_id_by_phone", {
    p_phone: phone,
  });

  let customerId: string;
  if (existingId) {
    customerId = existingId;
  } else {
    const { error } = await supabase.from("customers").insert({ name, phone, birthday, gender });
    if (error) throw new Error("建立客戶失敗");

    const { data: newId } = await supabase.rpc("find_customer_id_by_phone", {
      p_phone: phone,
    });
    if (!newId) throw new Error("建立客戶失敗");
    customerId = newId;
  }

  const cookieStore = await cookies();
  cookieStore.set(CUSTOMER_COOKIE, signCustomerToken(customerId, name), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: CUSTOMER_COOKIE_MAX_AGE,
    path: "/",
  });

  redirect(returnTo);
}

export async function logoutCustomer(formData: FormData) {
  const service_id = (formData.get("service_id") as string) || "";
  const date = (formData.get("date") as string) || "";
  const returnTo = (formData.get("return_to") as string) || `/book?service_id=${service_id}&date=${date}`;
  const cookieStore = await cookies();
  cookieStore.delete(CUSTOMER_COOKIE);
  redirect(returnTo);
}

// 客人在 LINE 傳「綁定管理員」給 Haven 官方帳號後，webhook 會把她的 line_user_id 存在這裡，
// 之後線上有新預約進來就會推播通知她，不用一直進後台檢查
async function notifyOwnerOfNewBooking(
  customer_id: string,
  service_ids: string[],
  start_time: string,
  note: string | null,
  partySize: number
) {
  if (!(await isNotificationOn("notify_owner_new_booking"))) return;
  const { data: setting } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", "owner_line_user_id")
    .maybeSingle();
  if (!setting?.value) return;

  const [{ data: customerRows }, { data: services }] = await Promise.all([
    supabase.rpc("get_customer_name_phone", { p_customer_id: customer_id }),
    supabase.from("services").select("name").in("id", service_ids),
  ]);
  const customer = customerRows?.[0];

  const time = new Date(start_time).toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const serviceNames = (services ?? []).map((s) => s.name).join("、");

  await pushLineMessage(
    setting.value,
    `有新的線上預約！\n${customer?.name ?? ""}（${customer?.phone ?? ""}）\n${time}\n${serviceNames}${
      partySize > 1 ? `\n人數：${partySize} 位` : ""
    }${note ? `\n備註：${note}` : ""
    }\n請到後台確認`
  );
}

export async function createBooking(formData: FormData) {
  const customer_id = formData.get("customer_id") as string;
  const service_ids = formData.getAll("service_id") as string[];
  const date = formData.get("date") as string;
  const time = formData.get("time") as string;
  const requestedStaffId = (formData.get("staff_id") as string) || null;
  const note = ((formData.get("note") as string) || "").trim() || null;
  const partySize = clampPartySize(formData.get("people"));
  // 服務可以複選，要用重複的 service_id 帶回去（逗號串起來頁面讀不懂，選好的服務會不見）
  const params = new URLSearchParams();
  for (const id of service_ids) params.append("service_id", id);
  params.set("date", date ?? "");
  params.set("people", String(partySize));
  const query = params.toString();

  if (!customer_id) {
    redirect(`/book?${query}&error=no_identity`);
  }

  // 一定要有手機號碼才能預約（店家才知道是誰）；查不到這位客人表示要重新驗證
  const { data: who, error: whoError } = await supabase.rpc("get_customer_name_phone", {
    p_customer_id: customer_id,
  });
  if (!whoError) {
    if (!who || who.length === 0) redirect(`/book?${query}&error=relogin`);
    if (!normalizePhone(who[0].phone ?? "")) redirect(`/book?${query}&error=need_phone`);
  }

  if (service_ids.length === 0) {
    redirect(`/book?${query}&error=no_slot`);
  }

  if (!time) {
    redirect(`/book?${query}&error=no_slot`);
  }

  // 這三個查詢互不依賴，平行查比一個一個等快很多
  const [closed, maxDate, { duration, maxBuffer }] = await Promise.all([
    getFullDayClosureInfo(date),
    getMaxAdvanceBookingDate(),
    getServicesDuration(service_ids),
  ]);

  if (closed) {
    redirect(`/book?${query}&error=closed`);
  }

  if (date > maxDate) {
    redirect(`/book?${query}&error=too_far`);
  }

  if (date < earliestBookingDate()) {
    redirect(`/book?${query}&error=too_soon`);
  }

  const start_time = `${date}T${time}:00+08:00`;
  const startMs = new Date(start_time).getTime();
  // 客人只能約營業時間內的時段（10 點是店長專用），擋掉自己改網址硬約的情況
  const openMs = new Date(`${date}T${String(OPEN_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();
  const closeMs = new Date(`${date}T${String(CLOSE_HOUR).padStart(2, "0")}:00:00+08:00`).getTime();
  if (!(startMs >= openMs && startMs <= closeMs)) {
    redirect(`/book?${query}&error=no_slot`);
  }
  const durationMs = (duration * partySize + maxBuffer) * 60_000;

  const { ok, staffId } = await findAvailableStaff(date, startMs, startMs + durationMs, requestedStaffId);
  if (!ok) {
    redirect(`/book?${query}&error=conflict`);
  }

  const { data: appointment, error } = await supabase
    .from("appointments")
    .insert({
      customer_id,
      service_id: service_ids[0],
      start_time,
      status: "pending",
      staff_id: staffId,
      buffer_minutes: maxBuffer,
      party_size: partySize,
      note,
    })
    .select("id")
    .single();

  if (error || !appointment) {
    console.error("createBooking insert failed", error);
    // 客人資料不存在（例如被合併掉、手機還記著舊的）：請客人重新驗證身份
    if (error?.code === "23503") redirect(`/book?${query}&error=relogin`);
    redirect(`/book?${query}&error=failed&message=${encodeURIComponent(error?.message ?? "")}`);
  }

  if (service_ids.length > 1) {
    await supabase
      .from("appointment_services")
      .insert(service_ids.map((service_id) => ({ appointment_id: appointment.id, service_id })));
  }

  // 推播通知給妳這個動作會呼叫 LINE 的 API，網路慢的時候客人送出預約會卡在等這個跑完才能跳轉——
  // 用 after() 讓它在回應送出之後才在背景執行，不要讓客人等
  after(() => notifyOwnerOfNewBooking(customer_id, service_ids, start_time, note, partySize));

  revalidatePath("/book");
  revalidatePath("/appointments");
  redirect("/book?success=1");
}
