-- =====================================================================
-- CODELIX OMS — RUN THIS ONCE IN SUPABASE (SQL Editor → New query → Run)
-- = notifications.sql + security.sql + work.sql in the right order.
-- Safe to run again if needed.
--
-- Partner emails are already filled in (PART 2 → STEP 2). Just paste and Run.
-- =====================================================================

-- ######################## PART 1: notifications ########################
  -- ================================================================
  -- Codelix CRM — Notifications module (in-app + email trigger log)
  -- Run this in: Supabase Dashboard → SQL Editor → New query
  -- Safe to run on an existing database.
  -- ================================================================

  create table if not exists notifications (
    id           uuid primary key default gen_random_uuid(),
    recipient_id text not null,            -- employee.id or partner name
    recipient_kind text not null,          -- 'partner' | 'employee'
    type         text default 'task',      -- 'task' | ... (future: chat, project, etc.)
    title        text not null,
    body         text,
    task_id      uuid references tasks(id) on delete cascade,
    read         boolean default false,
    created_at   timestamptz default now()
  );

  create index if not exists notifications_recipient_idx on notifications (recipient_kind, recipient_id, created_at desc);

  -- Row level security — matches the rest of the schema (public full access)
  alter table notifications enable row level security;

  do $$
  begin
    if not exists (
      select 1 from pg_policies where tablename = 'notifications' and policyname = 'Public full access'
    ) then
      create policy "Public full access" on notifications for all using (true) with check (true);
    end if;
  end $$;

  -- Live updates: push new notifications instantly to whoever is signed in.
  do $$
  begin
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table notifications;
    end if;
  end $$;

  -- ================================================================
  -- Trigger: on task insert/update, queue an email by calling the
  -- `send-task-email` Edge Function via pg_net (async HTTP call).
  -- This requires the `pg_net` extension (enabled by default on most
  -- Supabase projects) and two Postgres settings (set them once, see
  -- supabase/README-notifications.md for the exact commands):
  --   app.settings.edge_function_url
  --   app.settings.service_role_key
  -- If you skip this trigger, in-app notifications still work fully —
  -- only outbound email is skipped.
  -- ================================================================

  create extension if not exists pg_net;

  create or replace function notify_task_email() returns trigger as $$
  declare
    url text := current_setting('app.settings.edge_function_url', true);
    key text := current_setting('app.settings.service_role_key', true);
  begin
    if url is null or key is null then
      return coalesce(new, old);
    end if;

    perform net.http_post(
      url := url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
      body := jsonb_build_object(
        'type', tg_op,
        'task', to_jsonb(new)
      )
    );
    return new;
  end;
  $$ language plpgsql security definer;

  drop trigger if exists trg_notify_task_email on tasks;
  create trigger trg_notify_task_email
    after insert or update on tasks
    for each row execute function notify_task_email();


-- ######################## PART 2: security ########################
-- ================================================================
-- Codelix OMS — SECURITY LOCKDOWN  (run ONCE, after all other .sql files)
-- Supabase Dashboard → SQL Editor → New query → paste → Run
--
-- What this does
--   1. Creates `app_users`: the ONLY list of people allowed into the app.
--      Anyone who can log in but has no row here gets nothing.
--   2. Removes every "Public full access" policy (until now anyone on the
--      internet holding the public anon key could read/edit/delete all data,
--      including client credentials and employee bank details).
--   3. Partners: full access to everything.
--      Employees: only what `permissions` grants, and only their own rows
--      (their tasks, their chat channels, their notifications).
--      New employees get NO access by default.
--   4. Only "access admins" (Bhargav + Manas) can change anyone's access.
--
-- BEFORE RUNNING: put the 4 partners' login emails in STEP 2 below.
-- ================================================================

