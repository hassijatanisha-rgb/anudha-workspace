begin;

alter table public.service_engineering_entries add column request_hash bytea;

create function public.service_engineering_roster()
returns table(id uuid,label text) language sql stable security definer set search_path=public,pg_temp as $$
 select s.user_id,s.display_name from public.staff s
 where public.inventory_active_staff() and public.has_access('service') and s.active and s.department='service'
  and (s.role='owner' or 'service'=any(s.access)) order by s.display_name,s.user_id
$$;

create function public.service_engineering_case_choices(p_query text)
returns table(id uuid,label text) language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 perform public.require_access('service');
 if p_query is null or length(trim(p_query)) not between 2 and 100 then raise exception 'Enter 2 to 100 search characters'; end if;
 return query select c.id,concat_ws(' · ',c.case_number,o.name) from public.service_cases c join public.organizations o on o.id=c.organization_id and o.deleted_at is null
 where strpos(lower(c.case_number),lower(trim(p_query)))>0 order by c.case_number desc,c.id limit 25;
end $$;

-- Team membership grants read access only for the corresponding engineering task.
-- This fixed-path predicate avoids recursion through the register's native-task read policy.
create function public.service_engineering_task_member(p_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.inventory_active_staff() and public.has_access('service') and exists(
  select 1 from public.service_engineering_entries e where e.id=p_id and e.module='task' and auth.uid()=any(e.team_ids))
$$;
create policy engineering_task_team_read on public.team_tasks for select to authenticated
 using (public.service_engineering_task_member(id));

create function public.save_service_engineering_entry(
 p_id uuid,p_module text,p_owner uuid,p_team uuid[],p_organization uuid,p_product uuid,p_contact uuid,
 p_relation_type text,p_relation_id uuid,p_fields jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 saved public.service_engineering_entries; actor uuid:=auth.uid(); request_hash bytea; native_number text;
 v_org public.organizations; v_product public.products; v_contact public.contacts; v_asset public.equipment_assets;
 v_case public.service_cases; v_task public.team_tasks; v_team uuid[]:=coalesce(p_team,'{}'); team_names text[];
 v_owner text; relation_label text; relation_org uuid; field record; allowed text[]; stored jsonb;
 v_kind text; v_model text; v_serial text; v_schedule date; v_due timestamptz; subject text:=nullif(btrim(p_fields->>'Subject'),'');
begin
 perform public.require_access('service');
 if actor is null or public.inventory_active_staff() is not true then raise exception 'Verified Service access required' using errcode='42501'; end if;
 if p_module is null or p_module not in ('case','task') or p_id is null or jsonb_typeof(p_fields) is distinct from 'object'
  or octet_length(p_fields::text)>65536 or cardinality(v_team)>30 then raise exception 'Invalid engineering entry'; end if;
 request_hash:=sha256(convert_to(jsonb_build_array(p_module,p_owner,v_team,p_organization,p_product,p_contact,p_relation_type,p_relation_id,p_fields)::text,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended('engineering-entry:'||p_id::text,0));
 select * into saved from public.service_engineering_entries where id=p_id;
 if found then
  if saved.created_by is distinct from actor or saved.request_hash is distinct from request_hash then raise exception 'Request already saved with different details'; end if;
  native_number:=saved.fields->>(case when p_module='case' then 'Case Number' else 'Task No' end);
  return jsonb_build_object('origin','erp','source_module',p_module,'source_id',p_id,'source_number',native_number);
 end if;

 -- Read and lock the directory records before using a client-supplied identifier.
 perform 1 from public.staff where user_id=p_owner or user_id=any(v_team) order by user_id for share;
 select s.display_name into v_owner from public.service_engineering_roster() r join public.staff s on s.user_id=r.id where r.id=p_owner;
 if not found then raise exception 'Choose an active Service engineer as owner'; end if;
 select array_agg(r.label order by m.n) into team_names from unnest(v_team) with ordinality m(id,n)
 join public.service_engineering_roster() r on r.id=m.id;
 if cardinality(v_team)<>(select count(distinct x) from unnest(v_team) x)
  or coalesce(cardinality(team_names),0)<>cardinality(v_team) then raise exception 'Choose distinct active Service team members'; end if;
 if p_organization is not null then
  select * into v_org from public.organizations where id=p_organization and deleted_at is null for share;
  if not found then raise exception 'Choose a current customer account'; end if;
 end if;
 if p_product is not null then
  select * into v_product from public.products where id=p_product and deleted_at is null for share;
  if not found then raise exception 'Choose a current product'; end if;
 end if;
 if p_contact is not null then
  select * into v_contact from public.contacts where id=p_contact and organization_id=p_organization and deleted_at is null and status<>'incorrect' for share;
  if not found then raise exception 'Choose a current contact at this customer account'; end if;
 end if;
 allowed:=case when p_module='case' then array['Fault','Project','Subject','Task Code','Phone Number','Model','Serial Number','Accessories','Service Schedule','Service Charges','Problem Solution','Service Description','Amount/Charges(Amount)','Comment']
  else array['Subject','Due Date','Description','Comments / History','Name','Model','Phone','Email','Issue Description','Serial Number'] end;
 for field in select key,value from jsonb_each(p_fields) loop
  if not (field.key=any(allowed)) then raise exception 'Unknown entry field'; end if;
  if field.key in ('Phone','Email') then
   if jsonb_typeof(field.value)<>'array' then raise exception 'Enter a list of phone numbers or email addresses'; end if;
   if jsonb_array_length(field.value)>10 or exists(select 1 from jsonb_array_elements(field.value) x
    where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}')) not between 1 and 254
    or (field.key='Email' and (x#>>'{}') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) then raise exception 'Check the phone numbers and email addresses'; end if;
  elsif jsonb_typeof(field.value)<>'string' or length(field.value#>>'{}')>4000 then raise exception 'Use text of up to 4,000 characters per field'; end if;
 end loop;
 v_model:=nullif(trim(p_fields->>'Model'),'');v_serial:=nullif(trim(p_fields->>'Serial Number'),'');
 if length(v_model)>200 or length(v_serial)>200 then raise exception 'Model and serial must each fit in 200 characters'; end if;
 stored:=p_fields||jsonb_build_object('Owner',v_owner,'Owner Id',p_owner,'Created At',now(),'Created By Id',actor);

 if p_module='case' then
  if p_organization is null or p_product is null or length(trim(coalesce(p_fields->>'Fault',''))) not between 2 and 4000
   or nullif(trim(p_fields->>'Accessories'),'') is null then raise exception 'Enter the fault, customer account, product and accessories'; end if;
  if cardinality(v_team)>0 or p_relation_type is not null or p_relation_id is not null then raise exception 'Unexpected case relation'; end if;
  if nullif(p_fields->>'Project','') not in ('Abott Fund','CUAMM Project','DONATION','EN Project','Goal 3','IMF','MSD','NEST 360','Placement','RAS') then raise exception 'Choose a listed project'; end if;
  if nullif(p_fields->>'Amount/Charges(Amount)','') is not null and (p_fields->>'Amount/Charges(Amount)') !~ '^[0-9]{1,13}(\.[0-9]{1,2})?$' then raise exception 'Enter a valid nonnegative amount'; end if;
  v_schedule:=nullif(p_fields->>'Service Schedule','')::date;
  v_kind:=case when subject='Installation' then 'installation' else 'service' end;
  if v_serial is not null then
   perform pg_advisory_xact_lock(hashtextextended('equipment-serial:'||p_product::text||':'||upper(v_serial),0));
   select * into v_asset from public.equipment_assets where product_id=p_product and upper(trim(serial_number))=upper(v_serial) for update;
   if found and (v_asset.organization_id<>p_organization or v_asset.status='retired' or
     (v_model is not null and v_asset.model is not null and lower(v_model)<>lower(v_asset.model))) then
    raise exception 'The recorded machine identity does not match this account and model';
   end if;
  end if;
  if v_asset.id is null then
   insert into public.equipment_assets(id,organization_id,product_id,model,serial_number,serial_unknown,status)
    values(gen_random_uuid(),p_organization,p_product,v_model,v_serial,v_serial is null,case when v_kind='installation' then 'pending_installation' else 'in_service' end) returning * into v_asset;
  end if;
  if exists(select 1 from public.service_cases where asset_id=v_asset.id and case_type=v_kind and source_case_id is null and status not in ('cancelled','completed')) then raise exception 'This machine already has an open job of this type'; end if;
  native_number:=(case when v_kind='installation' then 'INS-' else 'SRV-' end)||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.service_case_number_seq')::text,6,'0');
  insert into public.service_cases(id,case_number,case_type,asset_id,organization_id,site_organization_id,product_id,contact_id,site_location,
   project_name,problem_summary,intake_source,service_classification,task_code,created_by)
   values(p_id,native_number,v_kind,v_asset.id,p_organization,p_organization,p_product,p_contact,left(coalesce(v_org.location,''),300),
    trim(coalesce(p_fields->>'Project','')),trim(p_fields->>'Fault'),'customer_request',subject,nullif(btrim(p_fields->>'Task Code'),''),actor) returning * into v_case;
  insert into public.service_case_events(id,case_id,to_status,note,actor_user_id) values(gen_random_uuid(),p_id,'new','Service case opened',actor);
  v_case:=public.advance_service_case(p_id,v_case.version,'assign',p_owner,null,'Assigned from case intake');
  if v_schedule is not null then perform public.advance_service_case(p_id,v_case.version,'schedule',null,v_schedule,'Scheduled from case intake'); end if;
  stored:=stored||jsonb_strip_nulls(jsonb_build_object('Case Number',native_number,'Account Name',v_org.name,'Account Name Id',p_organization,
   'Product',v_product.name,'Product Id',p_product,'Contact',nullif(trim(concat_ws(' ',v_contact.first_name,v_contact.last_name)),''),'Contact Id',p_contact,
   'Model',coalesce(v_model,v_asset.model),'Status','Active'));
 else
  if p_contact is not null or subject is null or nullif(trim(p_fields->>'Description'),'') is null then raise exception 'Enter the task subject and description'; end if;
  if (p_relation_id is null)<>(p_relation_type is null) then raise exception 'Choose both a record type and a related record'; end if;
  if p_relation_type='Account' then
   select name,id into relation_label,relation_org from public.organizations where id=p_relation_id and deleted_at is null for share;
  elsif p_relation_type='Contact' then
   select trim(concat_ws(' ',c.first_name,c.last_name)),c.organization_id into relation_label,relation_org from public.contacts c
    join public.organizations o on o.id=c.organization_id and o.deleted_at is null where c.id=p_relation_id and c.deleted_at is null and c.status<>'incorrect' for share of c,o;
  elsif p_relation_type='Ticket' then
   select case_number,organization_id into relation_label,relation_org from public.service_cases where id=p_relation_id for share;
  elsif p_relation_type is not null then raise exception 'Choose an available related record type'; end if;
  if p_relation_id is not null and relation_label is null then raise exception 'Choose a current related record'; end if;
  if p_organization is not null and relation_org is not null and relation_org<>p_organization then raise exception 'Related record and company must belong to the same account'; end if;
  if p_organization is null and relation_org is not null then
   select * into strict v_org from public.organizations where id=relation_org and deleted_at is null for share;
  end if;
  if nullif(p_fields->>'Due Date','') is null or (p_fields->>'Due Date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then raise exception 'Choose the due date and time'; end if;
  v_due:=(p_fields->>'Due Date')::timestamp at time zone 'Africa/Dar_es_Salaam';
  if exists(select 1 from public.team_tasks where id=p_id) then raise exception 'Task request already exists'; end if;
  v_task:=public.save_team_task(p_id,0,subject,trim(p_fields->>'Description'),'normal',v_due,p_owner);
  native_number:=v_task.task_number;
  stored:=stored||jsonb_strip_nulls(jsonb_build_object('Task No',native_number,'Activity Status','Inprocess','Team',to_jsonb(team_names),
   'Related To Module',p_relation_type,'Related To',relation_label,'Related To Id',p_relation_id,
   'Company Name',v_org.name,'Product Name',v_product.name,'Product Id',p_product,'Due Date',v_due));
 end if;
 insert into public.service_engineering_entries(id,module,fields,organization_id,owner_id,team_ids,created_by,request_hash)
 values(p_id,p_module,stored,v_org.id,p_owner,v_team,actor,request_hash);
 return jsonb_build_object('origin','erp','source_module',p_module,'source_id',p_id,'source_number',native_number);
end $$;

revoke all on function public.service_engineering_roster(),public.service_engineering_case_choices(text),public.service_engineering_task_member(uuid),public.save_service_engineering_entry(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.service_engineering_roster(),public.service_engineering_case_choices(text),public.service_engineering_task_member(uuid),public.save_service_engineering_entry(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,uuid,jsonb) to authenticated;
commit;
