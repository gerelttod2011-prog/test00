# Сурагчдын ирцийн систем

Firebase-аас бүрэн салгасан, Supabase дээр ажиллах сурагчдын ирцийн веб систем.

## Архитектур

- **Frontend:** GitHub Pages дээрх статик HTML/CSS/JavaScript.
- **Authentication:** Supabase Auth (email/password).
- **Database:** Supabase PostgreSQL; бүх public хүснэгтэд RLS идэвхтэй.
- **AI:** Supabase Edge Function `attendance-ai`; Gemini API түлхүүр зөвхөн Edge Function secret-д хадгалагдана.
- **GPS:** Хэрэглэгч зөвшөөрсөн тохиолдолд нэвтрэх үед нэг удаа авах сонголттой. Энэ нь байршлыг баталгаатай нотлох механизм биш.
- **AI ирцийн санал:** AI зөвхөн санал гаргана; багш шалгаж баталгаажуулсны дараа хадгална.

## Эхний админ

Supabase төсөлд эхний идэвхтэй admin profile үүссэн. Шинэ олон нийтийн бүртгэлүүд анхдагчаар идэвхгүй teacher profile болон pending registration request үүсгэнэ. Нийтийн бүртгэлийн metadata-аас admin эрх олгохгүй.

## Gemini API

Supabase Dashboard → Edge Functions → Secrets хэсэгт `GEMINI_API_KEY` secret тохируулна. Түлхүүрийг GitHub файл, frontend JavaScript, чат эсвэл нийтэд нээлттэй газар бүү байршуул. Өмнө нь ил болсон түлхүүрийг revoke хийж шинээр үүсгэнэ.

## GitHub Pages

Frontend-д Supabase publishable key ашиглана. Энэ түлхүүр public client-д зориулагдсан. `service_role`, secret key болон Gemini key-г frontend-д хэзээ ч оруулахгүй.

## Өгөгдөл ба эрхийн хамгаалалт

- Хуучин Firebase өгөгдлийг автоматаар зөөхгүй.
- Firebase Auth болон Realtime Database SDK/code ашиглахгүй.
- Бүх public хүснэгт RLS-тэй.
- Admin/teacher эрхийг PostgreSQL policy шалгана.
- Attendance мөрийн `class_id` ба `student_id` хослолыг database foreign key-аар баталгаажуулна.
- GPS лог нь хэрэглэгчийн зөвшөөрөлтэй нэг удаагийн тэмдэглэл; spoofing-ээс хамгаалсан нотолгоо биш.
- Browser session refresh хийхэд дахин нэвтрэхээр тохируулагдсан (`persistSession: false`).

## Шилжилтийн түүх

- `migration/supabase-cutover` — Firebase-аас Supabase руу шилжүүлсэн салбар.
- PR #1 нь `main` салбарт нэгтгэгдсэн.
- `audit/security-hardening-2027-01` — аудитын дараах аюулгүй байдлын засварын салбар.

## Deployment шалгалт

PR нэгтгэхээс өмнө GitHub Actions, SQL migration, Supabase Security Advisor, Auth, багш/админы эрх, ирцийн insert/update, гар утасны дэлгэцийг тус тусад нь туршина.
