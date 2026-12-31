# Сурагчдын ирцийн систем

Firebase-аас бүрэн салгасан, Supabase дээр ажиллах сурагчдын ирцийн веб систем.

## Архитектур

- **Frontend:** GitHub Pages дээрх статик HTML/CSS/JavaScript.
- **Authentication:** Supabase Auth (email/password).
- **Database:** Supabase PostgreSQL; бүх public хүснэгтэд RLS идэвхтэй.
- **AI:** Supabase Edge Function `attendance-ai`; Gemini API түлхүүр зөвхөн Edge Function secret-д хадгалагдана.
- **GPS:** Хэрэглэгч зөвшөөрсөн тохиолдолд нэвтрэх үед нэг удаа авах сонголттой. Энэ нь байршлыг баталгаатай нотлох механизм биш.
- **AI:** зөвхөн сүүлийн 30 хоногийн нэгтгэсэн ангийн статистик тайлбарлана; сурагчийн нэр, ID, нэг бүрчилсэн ирц Gemini рүү илгээхгүй. 5-аас цөөн сурагчтай ангийг статистикаас хасна. AI ирцэд өөрчлөлт оруулахгүй.

## Эхний админ

Supabase төсөлд эхний идэвхтэй admin profile үүссэн. Шинэ олон нийтийн бүртгэлүүд анхдагчаар идэвхгүй teacher profile болон pending registration request үүсгэнэ. Нийтийн бүртгэлийн metadata-аас admin эрх олгохгүй.

## Gemini API

AI асуултын текстийг хэрэглэгч өөрөө оруулдаг тул асуултад сурагчийн нэр, ID, утас, email бичихгүй. Сервер мэдэгдэж буй сурагчийн нэр болон нийтлэг шууд таних мэдээллийг илрүүлбэл хүсэлтийг Gemini рүү илгээхээс өмнө хориглоно. AI ярианы түүхийг Gemini рүү дамжуулахгүй, шинэ асуултын текстийг `ai_logs` хүснэгтэд хадгалахгүй. Checkbox нь зөвхөн хэрэглэгчийн мэдэгдэлтэй танилцсаны баталгаа бөгөөд хууль ёсны зөвшөөрөл биш.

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
- Бүртгэлийн UI 12+ тэмдэгт, том/жижиг латин үсэг, тоо, тусгай тэмдэгт шаардана. Энэ нь зөвхөн UI хамгаалалт; сервер талын password policy-г Supabase Auth Dashboard-д тусад нь тохируулж баталгаажуулна.

## Шилжилтийн түүх

- `migration/supabase-cutover` — Firebase-аас Supabase руу шилжүүлсэн салбар.
- PR #1 нь `main` салбарт нэгтгэгдсэн.
- `audit/security-hardening-2027-01` — аудитын дараах аюулгүй байдлын засварын салбар.

## Deployment шалгалт

PR нэгтгэхээс өмнө GitHub Actions, SQL migration, Supabase Security Advisor, Auth, багш/админы эрх, ирцийн insert/update, гар утасны дэлгэцийг тус тусад нь туршина.
