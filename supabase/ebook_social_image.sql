alter table public.ebooks add column if not exists social_image_url text;
do $migration$
declare definition text; updated text;
begin
 if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='storefront_ebooks' and column_name='social_image_url') then
  definition := pg_get_viewdef('public.storefront_ebooks'::regclass,true);
  updated := regexp_replace(definition, 'e\.subscription_eligible([[:space:]]+FROM)', 'e.subscription_eligible, e.social_image_url\1', 'i');
  if updated = definition then raise exception 'Unexpected storefront_ebooks definition'; end if;
  execute 'create or replace view public.storefront_ebooks as ' || updated;
 end if;
end $migration$;
notify pgrst, 'reload schema';
