
create table private.suijin_special_main_payments_v1(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.suijin_members(user_id),
 actor uuid not null references auth.users(id),
 payment_ref text not null unique check(length(btrim(payment_ref)) between 1 and 150),
 amount integer not null default 4800 check(amount=4800),
 method text not null check(method in ('銀行振込','PayPay','その他')),
 paid_at timestamptz not null default now(),
 starts_at timestamptz not null,
 expires_at timestamptz not null check(expires_at=starts_at+interval '720 hours'),
 voided_at timestamptz,
 corrected_method text check(corrected_method in ('銀行振込','PayPay','その他')),
 corrected_paid_at timestamptz
);
create index suijin_special_main_payments_v1_user_idx on private.suijin_special_main_payments_v1(user_id,expires_at desc) where voided_at is null;
alter table private.suijin_special_main_payments_v1 enable row level security;
revoke all on private.suijin_special_main_payments_v1 from public,anon,authenticated,service_role;
alter table private.suijin_payment_adjustments_v1 drop constraint suijin_payment_adjustments_v1_kind_check, add constraint suijin_payment_adjustments_v1_kind_check check(kind in ('membership','points','special_main'));
create function private.suijin_special_main_active_v1(p_user uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.suijin_members m join public.suijin_special_members s on s.user_id=m.user_id join private.suijin_special_main_payments_v1 p on p.user_id=m.user_id where m.user_id=p_user and m.status='active' and p.voided_at is null and p.starts_at<=now() and p.expires_at>now())
$$;
create function private.suijin_special_main_status_v1(p_user_id uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=coalesce(p_user_id,auth.uid()); e timestamptz; eligible boolean;
begin
 if auth.uid() is null or (u is distinct from auth.uid() and not private.is_suijin_admin()) then raise exception '閲覧権限がありません' using errcode='42501'; end if;
 select exists(select 1 from public.suijin_members m join public.suijin_special_members s on s.user_id=m.user_id where m.user_id=u and m.status='active' and not exists(select 1 from public.suijin_admins a where a.user_id=u)) into eligible;
 select max(expires_at) into e from private.suijin_special_main_payments_v1 where user_id=u and voided_at is null;
 return jsonb_build_object('eligible',eligible,'active',eligible and private.suijin_special_main_active_v1(u),'expires_at',e,'price_yen',4800,'days',30);
end $$;
create function public.suijin_special_main_status_v1(p_user_id uuid default null) returns jsonb language sql stable set search_path='' as $$select private.suijin_special_main_status_v1(p_user_id)$$;
create function private.suijin_special_main_confirm_v1(p_user_id uuid,p_method text,p_payment_ref text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=btrim(p_payment_ref); m text:=btrim(p_method); old private.suijin_special_main_payments_v1%rowtype; t timestamptz; e timestamptz;
begin
 if auth.uid() is null or not private.is_suijin_admin() then raise exception '管理者専用' using errcode='42501'; end if;
 if r is null or length(r) not between 1 and 150 or m is null or m not in ('銀行振込','PayPay','その他') then raise exception '入金情報が不正'; end if;
 perform pg_advisory_xact_lock(hashtextextended('special-main-payment:'||r,0));
 perform 1 from public.suijin_members where user_id=p_user_id and status='active' for update;
 if not found or not exists(select 1 from public.suijin_special_members where user_id=p_user_id) or exists(select 1 from public.suijin_admins where user_id=p_user_id) then raise exception '有効な特別会員のみ登録可能'; end if;
 select * into old from private.suijin_special_main_payments_v1 where payment_ref=r;
 if found then
  if old.voided_at is not null then raise exception '取消済み入金番号です'; end if;
  if old.user_id<>p_user_id or old.method<>m then raise exception '入金番号が重複しています'; end if;
  return jsonb_build_object('expires_at',old.expires_at,'duplicate',true);
 end if;
 if exists(select 1 from private.suijin_membership_payments where payment_ref=r) or exists(select 1 from private.suijin_point_payments where payment_ref=r) then raise exception '登録済み入金番号です'; end if;
 insert into public.point_accounts(user_id,balance) values(p_user_id,0) on conflict(user_id) do nothing;
 perform 1 from public.point_accounts where user_id=p_user_id for update;
 select greatest(now(),max(expires_at)) into t from private.suijin_special_main_payments_v1 where user_id=p_user_id and voided_at is null;
 e:=t+interval '720 hours';
 insert into private.suijin_special_main_payments_v1(user_id,actor,payment_ref,method,starts_at,expires_at) values(p_user_id,auth.uid(),r,m,t,e);
 return jsonb_build_object('expires_at',e,'duplicate',false);
end $$;
create function public.suijin_special_main_confirm_v1(p_user_id uuid,p_method text,p_payment_ref text) returns jsonb language sql set search_path='' as $$select private.suijin_special_main_confirm_v1(p_user_id,p_method,p_payment_ref)$$;
create function private.suijin_special_main_adjust_v1(p_key text,p_action text,p_reason text,p_method text,p_date date) returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.suijin_special_main_payments_v1%rowtype; uid uuid; b jsonb; reason text:=btrim(p_reason); m text:=btrim(p_method);
begin
 if auth.uid() is null or not private.is_suijin_admin() then raise exception '管理者専用' using errcode='42501'; end if;
 if p_key is null or p_action is null or p_action not in ('cancel','correct') or reason is null or length(reason) not between 1 and 1000 then raise exception '入力内容が不正'; end if;
 if p_action='correct' and (m is null or m not in ('銀行振込','PayPay','その他') or p_date is null or p_date>(now() at time zone 'Asia/Tokyo')::date) then raise exception '入金日・手段を確認してください'; end if;
 select user_id into uid from private.suijin_special_main_payments_v1 where id=p_key::uuid;
 if not found then raise exception '入金履歴がありません'; end if;
 perform 1 from public.suijin_members where user_id=uid for update;
 perform 1 from public.point_accounts where user_id=uid for update;
 select * into s from private.suijin_special_main_payments_v1 where id=p_key::uuid for update;
 if s.voided_at is not null then raise exception '取消済みです'; end if;
 b:=to_jsonb(s);
 if p_action='cancel' then
  if exists(select 1 from private.suijin_special_main_payments_v1 x where x.user_id=uid and x.id<>s.id and x.voided_at is null and x.starts_at>=s.expires_at) then raise exception '後続の更新があります。最新の入金から確認してください'; end if;
  update private.suijin_special_main_payments_v1 set voided_at=now() where id=s.id returning * into s;
 else
  update private.suijin_special_main_payments_v1 set corrected_method=m,corrected_paid_at=(p_date+(coalesce(s.corrected_paid_at,s.paid_at) at time zone 'Asia/Tokyo')::time) at time zone 'Asia/Tokyo' where id=s.id returning * into s;
 end if;
 insert into private.suijin_payment_adjustments_v1(kind,payment_key,user_id,actor,action,reason,before_state,after_state) values('special_main',p_key,uid,auth.uid(),p_action,reason,b,to_jsonb(s));
 return jsonb_build_object('ok',true,'action',p_action);
end $$;
revoke all on function private.suijin_special_main_active_v1(uuid),private.suijin_special_main_status_v1(uuid),public.suijin_special_main_status_v1(uuid),private.suijin_special_main_confirm_v1(uuid,text,text),public.suijin_special_main_confirm_v1(uuid,text,text),private.suijin_special_main_adjust_v1(text,text,text,text,date) from public,anon,authenticated,service_role;
grant execute on function private.suijin_special_main_status_v1(uuid),public.suijin_special_main_status_v1(uuid),private.suijin_special_main_confirm_v1(uuid,text,text),public.suijin_special_main_confirm_v1(uuid,text,text) to authenticated;
CREATE OR REPLACE FUNCTION private.suijin_has_unlimited(p_user uuid, p_product text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select exists(select 1 from public.suijin_members m where m.user_id=p_user and m.status='active' and m.monthly_subscription_status='active' and m.membership_expires_at>now() and not exists(select 1 from public.suijin_special_members s where s.user_id=m.user_id) and (m.subscription_plan='premium' and p_product in ('main','target') or m.subscription_plan='gold' and p_product='main')) or (p_product='main' and private.suijin_special_main_active_v1(p_user)) $function$;
CREATE OR REPLACE FUNCTION private.suijin_daily_purchase_impl(p_date date, p_confirm boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); b integer; price integer; paid integer; sub text;
begin
if u is null or p_date is null then raise exception 'ログインと日付が必要です'; end if;
if exists(select 1 from public.suijin_admins where user_id=u) then return jsonb_build_object('purchased',true,'price_points',0,'admin_preview',true); end if;
select case when monthly_subscription_status='active' and membership_expires_at>now() then 'active' else 'inactive' end into sub from public.suijin_members where user_id=u and status='active';
if not found then raise exception '有効な会員が必要です'; end if;
if private.suijin_has_unlimited(u,'main') then return jsonb_build_object('purchased',true,'price_points',0,'balance',coalesce((select balance from public.point_accounts where user_id=u),0)); end if; price:=case when sub='active' or exists(select 1 from public.suijin_special_members where user_id=u) then 3000 else 4500 end;
insert into public.point_accounts(user_id,balance) values(u,0) on conflict(user_id) do nothing;
select balance into b from public.point_accounts where user_id=u for update;
if private.suijin_special_main_active_v1(u) then return jsonb_build_object('purchased',true,'price_points',0,'balance',b); end if;
select points_paid into paid from public.suijin_daily_prediction_purchases where user_id=u and race_date=p_date;
if found then return jsonb_build_object('purchased',true,'price_points',paid,'balance',b); end if;
if not coalesce(p_confirm,false) then return jsonb_build_object('purchased',false,'price_points',price,'balance',b,'payment_enabled',exists(select 1 from private.suijin_daily_payment_control where enabled)); end if;
if not exists(select 1 from private.suijin_daily_payment_control where enabled) then return jsonb_build_object('purchased',false,'price_points',price,'balance',b,'payment_enabled',false); end if;
if p_date<>(now() at time zone 'Asia/Tokyo')::date then raise exception '当日分のみ購入できます'; end if;
if b<price then return jsonb_build_object('purchased',false,'insufficient_points',true,'price_points',price,'balance',b); end if;
update public.point_accounts set balance=balance-price,updated_at=now() where user_id=u returning balance into b;
insert into public.suijin_daily_prediction_purchases(user_id,race_date,points_paid) values(u,p_date,price);
insert into public.point_transactions(user_id,transaction_type,amount,balance_after,reason,idempotency_key,metadata) values(u,'purchase',-price,b,'全レース一括予想購入','daily-prediction:'||u::text||':'||p_date::text,jsonb_build_object('product','daily_prediction','race_date',p_date));
return jsonb_build_object('purchased',true,'price_points',price,'balance',b);
end $function$;
CREATE OR REPLACE FUNCTION private.suijin_admin_payment_history(p_user_id uuid)
 RETURNS TABLE(kind text, amount integer, method text, paid_at timestamp with time zone, reference text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
if auth.uid() is null or not private.is_suijin_admin() then raise exception '管理者専用'; end if;
return query select q.kind,q.amount,q.method,q.paid_at,q.reference from (select 'membership'::text as kind,m.amount,coalesce(m.corrected_method,m.method)||case when m.voided_at is not null then '（取消済）' else '' end as method,coalesce(m.corrected_paid_at,m.paid_at) as paid_at,coalesce(m.payment_ref,m.request_id::text) as reference from private.suijin_membership_payments m where m.user_id=p_user_id union all select 'points'::text,p.amount,coalesce(p.corrected_method,p.method)||case when p.voided_at is not null then '（取消済）' else '' end,coalesce(p.corrected_paid_at,p.paid_at),p.payment_ref from private.suijin_point_payments p where p.user_id=p_user_id union all select 'special_main'::text,s.amount,coalesce(s.corrected_method,s.method)||case when s.voided_at is not null then '（取消済）' else '' end,coalesce(s.corrected_paid_at,s.paid_at),s.payment_ref from private.suijin_special_main_payments_v1 s where s.user_id=p_user_id) q order by q.paid_at desc limit 100;
end $function$;
CREATE OR REPLACE FUNCTION private.suijin_payment_list_v1(p_month date, p_offset integer, p_limit integer)
 RETURNS TABLE(kind text, payment_key text, user_id uuid, member_name text, amount integer, method text, paid_at timestamp with time zone, original_paid_at timestamp with time zone, reference text, plan text, start_at timestamp with time zone, expires_at timestamp with time zone, activated_at timestamp with time zone, voided_at timestamp with time zone, last_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a timestamptz; z timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT private.is_suijin_admin() THEN RAISE EXCEPTION '管理者専用'; END IF;
 IF p_month IS NULL OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '検索条件が不正'; END IF;
 a:=date_trunc('month',p_month::timestamp) AT TIME ZONE 'Asia/Tokyo'; z:=(date_trunc('month',p_month::timestamp)+interval '1 month') AT TIME ZONE 'Asia/Tokyo';
 RETURN QUERY
 SELECT q.kind,q.k,q.uid,coalesce(nullif(u.display_name,''),u.email,q.uid::text),q.amount,q.method,q.paid,q.orig,q.ref,q.plan,q.start_at,q.expires_at,q.activated_at,q.voided_at,
 (SELECT x.reason FROM private.suijin_payment_adjustments_v1 x WHERE x.kind=q.kind AND x.payment_key=q.k ORDER BY x.id DESC LIMIT 1)
 FROM (
 SELECT 'membership'::text kind,m.id::text k,m.user_id uid,m.amount,coalesce(m.corrected_method,m.method) method,coalesce(m.corrected_paid_at,m.paid_at) paid,m.paid_at orig,coalesce(m.payment_ref,m.request_id::text) ref,m.plan,m.scheduled_start_at start_at,m.new_expiry expires_at,m.activated_at,m.voided_at FROM private.suijin_membership_payments m
 UNION ALL
 SELECT 'points',p.payment_ref,p.user_id,p.amount,coalesce(p.corrected_method,p.method),coalesce(p.corrected_paid_at,p.paid_at),p.paid_at,p.payment_ref,NULL::text,NULL::timestamptz,NULL::timestamptz,NULL::timestamptz,p.voided_at FROM private.suijin_point_payments p
 UNION ALL SELECT 'special_main',s.id::text,s.user_id,s.amount,coalesce(s.corrected_method,s.method),coalesce(s.corrected_paid_at,s.paid_at),s.paid_at,s.payment_ref,'special_main',s.starts_at,s.expires_at,s.paid_at,s.voided_at FROM private.suijin_special_main_payments_v1 s
 ) q LEFT JOIN public.suijin_members u ON u.user_id=q.uid WHERE q.paid>=a AND q.paid<z ORDER BY q.paid DESC,q.kind,q.k OFFSET p_offset LIMIT p_limit;
END $function$;
CREATE OR REPLACE FUNCTION private.suijin_admin_sales_summary(p_month date)
 RETURNS TABLE(membership_sales bigint, point_sales bigint, membership_count bigint, point_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a timestamptz; z timestamptz;
begin
if auth.uid() is null or not private.is_suijin_admin() then raise exception '管理者専用'; end if;
if p_month is null then raise exception '対象月が不正'; end if;
a:=date_trunc('month',p_month::timestamp) at time zone 'Asia/Tokyo'; z:=(date_trunc('month',p_month::timestamp)+interval '1 month') at time zone 'Asia/Tokyo';
return query select ((select coalesce(sum(amount),0) from private.suijin_membership_payments where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z)+(select coalesce(sum(amount),0) from private.suijin_special_main_payments_v1 where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z)),(select coalesce(sum(amount),0) from private.suijin_point_payments where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z),((select count(*) from private.suijin_membership_payments where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z)+(select count(*) from private.suijin_special_main_payments_v1 where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z)),(select count(*) from private.suijin_point_payments where voided_at is null and coalesce(corrected_paid_at,paid_at)>=a and coalesce(corrected_paid_at,paid_at)<z);
end $function$;
CREATE OR REPLACE FUNCTION private.suijin_payment_adjust_v1(p_kind text, p_key text, p_action text, p_reason text, p_method text, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE m private.suijin_membership_payments%rowtype; p private.suijin_point_payments%rowtype; member public.suijin_members%rowtype; l private.suijin_point_lots%rowtype; prior private.suijin_membership_payments%rowtype; tx public.point_transactions%rowtype;
 uid uuid; b bigint; n bigint; lotid bigint; before_state jsonb; after_state jsonb; reason text:=btrim(p_reason); newmethod text:=btrim(p_method); newdate timestamptz; oldsetting text; priorplan text:='standard'; priorstatus text:='inactive'; prior_expiry timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT private.is_suijin_admin() THEN RAISE EXCEPTION '管理者専用'; END IF;
 IF p_kind='special_main' THEN RETURN private.suijin_special_main_adjust_v1(p_key,p_action,p_reason,p_method,p_date); END IF;
 IF p_kind NOT IN ('membership','points') OR p_kind IS NULL OR p_key IS NULL OR p_action NOT IN ('correct','cancel') OR p_action IS NULL OR reason IS NULL OR length(reason) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION '入力内容が不正'; END IF;
 IF p_action='correct' AND (newmethod IS NULL OR newmethod NOT IN ('銀行振込','PayPay','その他') OR p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Tokyo')::date) THEN RAISE EXCEPTION '入金日・手段を確認してください'; END IF;
 IF p_kind='membership' THEN
  SELECT user_id INTO uid FROM private.suijin_membership_payments WHERE id=p_key::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION '入金履歴がありません'; END IF;
  SELECT * INTO member FROM public.suijin_members WHERE user_id=uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '対象会員がありません'; END IF;
  SELECT * INTO m FROM private.suijin_membership_payments WHERE id=p_key::uuid FOR UPDATE;
  IF m.voided_at IS NOT NULL THEN RAISE EXCEPTION '取消済みです'; END IF;
  before_state:=jsonb_build_object('payment',to_jsonb(m),'member',jsonb_build_object('expiry',member.membership_expires_at,'plan',member.subscription_plan,'monthly',member.monthly_subscription_status));
  IF p_action='cancel' THEN
   IF m.scheduled_start_at IS NULL OR m.activated_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM private.suijin_membership_payments x WHERE x.user_id=uid AND x.id<>m.id AND x.voided_at IS NULL AND x.paid_at>=m.paid_at) THEN RAISE EXCEPTION '後続の入金・更新があります。最新の入金から確認してください'; END IF;
    IF EXISTS(SELECT 1 FROM private.suijin_member_admin_audit x WHERE x.target=uid AND x.created_at>coalesce(m.activated_at,m.paid_at)) OR EXISTS(SELECT 1 FROM public.suijin_special_members WHERE user_id=uid) OR EXISTS(SELECT 1 FROM public.suijin_admins WHERE user_id=uid) THEN RAISE EXCEPTION '会員区分の変更履歴があるため個別確認が必要です'; END IF;
    IF member.membership_expires_at IS DISTINCT FROM m.new_expiry OR (member.monthly_subscription_status='active' AND member.subscription_plan IS DISTINCT FROM m.plan) THEN RAISE EXCEPTION '会員期限・プランが入金履歴と一致しません'; END IF;
    IF member.monthly_subscription_status IS DISTINCT FROM 'active' AND m.new_expiry>now() THEN RAISE EXCEPTION '現在の会員状態が入金履歴と一致しません'; END IF;
    prior_expiry:=m.previous_expiry;
    IF m.previous_expiry>now() THEN
     SELECT * INTO prior FROM private.suijin_membership_payments x WHERE x.user_id=uid AND x.id<>m.id AND x.voided_at IS NULL AND x.new_expiry=m.previous_expiry AND x.paid_at<m.paid_at AND (x.scheduled_start_at IS NULL OR x.activated_at IS NOT NULL) ORDER BY x.paid_at DESC LIMIT 1;
     IF NOT FOUND THEN RAISE EXCEPTION '変更前の有料会員状態を確定できません'; END IF;
     priorplan:=prior.plan;priorstatus:='active';
    END IF;
    UPDATE public.suijin_members SET membership_expires_at=prior_expiry,subscription_plan=priorplan,monthly_subscription_status=priorstatus,updated_at=now() WHERE user_id=uid RETURNING * INTO member;
   END IF;
   UPDATE private.suijin_membership_payments SET voided_at=now() WHERE id=m.id RETURNING * INTO m;
  ELSE
   newdate:=(p_date+(coalesce(m.corrected_paid_at,m.paid_at) AT TIME ZONE 'Asia/Tokyo')::time) AT TIME ZONE 'Asia/Tokyo';
   UPDATE private.suijin_membership_payments SET corrected_method=newmethod,corrected_paid_at=newdate WHERE id=m.id RETURNING * INTO m;
  END IF;
  after_state:=jsonb_build_object('payment',to_jsonb(m),'member',jsonb_build_object('expiry',member.membership_expires_at,'plan',member.subscription_plan,'monthly',member.monthly_subscription_status));
 ELSE
  SELECT user_id INTO uid FROM private.suijin_point_payments WHERE payment_ref=p_key;
  IF NOT FOUND THEN RAISE EXCEPTION '入金履歴がありません'; END IF;
  SELECT balance INTO b FROM public.point_accounts WHERE user_id=uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ポイント口座がありません'; END IF;
  SELECT * INTO p FROM private.suijin_point_payments WHERE payment_ref=p_key FOR UPDATE;
  IF p.voided_at IS NOT NULL THEN RAISE EXCEPTION '取消済みです'; END IF;
  before_state:=jsonb_build_object('payment',to_jsonb(p),'balance',b);
  IF p_action='cancel' THEN
   SELECT * INTO tx FROM public.point_transactions WHERE idempotency_key='paid-credit:'||p.payment_ref AND user_id=uid AND amount=p.amount AND transaction_type='paid_credit' AND created_at=p.paid_at;
   IF NOT FOUND THEN RAISE EXCEPTION '付与元の取引を確定できません'; END IF;
   SELECT count(*),min(id) INTO n,lotid FROM private.suijin_point_lots WHERE user_id=uid AND source='paid' AND original_amount=p.amount AND created_at=p.paid_at;
   IF n<>1 OR (SELECT count(*) FROM private.suijin_point_payments WHERE user_id=uid AND amount=p.amount AND paid_at=p.paid_at)<>1 THEN RAISE EXCEPTION '対象のポイントを一意に確定できません'; END IF;
   SELECT * INTO l FROM private.suijin_point_lots WHERE id=lotid FOR UPDATE;
   IF l.remaining_amount<>l.original_amount OR l.expires_at IS NULL OR l.expires_at<=statement_timestamp() OR EXISTS(SELECT 1 FROM private.suijin_point_spend_allocations x WHERE x.lot_id=l.id) OR b<p.amount THEN RAISE EXCEPTION '使用済み・期限切れポイントがあるため自動取消できません'; END IF;
   before_state:=before_state||jsonb_build_object('lot',to_jsonb(l));
   oldsetting:=current_setting('suijin.expiring_points',true);
   PERFORM set_config('suijin.expiring_points','on',true);
   UPDATE private.suijin_point_lots SET remaining_amount=0 WHERE id=l.id;
   UPDATE public.point_accounts SET balance=balance-p.amount,updated_at=now() WHERE user_id=uid RETURNING balance INTO b;
   PERFORM set_config('suijin.expiring_points',coalesce(oldsetting,'off'),true);
   INSERT INTO public.point_transactions(user_id,transaction_type,amount,balance_after,reason,actor_user_id,idempotency_key,metadata) VALUES(uid,'admin_adjustment',-p.amount,b,'誤入金取消：'||reason,auth.uid(),'payment-cancel:'||p.payment_ref,jsonb_build_object('payment_ref',p.payment_ref,'lot_id',l.id));
   UPDATE private.suijin_point_payments SET voided_at=now() WHERE payment_ref=p.payment_ref RETURNING * INTO p;
  ELSE
   newdate:=(p_date+(coalesce(p.corrected_paid_at,p.paid_at) AT TIME ZONE 'Asia/Tokyo')::time) AT TIME ZONE 'Asia/Tokyo';
   UPDATE private.suijin_point_payments SET corrected_method=newmethod,corrected_paid_at=newdate WHERE payment_ref=p.payment_ref RETURNING * INTO p;
  END IF;
  after_state:=jsonb_build_object('payment',to_jsonb(p),'balance',b);
 END IF;
 INSERT INTO private.suijin_payment_adjustments_v1(kind,payment_key,user_id,actor,action,reason,before_state,after_state) VALUES(p_kind,p_key,uid,auth.uid(),p_action,reason,before_state,after_state);
 RETURN jsonb_build_object('ok',true,'action',p_action);
END $function$;
