begin;

alter table public.matmove_support_conversations
  drop constraint if exists matmove_support_conversations_category_check;

alter table public.matmove_support_conversations
  add constraint matmove_support_conversations_category_check
  check (category in ('account','wallet','ride','delivery','merchant','safety','other'));

create index if not exists matmove_support_safety_inbox_idx
  on public.matmove_support_conversations(status,last_message_at desc)
  where category='safety';

create or replace function public.matmove_support_customer_open(
  p_request_key uuid,
  p_subject text,
  p_category text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  actor uuid := public.matmove_support_customer_actor();
  clean_subject text := btrim(p_subject);
  clean_body text := btrim(p_body);
  c public.matmove_support_conversations%rowtype;
  m public.matmove_support_messages%rowtype;
begin
  if p_request_key is null
    or clean_subject is null or length(clean_subject) not between 3 and 100
    or clean_body is null or length(clean_body) not between 1 and 2000
    or p_category not in ('account','wallet','ride','delivery','merchant','safety','other') then
    raise exception 'INVALID: Check the support subject, category and message.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request_key::text,0));
  select * into c from public.matmove_support_conversations
  where customer_id=actor and request_key=p_request_key;
  if found then
    select * into m from public.matmove_support_messages
    where conversation_id=c.id and sender_id=actor and request_key=p_request_key;
    if c.subject is distinct from clean_subject or c.category is distinct from p_category
      or m.body is distinct from clean_body then
      raise exception 'CONFLICT: This support request key belongs to a different message.';
    end if;
    return jsonb_build_object(
      'conversation',jsonb_build_object('id',c.id,'ticket_number',c.ticket_number::text,'subject',c.subject,'category',c.category,'status',c.status),
      'message',jsonb_build_object('id',m.id,'sender_type',m.sender_type,'body',m.body,'created_at',m.created_at)
    );
  end if;

  insert into public.matmove_support_conversations(customer_id,request_key,subject,category)
  values(actor,p_request_key,clean_subject,p_category)
  returning * into c;

  insert into public.matmove_support_messages(conversation_id,sender_id,sender_type,request_key,body)
  values(c.id,actor,'customer',p_request_key,clean_body)
  returning * into m;

  return jsonb_build_object(
    'conversation',jsonb_build_object('id',c.id,'ticket_number',c.ticket_number::text,'subject',c.subject,'category',c.category,'status',c.status),
    'message',jsonb_build_object('id',m.id,'sender_type',m.sender_type,'body',m.body,'created_at',m.created_at)
  );
end;
$function$;

notify pgrst, 'reload schema';
commit;
