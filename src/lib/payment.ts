// 一張訂單實際收了多少現金、多少匯款。
// 有分開記錄（cash_amount / transfer_amount）就用記錄的金額；
// 舊資料沒有的話，照付款方式整張算成現金或匯款
export type PaymentFields = {
  total: number;
  payment_method: string | null;
  cash_amount?: number | null;
  transfer_amount?: number | null;
};

export function paymentSplit(o: PaymentFields) {
  if (o.cash_amount != null || o.transfer_amount != null) {
    return { cash: o.cash_amount ?? 0, transfer: o.transfer_amount ?? 0 };
  }
  return {
    cash: o.payment_method === "cash" ? o.total : 0,
    transfer: o.payment_method === "transfer" ? o.total : 0,
  };
}

export function paymentLabel(o: PaymentFields) {
  const { cash, transfer } = paymentSplit(o);
  if (cash > 0 && transfer > 0) return `現金 $${cash.toLocaleString()}＋匯款 $${transfer.toLocaleString()}`;
  if (cash > 0) return "現金";
  if (transfer > 0) return "匯款";
  return o.payment_method === "cash" ? "現金" : o.payment_method === "transfer" ? "匯款" : "未記錄";
}

// 金額比較多的那種當作「付款方式」（相容舊欄位），兩種都 0 就是 null
export function majorityMethod(cash: number, transfer: number): "cash" | "transfer" | null {
  if (cash === 0 && transfer === 0) return null;
  return cash >= transfer ? "cash" : "transfer";
}
