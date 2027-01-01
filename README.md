# Сурагчдын ирцийн систем

GitHub Pages: https://irts01.github.io/test00/

## Архитектур

- **Frontend:** HTML, CSS, JavaScript; GitHub Pages дээр байрлана.
- **Supabase SDK:** browser болон Edge Function дээр `2.121.0` хувилбарыг тогтоосон.
- **Authentication:** Supabase Auth, email/password.
- **Database:** Supabase PostgreSQL; бүх `public` хүснэгт RLS хамгаалалттай.
- **AI:** Supabase Edge Function `attendance-ai`, Gemini API.
- **Багшийн бүртгэл:** Supabase Edge Function `create-teacher`; зөвхөн идэвхтэй админ ажиллуулна.
- **Багш устгах:** Supabase Edge Function `delete-teacher`; зөвхөн идэвхтэй админ ажиллуулна.
- **Firebase:** frontend/backend-ээс Firebase SDK, Auth, Realtime Database ашиглахгүй. Шинэ Supabase өгөгдлийн сан хоосноос эхэлсэн.

## Хэрэглэгч ба эрх

- Шинээр өөрөө бүртгүүлсэн хэрэглэгчийн role нь `teacher`, active нь `false`; админ зөвшөөрсний дараа нэвтэрнэ.
- Админ багшийг шууд үүсгэхдээ email баталгаажсан төлөвтэй Auth хэрэглэгч үүсгэж, профайлыг идэвхжүүлэн, сонгосон ангид онооно. Бүртгэлийн хүсэлтийн имэйл баталгаажуулалт шаардахгүй.
- Админ анги, сурагч, багш, хүсэлт, ирц болон тайланг удирдана.
- Багш зөвхөн өөрт оноосон анги, тэдгээрийн сурагч/ирцийн мэдээллийг харна.
- Багш ирцийг зөвхөн өөрийн хариуцсан ангид, өөрийн хэрэглэгчийн ID-гаар бүртгэнэ.
- Нэвтрэх session зөвхөн тухайн хуудасны ажиллаж буй хугацаанд хадгалагдана; хуудсыг refresh хийх эсвэл дахин нээхэд хэрэглэгч дахин нэвтэрнэ.

## Өгөгдөл унших ба pagination

Supabase Data API-ийн default мөрийн хязгаарт найдахгүй. Үндсэн frontend болон `attendance-ai` Edge Function өгөгдлийг 500 мөрийн хэсгүүдээр `range(offset, offset + 499)` ашиглан уншиж, дараагийн хуудсыг үргэлжлүүлэн авна.

- Анги, сурагч, анги-багшийн холбоос, ирц, профайл, бүртгэлийн хүсэлт: хэрэглэгчийн RLS эрхэд харагдах бүх мөрийг pagination-аар уншина.
- AI: зөвхөн сүүлийн 30 хоногийн ирц, тухайн хэрэглэгчийн RLS-ээр харах боломжтой өгөгдлийг pagination-аар уншина.
- Админы нэвтрэлтийн логт хэрэглэгч тус бүрийн хамгийн сүүлийн төхөөрөмж/нэвтрэлтийн мэдээлэл л хадгалагдана.
- Админы AI лог дэлгэц ачааллыг хязгаарлахын тулд сүүлийн 200 мөрийг харуулна.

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

Edge Function-ууд modern key тохиргоог түрүүлж уншина: `SUPABASE_PUBLISHABLE_KEYS` болон `SUPABASE_SECRET_KEYS` JSON объектын `default` түлхүүр. Хуучин тохиргоотой төслүүдэд `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` fallback хэвээр байна. Publishable түлхүүр browser-д байж болно; secret/service-role түлхүүрийг browser код, GitHub болон нийтэд нээлттэй газар хэзээ ч байрлуулахгүй. Edge Function JWT шалгалтыг унтрааж болохгүй.

## Database migration

`supabase/migrations/` дотор schema, Auth, privacy, index болон RLS policy cleanup migration-ууд хадгалагдана.

1. `20261231163245_attendance_schema_and_rls.sql`
2. `20261231172405_supabase_auth_role_hardening.sql`
3. `20261231174159_security_and_location_privacy_hardening.sql`
4. `20261231174218_realtime_and_foreign_key_indexes.sql`
5. `20261231194345_enforce_attendance_student_class_match.sql`
6. `20261231194434_index_attendance_student_class_fk.sql`
7. `20261231193809_pagination_and_rls_policy_cleanup.sql`
8. `20261231194736_preserve_attendance_when_teacher_deleted.sql`
9. `20261231200309_keep_latest_login_device_per_user.sql`

Migration-уудыг Supabase SQL Editor эсвэл Supabase CLI-аар дарааллаар нь нэг удаа ажиллуулна. Хамгийн сүүлийн migration нь хэрэглэгч бүрийн хуучин давхардсан нэвтрэлтийн мөрүүдээс хамгийн сүүлийнхийг үлдээн, `user_id`-д unique index болон өөрийн мөрөө upsert хийх update policy нэмнэ.

## Edge Function deploy

