-- PRODUCTION ONLY: do not apply without separate approval.
-- Reuses the existing shared history token gate; never grants direct table access.
begin;
create function public.suijin_shared_racer_history(p_token text,p_regs text[],p_date date,p_mode text,p_offset integer default 0)
returns table(id uuid,race_date date,venue_code smallint,venue_name text,race_no smallint,lane smallint,actual_course smallint,racer_registration_no text,finish_rank smallint,actual_st numeric,actual_st_is_f boolean,decision_method text)
language plpgsql stable security definer set search_path to ''
as $$
begin
  -- Existing RPC validates the token before attempting its bounded read.
  perform * from public.suijin_shared_motor_history(p_token,1,array[0],p_date,0);
  if p_date is null or p_regs is null or cardinality(p_regs) not between 1 and 6
     or exists(select 1 from unnest(p_regs) r where r is null or r !~ '^[0-9]{1,8}$')
     or p_mode is null or p_mode not in ('motor','racer','decision','combo')
     or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'invalid request' using errcode='22023';
  end if;
  if p_mode='motor' then
    return query select h.id,h.race_date,h.venue_code,h.venue_name,h.race_no,h.lane,h.actual_course,h.racer_registration_no,h.finish_rank,h.actual_st,h.actual_st_is_f,null::text
    from public.historical_motor_entries h
    where h.user_id='bb5f9c11-7dda-4419-bb32-ef6d92e20d10' and h.racer_registration_no=any(p_regs)
      and h.race_date<p_date and h.race_date>=p_date-180
    order by h.race_date desc,h.race_no desc,h.id desc limit 1000 offset p_offset;
  else
    return query select h.id,h.race_date,h.venue_code,h.venue_name,h.race_no,h.lane,h.actual_course,h.racer_registration_no,h.finish_rank,h.actual_st,h.actual_st_is_f,h.decision_method
    from public.historical_racer_entries h
    where h.user_id='bb5f9c11-7dda-4419-bb32-ef6d92e20d10' and h.racer_registration_no=any(p_regs)
      and h.race_date<p_date and h.race_date>=p_date-(case when p_mode='decision' then 90 else 180 end)
      and (p_mode<>'decision' or (h.finish_rank=1 and h.decision_method is not null))
    order by h.race_date desc,h.race_no desc,h.id desc limit 1000 offset p_offset;
  end if;
end;
$$;
revoke all on function public.suijin_shared_racer_history(text,text[],date,text,integer) from public, authenticated, anon;
grant execute on function public.suijin_shared_racer_history(text,text[],date,text,integer) to anon;
commit;
