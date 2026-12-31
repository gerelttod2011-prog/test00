# Сурагчдын ирцийн систем

Энэ хувилбар Firebase SDK-ээс бүрэн салж, Supabase ашиглана.

## Архитектур

- **Frontend:** GitHub Pages дээр ажиллах статик HTML/CSS/JavaScript.
- **Authentication:** Supabase Auth (email/password).
- **Database:** Supabase PostgreSQL. Бүх public хүснэгт RLS-тэй.
- **AI:** Supabase Edge Function `attendance-ai`. Gemini түлхүүр зөвхөн серверийн secret-д хадгалагдана.
- **Байршил:** Хэрэглэгч сонголтоороо зөвшөөрсөн үед зөвхөн нэвтрэх үеийн нэг удаагийн GPS тэмдэглэл. IP цуглуулахгүй, тасралтгүй GPS хяналт байхгүй.
- **AI ирцийн үйлдэл:** AI зөвхөн санал үүсгэнэ. Багш шалгаж баталгаажуулах товч дарсны дараа л attendance хүснэгтэд бичнэ.

## Эхний админ хэрэглэгчийг тохируулах

Supabase төсөлд эхний админы Auth хэрэглэгч болон идэвхтэй `admin` profile аль хэдийн үүссэн байна. Иймээс дахин хэрэглэгч үүсгэх эсвэл `role = 'admin'` болгох SQL ажиллуулах шаардлагагүй.

1. Сайт руу email болон өөрийн тохируулсан нууц үгээр нэвтэр.
2. Нэвтрэх боломжгүй бол Supabase Dashboard → Authentication → Users хэсгээс өөрийн админ хэрэглэгчийн төлөвийг шалгаж, шаардлагатай бол нууц үгийг Dashboard-аас reset хийнэ.
3. Нэвтэрсний дараа админ цэснээс анги үүсгэж, багшийн бүртгэлийн хүсэлтийг зөвшөөрч болно.

**Аюулгүй байдал:** олон нийтэд нээлттэй бүртгэлийн формоор эхний админ автоматаар сонгогдохгүй. Шинээр бүртгүүлсэн хэрэглэгч анхдагчаар идэвхгүй багшийн хүсэлт үүсгэнэ.

## AI түлхүүр тохируулах

Supabase Dashboard → Edge Functions → Secrets хэсэгт `GEMINI_API_KEY` нэртэй secret үүсгээд Gemini API түлхүүрээ утга болгон оруул. Түлхүүрийг GitHub файл, frontend JavaScript, чат эсвэл нийтэд нээлттэй газар бүү байршуул.

Хэрэв secret байхгүй бол AI хэсэг 503 алдаа буцаана. Ирцийн үндсэн бүртгэл AI-гүйгээр ажиллах боломжтой.

## GitHub Pages

GitHub repository Public хэвээр үлдэнэ. Frontend-д зөвхөн Supabase **publishable key** ашигладаг; энэ түлхүүр public client-д зориулагдсан. `service_role`, secret key, Gemini key зэрэг нууц түлхүүрийг frontend-д хэзээ ч оруулахгүй.

## Өгөгдөл ба аюулгүй байдал

- Хуучин Firebase мэдээллийг зөөхгүй. Supabase шинэ, хоосон өгөгдлийн сантай эхэлнэ.
- Firebase Auth, Realtime Database, Firebase AI, App Check код frontend-ээс салгагдсан.
- RLS бүх хүснэгтэд идэвхтэй. Админ/багшийн эрхийг database policy шалгана.
- Authorization helper функцүүд exposed `public` schema-оос гарсан.
- Нэвтрэлтийн логт IP хаяг хадгалахгүй.
- Байршил зөвшөөрөлтэй, нэг удаагийн check-in хэлбэртэй.

## Шилжилтийн салбарууд

- `backup/pre-supabase-migration-2027-01-01` — өөрчлөлтийн өмнөх snapshot.
- `migration/supabase-cutover` — Supabase шилжилтийн ажлын салбар.

Өөрчлөлтийг үндсэн `main` салбарт хараахан нэгтгээгүй.
