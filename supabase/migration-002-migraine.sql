-- Steady update 2: migraine tracking (pain, symptoms, med name, more med types)
alter table public.events add column if not exists pain_level smallint check (pain_level is null or pain_level between 0 and 10);
alter table public.events add column if not exists symptoms text[] not null default '{}' check (cardinality(symptoms) <= 30);
alter table public.events add column if not exists med_name text check (med_name is null or char_length(med_name) <= 80);
alter table public.events drop constraint if exists events_med_check;
alter table public.events add constraint events_med_check check (med in ('None','Bridge med','Rescue med','Migraine med','Other med'));
