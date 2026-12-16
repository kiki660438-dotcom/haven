"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getAdminClient } from "@/lib/supabase-admin";
import { normalizePhone } from "@/lib/phone";
import { getCurrentCustomer } from "@/lib/current-customer";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_MAX_AGE, signCustomerToken } from "@/lib/customer-identity";

function safeReturnTo(path: string) {
  return path.startsWith("/") && !path.startsWith("//") ? path : "/book";
}

function withError(path: string, error: string) {
  return `${path}${path.includes("?") ? "&" : "?"}error=${error}`;
}

// 已經登入、但會員資料沒有電話的客人（以前用 LINE 登入時按了「略過」）：預約前一定要補上手機號碼。
// - 這支電話已經是別的會員：改用那位會員登入，可以的話把 LINE 綁過去（店家才知道是誰）
// - 這支電話沒有人用：補到目前這位客人身上
export async function addPhoneForCurrentCustomer(formData: FormData) {
  const returnTo = safeReturnTo(String(formData.get("return_to") ?? "/book"));
  const identity = await getCurrentCustomer();
  if (!identity) redirect(returnTo);

  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  if (!phone) redirect(withError(returnTo, "phone"));

  const admin = getAdminClient();
  const { data: existingId } = await supabase.rpc("find_customer_id_by_phone", { p_phone: phone });

  let customerId = identity.customerId;
  let name = identity.name;

  if (existingId && existingId !== identity.customerId) {
    // 電話是另一位會員的：那位才是本人。LINE 綁定移過去（那位還沒綁 LINE 的話）
    if (admin) {
      const [{ data: current }, { data: target }] = await Promise.all([
        admin.from("customers").select("line_user_id").eq("id", identity.customerId).maybeSingle(),
        admin.from("customers").select("line_user_id").eq("id", existingId).maybeSingle(),
      ]);
      if (current?.line_user_id && !target?.line_user_id) {
        await admin.from("customers").update({ line_user_id: null }).eq("id", identity.customerId);
        await admin.from("customers").update({ line_user_id: current.line_user_id }).eq("id", existingId);
      }
    }
    const { data: rows } = await supabase.rpc("get_customer_name_phone", { p_customer_id: existingId });
    customerId = existingId;
    name = rows?.[0]?.name ?? identity.name;
  } else if (!existingId) {
    if (admin) {
      const { error } = await admin.from("customers").update({ phone }).eq("id", identity.customerId);
      if (error) redirect(withError(returnTo, "phone_failed"));
    } else {
      // 沒有管理金鑰時改不了現有資料，就用這支電話建一筆新的會員資料來預約
      const { error } = await supabase.from("customers").insert({ name: identity.name, phone });
      if (error) redirect(withError(returnTo, "phone_failed"));
      const { data: newId } = await supabase.rpc("find_customer_id_by_phone", { p_phone: phone });
      if (!newId) redirect(withError(returnTo, "phone_failed"));
      customerId = newId;
    }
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
