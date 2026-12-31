-- Index the referencing columns for efficient attendance/student FK checks.
create index attendance_student_class_idx
  on public.attendance (student_id, class_id);
