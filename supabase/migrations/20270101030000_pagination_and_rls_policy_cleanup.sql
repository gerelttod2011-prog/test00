-- Make the migration safe to re-run if SQL was previously applied manually.
drop policy if exists profiles_admin_insert on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
drop policy if exists profiles_admin_delete on public.profiles;
drop policy if exists classes_admin_insert on public.classes;
drop policy if exists classes_admin_update on public.classes;
drop policy if exists classes_admin_delete on public.classes;
drop policy if exists class_teachers_admin_insert on public.class_teachers;
drop policy if exists class_teachers_admin_update on public.class_teachers;
drop policy if exists class_teachers_admin_delete on public.class_teachers;
drop policy if exists students_admin_insert on public.students;
drop policy if exists students_admin_update on public.students;
drop policy if exists students_admin_delete on public.students;
drop policy if exists attendance_insert_admin_or_assigned_teacher on public.attendance;
drop policy if exists attendance_update_admin_or_assigned_teacher on public.attendance;
drop policy if exists attendance_admin_delete on public.attendance;
drop policy if exists registration_insert_own_or_admin on public.registration_requests;
drop policy if exists registration_admin_update on public.registration_requests;
drop policy if exists registration_admin_delete on public.registration_requests;
-- Remove overlapping permissive RLS policies without widening access.
-- Admin ALL policies previously overlapped with role-specific policies.

-- Profiles
drop policy if exists profiles_admin_manage on public.profiles;
drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy profiles_admin_insert on public.profiles
  for insert to authenticated with check ((select private.is_admin()));
create policy profiles_admin_update on public.profiles
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy profiles_admin_delete on public.profiles
  for delete to authenticated using ((select private.is_admin()));

-- Classes
drop policy if exists classes_admin_manage on public.classes;
drop policy if exists classes_read_active_assigned_or_admin on public.classes;
create policy classes_read_active_assigned_or_admin on public.classes
  for select to authenticated
  using ((select private.is_admin()) or ((select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = classes.id and ct.teacher_id = (select auth.uid())
  )));
create policy classes_admin_insert on public.classes
  for insert to authenticated with check ((select private.is_admin()));
create policy classes_admin_update on public.classes
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy classes_admin_delete on public.classes
  for delete to authenticated using ((select private.is_admin()));

-- Class/teacher assignments
drop policy if exists class_teachers_admin_manage on public.class_teachers;
drop policy if exists class_teachers_read_self_or_admin on public.class_teachers;
create policy class_teachers_read_self_or_admin on public.class_teachers
  for select to authenticated using (teacher_id = (select auth.uid()) or (select private.is_admin()));
create policy class_teachers_admin_insert on public.class_teachers
  for insert to authenticated with check ((select private.is_admin()));
create policy class_teachers_admin_update on public.class_teachers
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy class_teachers_admin_delete on public.class_teachers
  for delete to authenticated using ((select private.is_admin()));

-- Students
drop policy if exists students_admin_manage on public.students;
drop policy if exists students_read_assigned_or_admin on public.students;
create policy students_read_assigned_or_admin on public.students
  for select to authenticated
  using ((select private.is_admin()) or ((select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = students.class_id and ct.teacher_id = (select auth.uid())
  )));
create policy students_admin_insert on public.students
  for insert to authenticated with check ((select private.is_admin()));
create policy students_admin_update on public.students
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy students_admin_delete on public.students
  for delete to authenticated using ((select private.is_admin()));

-- Attendance: combine admin and assigned-teacher permissions into one policy per action.
drop policy if exists attendance_admin_manage on public.attendance;
drop policy if exists attendance_read_assigned_or_admin on public.attendance;
drop policy if exists attendance_teacher_insert_assigned on public.attendance;
drop policy if exists attendance_teacher_update_assigned on public.attendance;
create policy attendance_read_assigned_or_admin on public.attendance
  for select to authenticated
  using ((select private.is_admin()) or ((select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
  )));
create policy attendance_insert_admin_or_assigned_teacher on public.attendance
  for insert to authenticated
  with check ((select private.is_admin()) or (teacher_id = (select auth.uid()) and (select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
  )));
create policy attendance_update_admin_or_assigned_teacher on public.attendance
  for update to authenticated
  using ((select private.is_admin()) or (teacher_id = (select auth.uid()) and (select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
  )))
  with check ((select private.is_admin()) or (teacher_id = (select auth.uid()) and (select private.is_active_user()) and exists (
    select 1 from public.class_teachers ct where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
  )));
create policy attendance_admin_delete on public.attendance
  for delete to authenticated using ((select private.is_admin()));

-- Registration requests: a user may create only their own pending request.
drop policy if exists registration_admin_manage on public.registration_requests;
drop policy if exists registration_read_own_or_admin on public.registration_requests;
drop policy if exists registration_insert_own on public.registration_requests;
create policy registration_read_own_or_admin on public.registration_requests
  for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy registration_insert_own_or_admin on public.registration_requests
  for insert to authenticated
  with check ((select private.is_admin()) or (user_id = (select auth.uid()) and status = 'pending'));
create policy registration_admin_update on public.registration_requests
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy registration_admin_delete on public.registration_requests
  for delete to authenticated using ((select private.is_admin()));

-- Logs keep their existing narrow permissions; no overlapping policies existed.
