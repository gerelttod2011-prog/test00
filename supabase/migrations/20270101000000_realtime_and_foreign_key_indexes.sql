create index if not exists ai_logs_user_id_idx on public.ai_logs(user_id);
create index if not exists attendance_teacher_id_idx on public.attendance(teacher_id);
create index if not exists class_teachers_teacher_id_idx on public.class_teachers(teacher_id);

alter publication supabase_realtime add table
  public.profiles,
  public.classes,
  public.class_teachers,
  public.students,
  public.attendance,
  public.registration_requests,
  public.login_logs,
  public.ai_logs;
