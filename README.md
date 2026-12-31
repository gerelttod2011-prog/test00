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

Supabase төсөлд одоогоор Auth хэрэглэгч байхгүй тул эхний админыг нэг удаа Dashboard-аас идэвхжүүлнэ.

1. Supabase Dashboard → Authentication → Users → Add user хэсгээр өөрийн удирддаг админ бүртгэлийг үүсгэ. Email confirmation идэвхтэй бол email-ийг баталгаажуул.
2. Supabase Dashboard → SQL Editor хэсэгт дараах SQL-ийг ажиллуул. `YOUR_ADMIN_EMAIL` хэсгийг үүсгэсэн хэрэглэгчийн email-ээр солино. Эхний админыг олон нийтэд нээлттэй бүртгэлийн формоор автоматаар сонгодоггүй; ингэснээр хамгийн түрүүнд бүртгүүлсэн хүн админ болох эрсдэлгүй.

```sql
update public.profiles
set role = 'admin', active = true
where lower(email) = lower('YOUR_ADMIN_EMAIL')
returning id, email, role, active;

update public.registration_requests
set status = 'approved'
where user_id in (
  select id from public.profiles
  where lower(email) = lower('YOUR_ADMIN_EMAIL')
);
```

3. Сайт руугаа буцаж email болон нууц үгээр нэвтэр. Дараа нь админ цэснээс анги үүсгэж, багшийн бүртгэлийн хүсэлтийг зөвшөөрч болно.

**Анхаар:** эхний админд зориулсан SQL-ийг зөвхөн өөрийн Supabase төсөл дээр, өөрийн админ email-ээр нэг удаа ажиллуул.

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
