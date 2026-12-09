-- 訂單的現金／匯款分開記錄：原本一張單只記一種付款方式（金額多的那種），
-- 同一張單現金＋匯款一起收時，整張都會算成同一種，現金／匯款的帳就會對不上。
-- 加兩個欄位存實際的現金、匯款金額，並把舊訂單照原本的付款方式補上（現金單→全部算現金，匯款單→全部算匯款）。
-- 重複執行也安全：欄位已存在就略過，只補還沒有金額的訂單。
alter table orders add column if not exists cash_amount integer;
alter table orders add column if not exists transfer_amount integer;

update orders set
  cash_amount = case when payment_method = 'cash' then total else 0 end,
  transfer_amount = case when payment_method = 'transfer' then total else 0 end
where cash_amount is null and transfer_amount is null;

-- 確認：應該顯示「沒有金額的訂單 = 0」
select count(*) filter (where cash_amount is null or transfer_amount is null) as 沒有金額的訂單,
       count(*) as 全部訂單
from orders;
