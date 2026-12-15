begin;

alter table public.service_cases
 add column service_classification text constraint service_case_classification_allowed check (service_classification in (
  'Installation','Marketing_PR','Repairs - Chargeable','Repairs - Contract','Repairs - Warranty',
  'Service - Chargeable','Service - Contract','Service - Warranty','Troubleshooting - Call','Parts and Accessories','Application Training'
 )),
 add column task_code text constraint service_case_task_code_valid check (
  length(task_code) between 1 and 80 and task_code=btrim(task_code) and task_code !~ '[[:cntrl:]]'
 );

-- A single RPC with trailing defaults also serves the original fifteen-argument callers.
-- Omit absent code keys from the request fingerprint so pre-migration retries still compare equal.
drop function public.create_service_intake(uuid,text,uuid,timestamptz,uuid,uuid,uuid,uuid,text,text,boolean,text,text,text,text);
create function public.create_service_intake(
 p_id uuid,p_case_type text,p_asset_id uuid,p_expected_asset_updated_at timestamptz,
 p_organization_id uuid,p_site_organization_id uuid,p_contact_id uuid,p_product_id uuid,
 p_model text,p_serial_number text,p_serial_unknown boolean,p_location text,p_project_name text,p_problem_summary text,p_source text,
 p_service_classification text default null,p_task_code text default null
) returns public.service_cases language plpgsql security definer set search_path=public,pg_temp as $$
declare v_asset public.equipment_assets; v_row public.service_cases; v_open public.service_cases; v_request jsonb; v_customer uuid; v_site uuid; v_number text; v_serial text:=nullif(trim(p_serial_number),'');
begin
 perform public.require_access('service');
 if p_id is null or p_case_type is null or p_case_type not in ('installation','service') then raise exception 'Choose installation or repair/service'; end if;
 if p_source is null or p_source not in ('third_party','legacy','distributor','customer_request') then raise exception 'Choose where this equipment came from'; end if;
 if length(trim(coalesce(p_problem_summary,''))) not between 2 and 4000 then raise exception 'Describe the requested work'; end if;
 if length(trim(coalesce(p_location,''))) not between 2 and 300 or length(coalesce(p_project_name,''))>200 then raise exception 'Enter the machine site or location'; end if;
 v_request:=jsonb_build_object('case_type',p_case_type,'asset_id',p_asset_id,'asset_updated_at',p_expected_asset_updated_at,
  'organization_id',p_organization_id,'site_organization_id',p_site_organization_id,'contact_id',p_contact_id,'product_id',p_product_id,
  'model',trim(coalesce(p_model,'')),'serial',v_serial,'serial_unknown',p_serial_unknown,'location',trim(p_location),
  'project',trim(coalesce(p_project_name,'')),'problem',trim(p_problem_summary),'source',p_source)
  ||jsonb_strip_nulls(jsonb_build_object('service_classification',p_service_classification,'task_code',nullif(btrim(p_task_code),'')));
 perform pg_advisory_xact_lock(hashtextextended('service-intake:'||p_id::text,0));
 select * into v_row from public.service_cases where id=p_id;
 if found then
  if v_row.created_by is distinct from auth.uid() or v_row.intake_request is distinct from v_request then raise exception 'This request was already saved with different details; refresh before continuing'; end if;
  return v_row;
 end if;
 if p_asset_id is not null then
  select * into v_asset from public.equipment_assets where id=p_asset_id for update;
  if not found or v_asset.status='retired' then raise exception 'Choose a current machine'; end if;
  if p_expected_asset_updated_at is null or v_asset.updated_at is distinct from p_expected_asset_updated_at then raise exception 'Machine details changed; refresh before continuing'; end if;
  if p_organization_id is distinct from v_asset.organization_id or p_product_id is distinct from v_asset.product_id
    or trim(coalesce(p_model,'')) is distinct from coalesce(v_asset.model,'') or v_serial is distinct from v_asset.serial_number or p_serial_unknown is distinct from v_asset.serial_unknown then
   raise exception 'Keep the existing machine identity and customer; choose the destination site separately';
  end if;
 else
  if p_product_id is null or not exists(select 1 from public.products where id=p_product_id and deleted_at is null) then raise exception 'Choose a current equipment product'; end if;
  if length(trim(coalesce(p_model,''))) not between 1 and 200 then raise exception 'Enter the equipment model'; end if;
  if p_serial_unknown is null or p_serial_unknown is distinct from (v_serial is null) or length(coalesce(v_serial,''))>200 then raise exception 'Enter the real serial number or explicitly mark it unknown'; end if;
  if v_serial is not null then
   perform pg_advisory_xact_lock(hashtextextended('equipment-serial:'||p_product_id::text||':'||upper(v_serial),0));
   if exists(select 1 from public.equipment_assets where product_id=p_product_id and upper(trim(serial_number))=upper(v_serial)) then raise exception 'This product and serial already identify a machine. Choose that existing machine'; end if;
  end if;
 end if;
 v_customer:=coalesce(v_asset.organization_id,p_organization_id);v_site:=coalesce(p_site_organization_id,v_customer);
 if v_customer is null or not exists(select 1 from public.organizations where id=v_customer and deleted_at is null)
  or not exists(select 1 from public.organizations where id=v_site and deleted_at is null) then raise exception 'Choose a current customer and destination site'; end if;
 if p_contact_id is not null and not exists(select 1 from public.contacts where id=p_contact_id and organization_id=v_site and deleted_at is null and status<>'incorrect') then raise exception 'Choose a current contact at the destination site'; end if;
 if p_asset_id is null then
  insert into public.equipment_assets(id,organization_id,product_id,model,serial_number,serial_unknown,installation_location,status)
  values(gen_random_uuid(),v_customer,p_product_id,trim(p_model),v_serial,p_serial_unknown,trim(p_location),case when p_case_type='installation' then 'pending_installation' else 'in_service' end) returning * into v_asset;
 end if;
 select * into v_open from public.service_cases where asset_id=v_asset.id and case_type=p_case_type
  and (p_case_type='installation' or source_case_id is null) and status not in ('completed','cancelled') order by created_at limit 1;
 if found then raise exception 'This machine already has open % job % (%). Open that job or cancel it first.',p_case_type,v_open.case_number,replace(v_open.status,'_',' '); end if;
 v_number:=case when p_case_type='installation' then 'INS-' else 'SRV-' end||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.service_case_number_seq')::text,6,'0');
 insert into public.service_cases(id,case_number,case_type,asset_id,organization_id,site_organization_id,contact_id,product_id,site_location,project_name,problem_summary,intake_source,intake_request,created_by,service_classification,task_code)
 values(p_id,v_number,p_case_type,v_asset.id,v_customer,p_site_organization_id,p_contact_id,v_asset.product_id,trim(p_location),trim(coalesce(p_project_name,'')),trim(p_problem_summary),p_source,v_request,auth.uid(),p_service_classification,nullif(btrim(p_task_code),'')) returning * into v_row;
 insert into public.service_case_events(id,case_id,to_status,note,actor_user_id) values(gen_random_uuid(),v_row.id,'new','Independent '||p_case_type||' request recorded ('||replace(p_source,'_',' ')||')',auth.uid());
 return v_row;
end $$;
revoke all on function public.create_service_intake(uuid,text,uuid,timestamptz,uuid,uuid,uuid,uuid,text,text,boolean,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_service_intake(uuid,text,uuid,timestamptz,uuid,uuid,uuid,uuid,text,text,boolean,text,text,text,text,text,text) to authenticated;

commit;
