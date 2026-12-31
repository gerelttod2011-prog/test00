-- Ensure an attendance row cannot pair a student with a different class.
-- Existing production data was checked before applying: zero mismatched rows.
alter table public.students
  add constraint students_id_class_id_key unique (id, class_id);

alter table public.attendance
  add constraint attendance_student_class_fkey
  foreign key (student_id, class_id)
  references public.students (id, class_id)
  on delete cascade;