-- ── STEP 1: app_users table ──────────────────────────────────────
create table if not exists app_users (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  email                text unique not null,
  role                 text not null check (role in ('partner', 'employee')),
  display_name         text,
  employee_id          uuid references employees(id) on delete cascade,
  is_access_admin      boolean not null default false,
  -- { "<module>": ["view","create","edit","delete"] }  — empty = no access
  permissions          jsonb not null default '{}'::jsonb,
  must_change_password boolean not null default false,
  created_at           timestamptz default now()
);

alter table app_users enable row level security;

-- ── STEP 2: seed existing logins ─────────────────────────────────
-- Employees: any auth user whose email matches an employee record.
-- Existing employees keep what they can do today (Tasks + Chat) so nothing
-- breaks; anyone added from now on starts with NO access.
insert into app_users (user_id, email, role, display_name, employee_id, permissions)
select u.id, lower(u.email), 'employee', e.name, e.id,
       '{"tasks":["view","create","edit","delete"],"chat":["view","create"]}'::jsonb
from auth.users u
join employees e on lower(e.email) = lower(u.email)
on conflict (user_id) do nothing;

-- Partners: ONLY the emails listed here. Any other login gets no access.
-- ⚠️  Replace the four emails with the partners' real login emails.
--     is_access_admin = true → can change employee access (Bhargav, Manas).
insert into app_users (user_id, email, role, display_name, is_access_admin)
select u.id, lower(u.email), 'partner', p.name, p.admin
from (values
  ('bhargav.codelix@gmail.com',        'Bhargav Thesiya',   true),
  ('bhargavthesiya11@gmail.com',       'Bhargav Thesiya',   true),
  ('manasvadodaria.codelix@gmail.com', 'Manas Vadodaria',   true),
  ('kushal.mungalpara@gmail.com',      'Kushal Mungalpara', false),
  ('kushal.munglpara@gmail.com',       'Kushal Mungalpara', false),
  ('prince.codelix@gmail.com',         'Prince Padariya',   false)
) as p(email, name, admin)
join auth.users u on lower(u.email) = lower(p.email)
on conflict (user_id) do update
  set role = 'partner', display_name = excluded.display_name, is_access_admin = excluded.is_access_admin;

-- ── STEP 4: helper functions (used by every policy) ──────────────
-- SECURITY DEFINER so they can read app_users/employees without recursion.
-- setof: returns ZERO rows (not a row of nulls) for unknown users.
drop function if exists app_me();
create or replace function app_me() returns setof app_users
language sql stable security definer set search_path = public as $$
  select a.* from app_users a
  left join employees e on e.id = a.employee_id
  where a.user_id = auth.uid()
    -- an inactive employee is treated as having no account at all
    and (a.role = 'partner' or coalesce(e.status, 'Active') = 'Active')
$$;

create or replace function is_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'partner' from app_me()), false)
$$;

create or replace function is_access_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_access_admin and role = 'partner' from app_me()), false)
$$;

create or replace function is_app_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_me())
$$;

create or replace function my_employee_id() returns text
language sql stable security definer set search_path = public as $$
  select employee_id::text from app_me()
$$;

create or replace function my_display_name() returns text
language sql stable security definer set search_path = public as $$
  -- employees: always their current name in the employees table
  select coalesce(e.name, a.display_name)
  from app_me() a left join employees e on e.id = a.employee_id
$$;

-- has_perm('tasks','edit') → partners always true; employees per permissions
create or replace function has_perm(module text, action text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select role = 'partner' or coalesce(permissions -> module ? action, false)
    from app_me()
  ), false)
$$;

-- Is the current employee a member of this chat channel?
create or replace function is_channel_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_channels c
    where c.id = cid
      and c.members @> jsonb_build_array(jsonb_build_object('kind', 'employee', 'id', my_employee_id()))
  )
$$;

-- Directory of people / projects for pickers (names only, no salary/bank).
create or replace function team_directory()
returns table (id uuid, name text, role text, status text)
language sql stable security definer set search_path = public as $$
  select e.id, e.name, e.role, e.status from employees e where is_app_user() order by e.name
