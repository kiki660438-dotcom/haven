import { cookies } from "next/headers";
import { supabase } from "@/lib/supabase";
import { getAdminClient } from "@/lib/supabase-admin";
import { CUSTOMER_COOKIE, verifyCustomerToken } from "@/lib/customer-identity";
import { normalizePhone } from "@/lib/phone";

// 目前登入（預約頁／我的預約）的客人。
// 手機裡記住的客人 id 可能已經不在了：重複的客人被「合併」後，舊的那筆會被刪掉，
// 客人手機還記著舊 id，預約就會一直送不出去。這裡先確認這位客人還在：
//   還在 → 照用；被合併掉 → 照合併紀錄換成留下的那一筆；都找不到 → 當作沒登入，請客人重新驗證
export async function getCurrentCustomer(): Promise<{ customerId: string; name: string; phone: string | null } | null> {
  const cookieStore = await cookies();
  const identity = verifyCustomerToken(cookieStore.get(CUSTOMER_COOKIE)?.value);
  if (!identity) return null;

  const { data: rows, error } = await supabase.rpc("get_customer_name_phone", {
    p_customer_id: identity.customerId,
  });
  // 查詢本身失敗（網路問題）時不要把客人登出；這時不知道有沒有電話，當作有，送出預約時伺服器會再檢查
  if (error) return { ...identity, phone: "unknown" };
  // 電話欄位不是真的手機號碼（例如以前把名字打在電話欄）也當作沒有電話，預約前會請客人補
  if (rows && rows.length > 0) return { ...identity, phone: normalizePhone(rows[0].phone ?? "") };

  const admin = getAdminClient();
  if (admin) {
    const { data: logs } = await admin
      .from("customer_merge_log")
      .select("kept_customer_id")
      .eq("removed_customer->>id", identity.customerId)
      .is("undone_at", null)
      .order("merged_at", { ascending: false })
      .limit(1);
    const keptId = logs?.[0]?.kept_customer_id as string | undefined;
    if (keptId) {
      const { data: kept } = await supabase.rpc("get_customer_name_phone", { p_customer_id: keptId });
      if (kept && kept.length > 0)
        return { customerId: keptId, name: kept[0].name ?? identity.name, phone: normalizePhone(kept[0].phone ?? "") };
    }
  }
  return null;
}
