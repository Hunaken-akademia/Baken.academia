-- 運営チャットのメール通知（WAKE の wake_chat_email_notifications と同じ仕組み）。
-- 宛先：運営からのメッセージは会員のメール。会員からのメッセージは 'admin'（送るときに REIN_ADMIN_EMAILS の宛先に置き換える。
-- 管理者のアドレスはDBに書かない）。
create table public.rein_chat_email_notifications (
 message_id bigint primary key references public.rein_chat_messages(id),
 recipient text not null, status text not null default 'pending' check(status in ('pending','sending','sent','skipped','failed')),
 attempts integer not null default 0, created_at timestamptz not null default now(),
 first_attempt_at timestamptz, attempted_at timestamptz, sent_at timestamptz, provider_id text, error text
);
alter table public.rein_chat_email_notifications enable row level security;
revoke all on public.rein_chat_email_notifications from public,anon,authenticated;
grant select,insert,update on public.rein_chat_email_notifications to service_role;
create function public.rein_chat_queue_email() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 insert into public.rein_chat_email_notifications(message_id,recipient)
 values(new.id,case when new.sender='admin' then new.email else 'admin' end);
 return new;
end $$;
revoke all on function public.rein_chat_queue_email() from public,anon,authenticated;
grant execute on function public.rein_chat_queue_email() to service_role;
create trigger rein_chat_queue_email after insert on public.rein_chat_messages for each row execute function public.rein_chat_queue_email();
create function public.rein_chat_claim_email(p_id bigint default null) returns setof public.rein_chat_email_notifications
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.rein_chat_email_notifications set status='failed',error='Retry window expired; review required'
 where status in ('pending','sending') and attempted_at is not null and (attempts>=8 or first_attempt_at < now()-interval '20 hours') and attempted_at<now()-interval '5 minutes';
 return query
 with candidate as (
 select message_id from public.rein_chat_email_notifications
 where (p_id is null or message_id=p_id) and
 (status='pending' or (status='sending' and attempted_at<now()-interval '5 minutes'))
 and (attempted_at is null or attempted_at<now()-interval '1 minute')
 order by message_id for update skip locked limit 1
 )
 update public.rein_chat_email_notifications n set status='sending',attempts=n.attempts+1,first_attempt_at=coalesce(n.first_attempt_at,now()),attempted_at=now()
 from candidate c where n.message_id=c.message_id returning n.*;
end $$;
revoke all on function public.rein_chat_claim_email(bigint) from public,anon,authenticated;
grant execute on function public.rein_chat_claim_email(bigint) to service_role;