$$;

-- (work.sql later replaces this with a richer version; don't overwrite it on re-run)
do $outer$
begin
  if not exists (select 1 from pg_proc where proname = 'project_directory') then
    execute $f$
create or replace function project_directory()
returns table (id uuid, project_name text, client_name text)
language sql stable security definer set search_path = public as $body$
  select p.id, p.project_name, p.client_name from projects p where is_app_user() order by p.project_name
$body$;
    $f$;
  end if;
end $outer$;

-- Lets a user clear their own "must change password" flag after changing it.
create or replace function clear_must_change_password() returns void
language sql security definer set search_path = public as $$
  update app_users set must_change_password = false where user_id = auth.uid()
$$;

revoke all on function team_directory(), project_directory(), clear_must_change_password() from anon;

-- ── STEP 5: drop every open policy ───────────────────────────────
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public' and policyname = 'Public full access'
  loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

-- ── STEP 6: partner-only tables ──────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array[
    'clients','transactions','settings','projects','existing_projects','credentials',
    'partner_salaries','partner_drawings','project_updates','audit_log'
  ] loop
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t) then
      execute format('drop policy if exists "partners_all" on %I', t);
      execute format('create policy "partners_all" on %I for all to authenticated using (is_partner()) with check (is_partner())', t);
    end if;
  end loop;
end $$;

-- employees: partners full; an employee can read only their own record
drop policy if exists "partners_all" on employees;
create policy "partners_all" on employees for all to authenticated
  using (is_partner()) with check (is_partner());
drop policy if exists "employee_self_read" on employees;
create policy "employee_self_read" on employees for select to authenticated
  using (id::text = my_employee_id());

-- ── STEP 7: app_users ────────────────────────────────────────────
drop policy if exists "self_read" on app_users;
create policy "self_read" on app_users for select to authenticated
  using (user_id = auth.uid() or is_partner());
drop policy if exists "access_admin_write" on app_users;
create policy "access_admin_write" on app_users for all to authenticated
  using (is_access_admin()) with check (is_access_admin());

-- ── STEP 8: tasks ────────────────────────────────────────────────
-- An employee sees a task if assigned to it or they reported it.
create or replace function task_is_mine(assignees jsonb, reporter text) returns boolean
language sql stable security definer set search_path = public as $$
  select assignees @> jsonb_build_array(jsonb_build_object('kind', 'employee', 'id', my_employee_id()))
      or (reporter is not null and reporter = my_display_name())
$$;

drop policy if exists "tasks_select" on tasks;
create policy "tasks_select" on tasks for select to authenticated
  using (is_partner() or (has_perm('tasks','view') and task_is_mine(assignees, reporter)));
drop policy if exists "tasks_insert" on tasks;
create policy "tasks_insert" on tasks for insert to authenticated
  with check (is_partner() or (has_perm('tasks','create') and reporter = my_display_name()));
drop policy if exists "tasks_update" on tasks;
create policy "tasks_update" on tasks for update to authenticated
  using (is_partner() or (has_perm('tasks','edit') and task_is_mine(assignees, reporter)))
  with check (is_partner() or has_perm('tasks','edit'));
drop policy if exists "tasks_delete" on tasks;
create policy "tasks_delete" on tasks for delete to authenticated
  using (is_partner() or (has_perm('tasks','delete') and reporter = my_display_name()));

-- ── STEP 9: chat ─────────────────────────────────────────────────
drop policy if exists "channels_select" on chat_channels;
create policy "channels_select" on chat_channels for select to authenticated
  using (is_partner() or (has_perm('chat','view') and is_channel_member(id)));
drop policy if exists "channels_insert" on chat_channels;
create policy "channels_insert" on chat_channels for insert to authenticated
  with check (is_partner() or (has_perm('chat','create')
    and members @> jsonb_build_array(jsonb_build_object('kind','employee','id',my_employee_id()))));
