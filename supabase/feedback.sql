-- 💬 Comentarios de la app (2026-12-03): errores, ideas y comentarios que manda la gente
-- desde «Enviar comentarios». Cualquiera puede ENVIAR (con o sin cuenta); nadie puede
-- LEER desde la app. Tú los ves en Supabase → Table Editor → feedback.
-- Ejecutar una vez en Supabase → SQL Editor → New query → pegar → Run.

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('error', 'mejora', 'otro')),
  message text not null check (char_length(message) between 3 and 5000),
  contact text check (char_length(contact) <= 200),
  section text check (char_length(section) <= 60),
  app text check (app in ('web', 'escritorio')),
  platform text check (char_length(platform) <= 250),
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  -- Para ti: márcalo cuando lo atiendas
  done boolean not null default false
);

alter table public.feedback enable row level security;

drop policy if exists "enviar comentarios" on public.feedback;
create policy "enviar comentarios" on public.feedback
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

-- Sin políticas de select/update/delete: desde la app nadie lee ni cambia nada.
grant insert on public.feedback to anon, authenticated;

create index if not exists feedback_created_idx on public.feedback (created_at desc);
