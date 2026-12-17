// 手機號碼統一格式：
// - 台灣手機：0912345678、912345678、+886912345678、886912345678 都轉成 09 開頭的 10 碼
// - 外國號碼：一定要「+國碼」開頭（例如 +81 90-1234-5678），存成 +819012345678（8～15 位數字）
// 不是電話的東西（例如把名字打在電話欄）一律回傳 null

export function normalizePhone(text: string) {
  const trimmed = text.normalize("NFKC").trim();

  if (trimmed.startsWith("+")) {
    // 只能有數字、空白、-、括號
    if (!/^\+[\d\s\-()]+$/.test(trimmed)) return null;
    let digits = trimmed.replace(/[^0-9]/g, "");
    if (digits.startsWith("886")) {
      digits = digits.slice(3).replace(/^0/, "");
      return /^9\d{8}$/.test(digits) ? "0" + digits : null;
    }
    if (digits.startsWith("0")) return null;
    return digits.length >= 8 && digits.length <= 15 ? "+" + digits : null;
  }

  let digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.startsWith("886") && digits.length === 12) digits = "0" + digits.slice(3);
  else if (/^9\d{8}$/.test(digits)) digits = "0" + digits;
  return /^09\d{8}$/.test(digits) ? digits : null;
}