drop policy if exists "channels_update" on chat_channels;
create policy "channels_update" on chat_channels for update to authenticated
  using (is_partner() or (has_perm('chat','view') and is_channel_member(id)))
  with check (is_partner() or has_perm('chat','view'));
drop policy if exists "channels_delete" on chat_channels;
create policy "channels_delete" on chat_channels for delete to authenticated
  using (is_partner());

drop policy if exists "messages_select" on chat_messages;
create policy "messages_select" on chat_messages for select to authenticated
  using (is_partner() or (has_perm('chat','view') and is_channel_member(channel_id)));
drop policy if exists "messages_insert" on chat_messages;
create policy "messages_insert" on chat_messages for insert to authenticated
  with check (is_partner() or (has_perm('chat','view') and is_channel_member(channel_id)
    and sender_kind = 'employee' and sender_id = my_employee_id()));
drop policy if exists "messages_delete" on chat_messages;
create policy "messages_delete" on chat_messages for delete to authenticated
  using (is_partner() or (sender_kind = 'employee' and sender_id = my_employee_id()));

-- ── STEP 10: notifications (only if the table exists) ─────────────
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='notifications') then
    execute 'drop policy if exists "notif_select" on notifications';
    execute $p$create policy "notif_select" on notifications for select to authenticated
      using (is_partner() or (recipient_kind = 'employee' and recipient_id = my_employee_id()))$p$;
    execute 'drop policy if exists "notif_update" on notifications';
    execute $p$create policy "notif_update" on notifications for update to authenticated
      using (is_partner() or (recipient_kind = 'employee' and recipient_id = my_employee_id()))$p$;
    execute 'drop policy if exists "notif_insert" on notifications';
    execute $p$create policy "notif_insert" on notifications for insert to authenticated
      with check (is_app_user())$p$;
    execute 'drop policy if exists "notif_delete" on notifications';
    execute $p$create policy "notif_delete" on notifications for delete to authenticated
      using (is_partner())$p$;
  end if;
end $$;

-- ── STEP 11: file storage (bucket "project-updates") ─────────────
-- Files stay readable by their public link (needed for <img> previews),
-- but only signed-in app users can upload, and only partners or the
-- uploader can delete.
drop policy if exists "Public full access to project-updates" on storage.objects;
drop policy if exists "app_upload_project_updates" on storage.objects;
create policy "app_upload_project_updates" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-updates' and is_app_user());
drop policy if exists "app_modify_project_updates" on storage.objects;
create policy "app_modify_project_updates" on storage.objects for update to authenticated
  using (bucket_id = 'project-updates' and (is_partner() or owner = auth.uid()));
drop policy if exists "app_delete_project_updates" on storage.objects;
create policy "app_delete_project_updates" on storage.objects for delete to authenticated
  using (bucket_id = 'project-updates' and (is_partner() or owner = auth.uid()));

-- ── STEP 12: review ──────────────────────────────────────────────
-- Should show exactly 4 partners (2 with is_access_admin = true) + your employees.
-- (review query moved to the end of this file)


-- ######################## PART 3: work module ########################
-- ================================================================
-- Codelix OMS — WORK MODULE (Jira-style projects, sprints, time tracking)
-- Run AFTER security.sql.  Safe to re-run.
--
-- Adds
--   • projects.key         short code used in task keys (e.g. VED-12)
--   • tasks: project_id, parent_id (epic / subtask), sprint_id, story points,
--            estimate, start date, watchers, checklist, links
--   • sprints              per-project sprints (planned → active → completed)
--   • time_logs            hours logged against tasks (timesheets)
--   • task_activity        full change history, written by the database
--   • per-project task numbering, quieter task e-mails
-- Employees see a project only if they are on its team (projects.assigned_employees)
-- AND were given the "projects" permission in Users & Access.
-- ================================================================

-- ── 1. projects.key ──────────────────────────────────────────────
alter table projects add column if not exists key text;

