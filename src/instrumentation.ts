import type { Instrumentation } from "next";

// 正式環境會把伺服器錯誤的訊息藏起來（畫面上只有錯誤代碼），又看不到 Vercel 的紀錄。
// 這裡把最近幾筆伺服器錯誤的真正訊息記在記憶體裡，開單頁出錯時可以直接顯示出來查原因。
// 只存在這台伺服器的記憶體，重新部署或伺服器休眠就會清空。
type ErrorEntry = { time: string; path: string; message: string; digest?: string; stack?: string };

declare global {
  var __havenRecentErrors: ErrorEntry[] | undefined;
}

export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  const e = err instanceof Error ? err : new Error(String(err));
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  const list = (globalThis.__havenRecentErrors ??= []);
  list.unshift({
    time: new Date().toISOString(),
    path: request.path,
    message: e.message,
    digest,
    stack: (e.stack ?? "").split("\n").slice(1, 8).join("\n"),
  });
  list.length = Math.min(list.length, 10);
};