Supabase Dashboard → Edge Functions хэсэгт дараах гурван функцийг нэртэй нь deploy хийнэ:

- `attendance-ai` → `supabase/functions/attendance-ai/index.ts`
- `create-teacher` → `supabase/functions/create-teacher/index.ts`
- `delete-teacher` → `supabase/functions/delete-teacher/index.ts`

Бүх функцэд JWT verification идэвхтэй үлдэнэ. Frontend нь Edge Function дуудах бүрдээ Supabase session-ийн одоогийн access token-ийг `Authorization: Bearer` header-д ил тод дамжуулна. `create-teacher` нь Auth хэрэглэгчийг үүсгэхээс өмнө дуудлага хийсэн хэрэглэгчийн хүчинтэй session болон идэвхтэй admin role-ийг шалгана. Бүртгэл/оноолтын алхамд алдаа гарвал шинээр үүсгэсэн Auth хэрэглэгчийг rollback хийж цэвэрлэнэ.

## Deploy ба шалгалт

- Frontend өөрчлөлт `main` руу commit хийгдсэний дараа GitHub Pages шинэчлэгдэнэ.
- Supabase SQL migration болон Edge Function deploy нь GitHub Pages deploy-оос тусдаа; GitHub commit хийгдлээ гээд Supabase өөрөө шинэчлэгдэхгүй.
- Өөрчлөлтийн дараа Database Advisors, Auth, админ/багшийн эрх, 1000-аас олон тест мөртэй pagination, нэг хэрэглэгчийн login log upsert-ийг шалгана.


## Ажилтны төхөөрөмжийн биометрийн баталгаажуулалт

- Зөвхөн идэвхтэй `admin` болон `teacher` профайл төхөөрөмжийн passkey бүртгүүлж болно.
- Энэ нь камерын нүүр танилт биш. WebAuthn платформ баталгаажуулалт бөгөөд тухайн төхөөрөмж дэмжвэл нүүр, хурууны хээ эсвэл төхөөрөмжийн PIN ашиглана.
- Нүүр/хурууны хээний зураг болон биометрийн загвар серверт илгээгдэхгүй. Сервер зөвхөн passkey-ийн public key, credential ID, counter болон зөвшөөрлийн хугацааг хадгална.
- Хэрэглэгч өөрөө зөвшөөрч бүртгүүлсний дараа дараагийн нэвтрэлтэд passkey шаардана. Хэрэглэгч өөрийн төхөөрөмжийн бүртгэлийг устгах боломжтой.
- Биометрийн төхөөрөмжийн бүртгэлээс өмнө ажилтан бүрийн мэдээлэлтэй, сайн дурын зөвшөөрөл авна. Сургуулийн зөвшөөрөл нь ажилтан тус бүрийн зөвшөөрлийг орлохгүй.
- Edge Function: `staff-passkeys`; зөвхөн JWT-тэй хүсэлт, идэвхтэй ажилтны профайл, зөвшөөрөгдсөн origin-уудыг шалгана.
- Database: `staff_passkeys` болон `staff_passkey_challenges`; RLS идэвхтэй, client role-уудын бүх эрхийг цуцалсан. Өгөгдөлд зөвхөн Edge Function-ийн server-side key хандана.


## Нүүр танилтын туршилт

- Туршилтын хуудас: [face-test.html](./face-test.html)
- Камерын нүүр илрүүлэлт болон танилтын харьцуулалт зөвхөн тухайн хөтчийн санах ойд түр ажиллана.
- Нүүрний зураг/дүрслэл Supabase эсвэл өөр сервер рүү илгээгдэхгүй, хадгалагдахгүй.
- Камер асаахаас өмнө оролцогчийн тусгай зөвшөөрөл авсныг оператор баталгаажуулна.
- Камер унтраах, хуудас шинэчлэх/хаахад түр бүртгэл арилна.
- **Энэ туршилт үндсэн системд нэвтрэх эрх олгохгүй, ирц бүртгэхгүй.** Liveness/anti-spoof хамгаалалт хийгдээгүй тул production authentication болгон ашиглаж болохгүй.
- Бодит ажилтны биометрийн мэдээлэл ашиглахын өмнө тухайн ажилтны тусгай, мэдээлэлтэй зөвшөөрөл болон устгах/цуцлах ажиллагааг хэрэгжүүлэх шаардлагатай.
- Одоогийн Supabase Auth email/password нэвтрэлт болон staff-passkeys серверийн бүртгэлийг туршилтын хүрээнд өөрчлөөгүй. Passkey-г устгах нь энэ PR-ийн хэсэг биш.

## Нүүр танилтын аюулгүй байдлын баримт

- [Аюулгүй байдлын шаардлага ба production release gate](./FACE_RECOGNITION_SECURITY.md)
- [Туршилтын шалгах хуудас](./FACE_RECOGNITION_TEST_PLAN.md)

Эдгээр шаардлага биелж, бодит туршилтын нотолгоо бүрдээгүй бол PR draft хэвээр үлдэж, үндсэн нэвтрэлттэй холбогдохгүй.