do $$
declare p record; base text; k text; n int;
begin
  for p in select id, project_name from projects where key is null or key = '' order by created_at loop
    base := upper(left(regexp_replace(coalesce(p.project_name, 'PRJ'), '[^A-Za-z]', '', 'g'), 3));
    if length(base) < 2 then base := 'PRJ'; end if;
    k := base; n := 1;
    while exists (select 1 from projects where key = k) loop n := n + 1; k := base || n; end loop;
    update projects set key = k where id = p.id;
  end loop;
end $$;

create unique index if not exists projects_key_uidx on projects (key);

-- ── 2. tasks: new columns ────────────────────────────────────────
alter table tasks add column if not exists project_id     uuid references projects(id) on delete set null;
alter table tasks add column if not exists parent_id      uuid references tasks(id) on delete cascade;
alter table tasks add column if not exists story_points   numeric;
alter table tasks add column if not exists estimate_hours numeric;
alter table tasks add column if not exists start_date     text;
alter table tasks add column if not exists watchers       jsonb default '[]'::jsonb;   -- [{ id, name, kind }]
alter table tasks add column if not exists checklist      jsonb default '[]'::jsonb;   -- [{ id, text, done }]
alter table tasks add column if not exists links          jsonb default '[]'::jsonb;   -- [{ type: 'blocks'|'blocked_by'|'relates', taskId }]
alter table tasks add column if not exists updated_at     timestamptz default now();

-- link existing tasks to projects by name, numbering them 1, 2, 3… per project
-- in their original order (so CLX-7 in "Vedora" becomes e.g. VED-3)
do $$
declare r record; nxt int;
begin
  if exists (select 1 from pg_trigger where tgname = 'trg_tasks_renumber') then
    alter table tasks disable trigger trg_tasks_renumber;
  end if;
  for r in select distinct p.id as pid, p.project_name as pname
           from tasks t join projects p on p.project_name = t.project_name
           where t.project_id is null loop
    select coalesce(max(task_no), 0) into nxt from tasks where project_id = r.pid;
    update tasks t set project_id = r.pid, task_no = nxt + s.rn
    from (select id, row_number() over (order by task_no nulls last, created_at) as rn
          from tasks where project_id is null and project_name = r.pname) s
    where t.id = s.id;
  end loop;
  if exists (select 1 from pg_trigger where tgname = 'trg_tasks_renumber') then
    alter table tasks enable trigger trg_tasks_renumber;
  end if;
end $$;

create index if not exists tasks_project_idx on tasks (project_id);
create index if not exists tasks_parent_idx  on tasks (parent_id);

-- ── 3. sprints ───────────────────────────────────────────────────
create table if not exists sprints (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  name        text not null,
  goal        text,
  start_date  text,
  end_date    text,
  status      text not null default 'planned' check (status in ('planned', 'active', 'completed')),
  completed_at timestamptz,
  created_at  timestamptz default now()
);
alter table tasks add column if not exists sprint_id uuid references sprints(id) on delete set null;
create index if not exists tasks_sprint_idx on tasks (sprint_id);

-- ── 4. time logs ─────────────────────────────────────────────────
create table if not exists time_logs (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid references tasks(id) on delete cascade,
  project_id  uuid references projects(id) on delete set null,
  person_kind text not null,          -- 'partner' | 'employee'
  person_id   text not null,          -- employee id or partner name
  person_name text not null,
  minutes     integer not null check (minutes > 0 and minutes <= 24 * 60),
  log_date    text not null,          -- YYYY-MM-DD
  note        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz default now()
);
create index if not exists time_logs_person_idx on time_logs (person_kind, person_id, log_date);
create index if not exists time_logs_task_idx on time_logs (task_id);

-- ── 5. activity history ──────────────────────────────────────────
create table if not exists task_activity (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references tasks(id) on delete cascade,
  actor      text,
  action     text not null,           -- created | changed | commented | logged
  field      text,
  from_value text,
  to_value   text,
  created_at timestamptz default now()
);
create index if not exists task_activity_task_idx on task_activity (task_id, created_at);

