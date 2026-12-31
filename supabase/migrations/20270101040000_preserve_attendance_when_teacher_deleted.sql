-- Preserve attendance history when a teacher Auth account is permanently deleted.
alter table public.attendance alter column teacher_id drop not null;
alter table public.attendance drop constraint attendance_teacher_id_fkey;
alter table public.attendance add constraint attendance_teacher_id_fkey foreign key (teacher_id) references public.profiles(id) on delete set null;
