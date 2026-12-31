# Сурагчдын ирцийн систем

GitHub Pages: https://irts01.github.io/test00/

## Архитектур

- **Frontend:** HTML, CSS, JavaScript; GitHub Pages дээр байрлана.
- **Supabase SDK:** browser болон Edge Function дээр `2.121.0` хувилбарыг тогтоосон.
- **Authentication:** Supabase Auth, email/password.
- **Database:** Supabase PostgreSQL; бүх `public` хүснэгт RLS хамгаалалттай.
- **AI:** Supabase Edge Function `attendance-ai`, Gemini `gemini-3.5-flash-lite`.
- **AI access:** зөвхөн идэвхтэй `admin` болон `teacher` хэрэглэгч; Edge Function JWT шалгана (`verify_jwt=true`).
- **Firebase:** frontend/backend-ээс Firebase SDK, Auth, Realtime Database ашиглахгүй. Шинэ Supabase өгөгдлийн сан хоосноос эхэлсэн.

## Хэрэглэгч ба эрх

- Шинээр бүртгүүлсэн хэрэглэгчийн role нь `teacher`, active нь `false`; админ зөвшөөрсний дараа нэвтэрнэ.
- Админ анги, сурагч, багш, хүсэлт, ирц болон тайланг удирдана.
- Багш зөвхөн өөрт оноосон анги, тэдгээрийн сурагч/ирцийн мэдээллийг харна.
- Багш ирцийг зөвхөн өөрийн хариуцсан ангид, өөрийн хэрэглэгчийн ID-гаар бүртгэнэ.
- Нэвтрэх session Supabase Auth-ийн browser storage-д хадгалагдаж, access token автоматаар шинэчлэгдэнэ; refresh хийхэд дахин нэвтрэх шаардлагагүй.

## Өгөгдөл унших ба pagination

Supabase Data API-ийн default мөрийн хязгаарт найдахгүй. Үндсэн frontend болон `attendance-ai` Edge Function өгөгдлийг 500 мөрийн хэсгүүдээр `range(offset, offset + 499)` ашиглан уншиж, дараагийн хуудсыг үргэлжлүүлэн авна.

- Анги, сурагч, анги-багшийн холбоос, ирц, профайл, бүртгэлийн хүсэлт: хэрэглэгчийн RLS эрхэд харагдах бүх мөрийг pagination-аар уншина.
- AI: зөвхөн сүүлийн 30 хоногийн ирц, тухайн хэрэглэгчийн RLS-ээр харах боломжтой өгөгдлийг pagination-аар уншина.
- Админы нэвтрэлтийн болон AI логийн дэлгэц ачааллыг хязгаарлахын тулд тус бүр сүүлийн 200 мөрийг харуулна.

## AI ба сурагчийн мэдээлэл

- AI ирцийн өөрчлөлт санал болгоно; өгөгдлийн санд шууд бичихгүй.
- Багш AI-ийн саналын анги, огноо, цаг, сурагч, төлөвийг шалгаж баталгаажуулсны дараа хадгална.
- Gemini рүү илгээхээс өмнө танигдсан анги/сурагчийн нэрийг түр alias-аар сольж, хариунд буцаан сэргээнэ. Сурагчийн ID-г Gemini рүү явуулахгүй.
- Энэ нь бүрэн нэргүйжүүлэлт биш: хэрэглэгчийн асуултад бичсэн танигдаагүй хувийн мэдээлэл alias-д орохгүй байж болно. AI-д шаардлагагүй хувийн мэдээлэл бүү оруул.
- AI асуултын логт хэрэглэгчийн ID, email, нэр болон alias болгосон асуулт хадгалагдана; логийг зөвхөн админ уншина.

## GPS ба нууцлал

- GPS сонголттой; хэрэглэгч зөвшөөрсөн үед зөвхөн нэвтрэх үеэр нэг удаа авна.
- Тасралтгүй байршил хянахгүй, IP хаяг бүртгэхгүй.
- GPS зөвшөөрөл өгөөгүй бол нэвтрэлт хэвийн үргэлжилнэ.

## Түлхүүр ба тохиргоо

Supabase Dashboard → Edge Functions → Secrets хэсэгт `GEMINI_API_KEY` нэртэй secret хадгална. Gemini түлхүүрийг GitHub, frontend JavaScript, чат болон олон нийтэд нээлттэй газар оруулахгүй.

Frontend-д зөвхөн Supabase publishable key ашиглана. `service_role`, secret key, Gemini key зэргийг browser кодод байрлуулахгүй.

## Database migration

`supabase/migrations/` дотор schema, Auth, privacy, index болон RLS policy cleanup migration-ууд хадгалагдана.

- `20261231163245_attendance_schema_and_rls.sql`
- `20261231172405_supabase_auth_role_hardening.sql`
- `20261231174159_security_and_location_privacy_hardening.sql`
- `20261231174218_realtime_and_foreign_key_indexes.sql`
- `20270101030000_pagination_and_rls_policy_cleanup.sql`
- `20261231194345_enforce_attendance_student_class_match.sql`
- `20261231194410_index_attendance_student_class_fk.sql`

RLS policy cleanup migration нь админы `ALL` policy-оос үүссэн давхардсан permissive policy-г үйлдэл тус бүрийн дүрмээр салгасан. Дараагийн migration нь `attendance.student_id` болон `attendance.class_id`-ийг нэг сурагчийн бодит ангитай нийлмэл foreign key-ээр холбож, өөр ангийн сурагчийг ирцэд холихыг database түвшинд хориглоно.

## Deploy ба шалгалт

- Frontend өөрчлөлт `main` руу нэгтгэгдсэний дараа GitHub Pages шинэчлэгдэнэ.
- Edge Function-ийг `attendance-ai` нэрээр deploy хийнэ; JWT хамгаалалтыг асаалттай үлдээнэ.
- Өөрчлөлтийн дараа Database Advisors, Auth, админ/багшийн эрх, 1000-аас олон тест мөртэй pagination-ийг шалгана.


### Багшийн бүртгэл устгах
- Админ `delete-teacher` Edge Function ашиглан багшийн бүртгэлийг бүр мөсөн устгана. Сервер талд идэвхтэй admin эрхийг шалгана.
- Auth бүртгэл, профайл, ангийн оноолт болон хэрэглэгчийн лог устна. Өмнөх ирцийн мөрүүд, `teacher_name` хадгалагдаж, `teacher_id` NULL болно.
- Migration: `20270101040000_preserve_attendance_when_teacher_deleted.sql`.
