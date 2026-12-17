"use client";

import { useActionState } from "react";
import Link from "next/link";
import { updateCustomerInfo, type CustomerInfoState } from "./actions";

const field = "border border-primary-light rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary";

export default function EditCustomerForm({
  customer,
}: {
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
    birthday: string | null;
    gender: string | null;
    note: string | null;
  };
}) {
  const [state, formAction, pending] = useActionState<CustomerInfoState, FormData>(
    updateCustomerInfo.bind(null, customer.id),
    null
  );

  return (
    <form action={formAction} className="flex flex-col gap-3 p-4 border border-primary-light rounded-xl bg-white">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs text-foreground/50">
          姓名 *
          <input name="name" defaultValue={customer.name ?? ""} required className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-foreground/50">
          手機號碼
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            defaultValue={customer.phone ?? ""}
            placeholder="0912345678 或 +81 90…"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-foreground/50">
          生日
          <input name="birthday" type="date" defaultValue={customer.birthday ?? ""} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-foreground/50">
          性別
          <select name="gender" defaultValue={customer.gender ?? ""} className={`${field} bg-white`}>
            <option value=""></option>
            <option value="female">女</option>
            <option value="male">男</option>
            <option value="other">不透露</option>
          </select>
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-xs text-foreground/50">
          Email
          <input name="email" type="email" defaultValue={customer.email ?? ""} className={field} />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-xs text-foreground/50">
          備註
          <textarea name="note" rows={2} defaultValue={customer.note ?? ""} className={field} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="bg-primary-dark text-white rounded-lg px-4 py-2 text-sm disabled:opacity-60 touch-manipulation"
        >
          {pending ? "儲存中…" : "儲存"}
        </button>
        <Link href={`/members/${customer.id}`} className="text-sm text-foreground/50 underline">
          {state?.ok ? "完成" : "取消"}
        </Link>
        {state?.ok && <span className="text-sm text-primary-dark">已儲存 ✓</span>}
      </div>
      {state && !state.ok && <p className="text-sm text-red-500">{state.error}</p>}
    </form>
  );
}
