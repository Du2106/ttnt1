do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_settings'
  ) then
    alter publication supabase_realtime add table public.map_settings;
  end if;
end;
$$;