-- ── 6. triggers ──────────────────────────────────────────────────
-- Per-project numbering: VED-1, VED-2 …  (tasks without a project keep CLX-n)
create or replace function tasks_assign_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.task_no is null then
    if new.project_id is not null then
      perform pg_advisory_xact_lock(hashtext(new.project_id::text));
      select coalesce(max(task_no), 0) + 1 into new.task_no from tasks where project_id = new.project_id;
    else
      perform pg_advisory_xact_lock(hashtext('no-project'));
      select coalesce(max(task_no), 0) + 1 into new.task_no from tasks where project_id is null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_tasks_number on tasks;
create trigger trg_tasks_number before insert on tasks for each row execute function tasks_assign_number();

-- Moving a task to another project gives it that project's next number
create or replace function tasks_renumber_on_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.project_id is distinct from old.project_id then
    if new.project_id is not null then
      perform pg_advisory_xact_lock(hashtext(new.project_id::text));
      select coalesce(max(task_no), 0) + 1 into new.task_no from tasks where project_id = new.project_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_tasks_renumber on tasks;
create trigger trg_tasks_renumber before update on tasks for each row execute function tasks_renumber_on_move();

-- History: who changed what (cannot be faked from the browser)
create or replace function tasks_log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(my_display_name(), 'System');
begin
  if tg_op = 'INSERT' then
    insert into task_activity (task_id, actor, action) values (new.id, who, 'created');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'status', old.status, new.status);
  end if;
  if new.priority is distinct from old.priority then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'priority', old.priority, new.priority);
  end if;
  if new.assignees is distinct from old.assignees then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'assignees',
      (select string_agg(x->>'name', ', ') from jsonb_array_elements(coalesce(old.assignees, '[]')) x),
      (select string_agg(x->>'name', ', ') from jsonb_array_elements(coalesce(new.assignees, '[]')) x));
  end if;
  if new.due_date is distinct from old.due_date then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'due date', old.due_date, new.due_date);
  end if;
  if new.sprint_id is distinct from old.sprint_id then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'sprint',
      (select name from sprints where id = old.sprint_id), (select name from sprints where id = new.sprint_id));
  end if;
  if new.title is distinct from old.title then
    insert into task_activity (task_id, actor, action, field, from_value, to_value) values (new.id, who, 'changed', 'title', old.title, new.title);
  end if;
  if jsonb_array_length(coalesce(new.comments, '[]')) > jsonb_array_length(coalesce(old.comments, '[]')) then
    insert into task_activity (task_id, actor, action) values (new.id, who, 'commented');
  end if;
  return new;
end $$;
drop trigger if exists trg_tasks_activity on tasks;
create trigger trg_tasks_activity after insert or update on tasks for each row execute function tasks_log_activity();

-- E-mail only on real changes (new task, status, assignees) — not on every drag/reorder
do $$
begin
  if exists (select 1 from pg_proc where proname = 'notify_task_email') then
    execute 'drop trigger if exists trg_notify_task_email on tasks';
    execute 'create trigger trg_notify_task_email after insert or update of status, assignees on tasks
             for each row execute function notify_task_email()';
  end if;
end $$;

-- ── 7. helper functions ──────────────────────────────────────────
-- Projects the current employee is on (team = projects.assigned_employees)
create or replace function my_project_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from projects p
  where my_employee_id() is not null
    and p.assigned_employees @> jsonb_build_array(jsonb_build_object('id', my_employee_id()))
$$;

create or replace function can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_partner() or (pid is not null and has_perm('projects', 'view') and pid in (select my_project_ids()))
$$;

