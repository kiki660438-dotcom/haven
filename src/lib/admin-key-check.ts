import { getAdminClient } from "@/lib/supabase-admin";

// 設定頁「系統檢查」用：看 SUPABASE_SERVICE_ROLE_KEY 有沒有設、是不是對的那一把、能不能連得上。
// 不會顯示金鑰內容，只顯示種類和檢查結果
export type AdminKeyStatus = { ok: boolean; lines: string[] };

export async function checkAdminKey(): Promise<AdminKeyStatus> {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!key) return { ok: false, lines: ["沒有設定 SUPABASE_SERVICE_ROLE_KEY"] };

  const lines: string[] = [];
  let ok = true;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const projectRef = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(url)?.[1];

  if (key.startsWith("sb_secret_")) {
    lines.push("金鑰種類：secret（正確）");
  } else if (key.startsWith("sb_publishable_")) {
    ok = false;
    lines.push("金鑰種類：publishable（錯誤：這是公開金鑰，要換成 secret / service_role）");
  } else if (key.startsWith("eyJ")) {
    try {
      const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      if (payload.role === "service_role") lines.push("金鑰種類：service_role（正確）");
      else {
        ok = false;
        lines.push(`金鑰種類：${payload.role ?? "不明"}（錯誤：要換成 service_role）`);
      }
      if (projectRef && payload.ref && payload.ref !== projectRef) {
        ok = false;
        lines.push("錯誤：這把金鑰是別的 Supabase 專案的");
      }
    } catch {
      ok = false;
      lines.push("金鑰格式看不懂，可能複製時少了幾個字");
    }
  } else {
    ok = false;
    lines.push("金鑰格式不對（應該是 eyJ… 或 sb_secret_ 開頭），可能複製錯了");
  }

  const admin = getAdminClient();
  if (admin) {
    const { error } = await admin.from("customers").select("id", { count: "exact", head: true });
    if (error) {
      ok = false;
      lines.push(`連線測試失敗：${error.message || error.code || "金鑰無效"}`);
    } else {
      lines.push("連線測試：成功");
    }
  }
  return { ok, lines };
}
