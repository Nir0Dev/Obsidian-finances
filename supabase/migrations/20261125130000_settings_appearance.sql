-- Apariencia privada de categorías y plantillas. No modifica los valores existentes.
create function public.valid_finance_icon(p_icon text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_icon in (
    'cash','bank','wallet','other','food','debt','education','entertainment',
    'tax','clothing','health','utilities','groceries','subscriptions','transport','travel',
    'housing','investment','business','salary','income','expense','coffee','pizza',
    'beer','shopping-bag','bus','bike','fuel','plane','building-2','wifi',
    'phone','wrench','hammer','stethoscope','dumbbell','baby','paw-print','dog',
    'gamepad-2','music','film','ticket','book-open','diploma','laptop','trending-up',
    'candlestick-chart','bitcoin','coins','gem','vault','package','piggy-bank','credit-card',
    'moneybag','landmark','gift','sparkles','scissors','sun','umbrella','circle-plus',
    'circle-ellipsis','wine','delivery','ice-cream-cone','car-front','train-front','hotel','key',
    'lamp','flower','flame','droplet','tv','pill','tooth','football',
    'cat','party-popper','hand-coins','percent'
  );
$$;
create function public.valid_finance_icon_color(p_color text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_color in (
    '#c0392b','#e34948','#eb6834','#9c6a3c','#eda100','#c98500','#6f9a1c','#008300',
    '#1baf7a','#0f9b8e','#127a74','#0d9ec4','#1565a8','#3987e5','#2a78d6','#4a3aa7',
    '#9085e9','#7a3fc1','#b7338e','#d55181','#e87ba4','#5c6f85','#898781','#52514e'
  );
$$;
revoke all on function public.valid_finance_icon(text), public.valid_finance_icon_color(text) from public, anon;
grant execute on function public.valid_finance_icon(text), public.valid_finance_icon_color(text) to authenticated;

alter table public.categories
  add column icon text check (icon is null or public.valid_finance_icon(icon)),
  add column icon_color text check (icon_color is null or public.valid_finance_icon_color(icon_color));

create table public.account_template_preferences (
  user_id text not null default (auth.jwt()->>'sub'),
  kind text not null check (kind in ('cash','bank','wallet','other')),
  name text not null check (length(btrim(name)) between 1 and 120),
  icon text not null check (public.valid_finance_icon(icon)),
  icon_color text not null check (public.valid_finance_icon_color(icon_color)),
  primary key (user_id, kind)
);
alter table public.account_template_preferences enable row level security;
revoke all on public.account_template_preferences from public, anon;
grant select, insert, update on public.account_template_preferences to authenticated;
create policy account_template_preferences_select on public.account_template_preferences
  for select to authenticated using (user_id = (select auth.jwt()->>'sub'));
create policy account_template_preferences_insert on public.account_template_preferences
  for insert to authenticated with check (user_id = (select auth.jwt()->>'sub'));
create policy account_template_preferences_update on public.account_template_preferences
  for update to authenticated using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));

-- La clave foránea de movimientos debe aplazar su comprobación durante el cambio atómico de tipo.
alter table public.transactions drop constraint transactions_category_fkey;
alter table public.transactions add constraint transactions_category_fkey
  foreign key (user_id, category_id, kind)
  references public.categories (user_id, id, kind) on delete restrict
  deferrable initially immediate;

create function public.update_category_with_movements(
  p_category_id uuid, p_name text, p_kind text, p_icon text,
  p_icon_color text, p_confirm_type_change boolean
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id text := auth.jwt()->>'sub';
  old_kind text;
  changed_count integer := 0;
begin
  if owner_id is null or owner_id = '' then
    raise exception 'Authenticated Clerk identity required' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 120
     or p_kind is null or p_kind not in ('income','expense')
     or p_icon is null or not public.valid_finance_icon(p_icon)
     or p_icon_color is null or not public.valid_finance_icon_color(p_icon_color) then
    raise exception 'Invalid category input' using errcode = '22023';
  end if;

  select kind into old_kind from public.categories
  where id = p_category_id and user_id = owner_id for update;
  if not found then raise exception 'Category not found' using errcode = 'P0002'; end if;

  if old_kind <> p_kind then
    if p_confirm_type_change is not true then
      raise exception 'Type change requires confirmation' using errcode = 'P0001';
    end if;
    set constraints public.transactions_category_fkey deferred;
  end if;

  update public.categories set name = btrim(p_name), kind = p_kind,
    icon = p_icon, icon_color = p_icon_color
  where id = p_category_id and user_id = owner_id;

  if old_kind <> p_kind then
    update public.transactions set kind = p_kind
    where user_id = owner_id and category_id = p_category_id and kind = old_kind;
    get diagnostics changed_count = row_count;
  end if;
  return changed_count;
end;
$$;
revoke all on function public.update_category_with_movements(uuid,text,text,text,text,boolean) from public, anon;
grant execute on function public.update_category_with_movements(uuid,text,text,text,text,boolean) to authenticated;
notify pgrst, 'reload schema';