-- Is the current employee on this project's team? (no permission needed —
-- used so people can create / move tasks in projects they work on)
create or replace function on_project_team(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_partner() or (pid is not null and pid in (select my_project_ids()))
$$;

-- Directory now carries key, team and dates; employees only get their projects
drop function if exists project_directory();
create or replace function project_directory()
returns table (id uuid, project_name text, client_name text, key text, status text,
               start_date text, due_date text, members jsonb)
language sql stable security definer set search_path = public as $$
  select p.id, p.project_name, p.client_name, p.key, p.status, p.start_date, p.due_date,
         coalesce(p.assigned_employees, '[]'::jsonb)
  from projects p
  where is_partner() or p.id in (select my_project_ids())
  order by p.project_name
$$;
revoke all on function project_directory() from anon;

-- ── 8. RLS: tasks (adds "my project's tasks" for team members) ────
create or replace function task_visible(pid uuid, assignees jsonb, reporter text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_partner()
      or (has_perm('tasks', 'view') and task_is_mine(assignees, reporter))
      or (has_perm('tasks', 'view') and can_see_project(pid))
$$;

drop policy if exists "tasks_select" on tasks;
create policy "tasks_select" on tasks for select to authenticated
  using (task_visible(project_id, assignees, reporter));
drop policy if exists "tasks_insert" on tasks;
create policy "tasks_insert" on tasks for insert to authenticated
  with check (is_partner() or (has_perm('tasks','create') and reporter = my_display_name()
    and (project_id is null or on_project_team(project_id))));
drop policy if exists "tasks_update" on tasks;
create policy "tasks_update" on tasks for update to authenticated
  using (is_partner() or (has_perm('tasks','edit') and task_visible(project_id, assignees, reporter)))
  with check (is_partner() or (has_perm('tasks','edit') and (project_id is null or on_project_team(project_id))));

-- ── 9. RLS: sprints ──────────────────────────────────────────────
alter table sprints enable row level security;
drop policy if exists "sprints_select" on sprints;
create policy "sprints_select" on sprints for select to authenticated using (can_see_project(project_id));
drop policy if exists "sprints_write" on sprints;
create policy "sprints_write" on sprints for all to authenticated
  using (is_partner() or (has_perm('projects','edit') and can_see_project(project_id)))
  with check (is_partner() or (has_perm('projects','edit') and can_see_project(project_id)));

-- ── 10. RLS: time logs ───────────────────────────────────────────
alter table time_logs enable row level security;
drop policy if exists "time_select" on time_logs;
create policy "time_select" on time_logs for select to authenticated
  using (is_partner() or (person_kind = 'employee' and person_id = my_employee_id()));
drop policy if exists "time_insert" on time_logs;
create policy "time_insert" on time_logs for insert to authenticated
  with check (is_partner() or (has_perm('timesheet','create') and person_kind = 'employee' and person_id = my_employee_id()));
drop policy if exists "time_modify" on time_logs;
create policy "time_modify" on time_logs for update to authenticated
  using (is_partner() or (person_kind = 'employee' and person_id = my_employee_id()))
  with check (is_partner() or (person_kind = 'employee' and person_id = my_employee_id()));
drop policy if exists "time_delete" on time_logs;
create policy "time_delete" on time_logs for delete to authenticated
  using (is_partner() or (person_kind = 'employee' and person_id = my_employee_id()));

-- ── 11. RLS: activity (read = can see the task; written by trigger only) ─
alter table task_activity enable row level security;
drop policy if exists "activity_select" on task_activity;
create policy "activity_select" on task_activity for select to authenticated
  using (exists (select 1 from tasks t where t.id = task_id));   -- tasks RLS applies here

-- ── 12. access-change log readable by access admins ──────────────
-- (audit_log is partner-only already; nothing to add)

-- ── 13. live board updates (Realtime respects the RLS rules above) ──
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime add table tasks;
  end if;
end $$;




-- ######################## RESULT: who can use the app ########################
-- Expect: 4 partners (Bhargav + Manas with is_access_admin = true) + your employees.
select email, role, display_name, is_access_admin, permissions from app_users order by role, email;
