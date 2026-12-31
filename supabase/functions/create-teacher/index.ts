import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function readSecretKey() {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys?.default === "string" && keys.default) return keys.default;
    } catch {
      console.error("create-teacher: SUPABASE_SECRET_KEYS is not valid JSON");
    }
  }
  return Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = readSecretKey();
    if (!url || !serviceRoleKey) {
      console.error("create-teacher: required Supabase environment is missing");
      return json({ error: "Серверийн Supabase тохиргоо дутуу байна." }, 503);
    }

    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Нэвтрэх эрх шаардлагатай." }, 401);

    // Use the server-only service key for the Auth lookup, but validate the
    // caller's bearer token and enforce the caller's own active admin profile.
    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) {
      return json({ error: "Нэвтрэлт хүчингүй эсвэл хугацаа дууссан байна. Дахин нэвтэрнэ үү." }, 401);
    }

    const { data: adminProfile, error: profileError } = await admin
      .from("profiles").select("id,role,active").eq("id", authData.user.id).single();
    if (profileError || adminProfile?.role !== "admin" || adminProfile?.active !== true) {
      return json({ error: "Зөвхөн идэвхтэй админ багшийн бүртгэл үүсгэх эрхтэй." }, 403);
    }

    const body = await req.json().catch(() => null);
    const fullName = typeof body?.full_name === "string" ? body.full_name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const classIds: string[] = [];
    if (Array.isArray(body?.class_ids)) {
      for (const candidate of body.class_ids as unknown[]) {
        if (typeof candidate === "string" && candidate.length <= 64 && !classIds.includes(candidate)) {
          classIds.push(candidate);
        }
      }
    }

    if (fullName.length < 2 || fullName.length > 80 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        password.length < 8 || password.length > 72) {
      return json({ error: "Нэр, email эсвэл нууц үг шаардлага хангахгүй байна." }, 400);
    }

    if (classIds.length) {
      const { data: classes, error: classError } = await admin
        .from("classes").select("id").in("id", classIds);
      if (classError) {
        console.error("create-teacher class validation failed", classError.message);
        return json({ error: "Сонгосон ангиудыг шалгаж чадсангүй." }, 500);
      }
      if ((classes || []).length !== classIds.length) {
        return json({ error: "Сонгосон ангиас олдоогүй эсвэл хүчингүй анги байна." }, 400);
      }
    }

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (createError || !created.user) {
      const message = String(createError?.message || "");
      if (/already|registered|exists/i.test(message)) {
        return json({ error: "Энэ email хаягаар хэрэглэгч аль хэдийн бүртгэгдсэн байна." }, 409);
      }
      console.error("create-teacher Auth user creation failed", message);
      return json({ error: "Багшийн Auth бүртгэл үүсгэж чадсангүй. Email болон нууц үгийг шалгана уу." }, 400);
    }

    const userId = created.user.id;
    try {
      // The auth.users trigger creates the teacher profile and pending request.
      const { data: updatedProfile, error: profileUpdateError } = await admin.from("profiles")
        .update({ full_name: fullName, email, role: "teacher", active: true })
        .eq("id", userId).select("id").maybeSingle();
      if (profileUpdateError) throw profileUpdateError;
      if (!updatedProfile) throw new Error("Teacher profile was not created by the Auth trigger.");

      if (classIds.length) {
        const { error: assignmentError } = await admin.from("class_teachers")
          .insert(classIds.map(class_id => ({ class_id, teacher_id: userId })));
        if (assignmentError) throw assignmentError;
      }

      // This account was created directly by the admin, not via public registration.
      const { error: requestDeleteError } = await admin.from("registration_requests")
        .delete().eq("user_id", userId);
      if (requestDeleteError) throw requestDeleteError;

      return json({
        success: true,
        user_id: userId,
        message: "Багшийн бүртгэл үүсэж, сонгосон ангиудад оноогдлоо.",
      });
    } catch (error) {
      console.error("create-teacher profile/assignment failed", error instanceof Error ? error.message : "unknown");
      const { error: rollbackError } = await admin.auth.admin.deleteUser(userId);
      if (rollbackError) console.error("create-teacher rollback failed", rollbackError.message);
      return json({ error: "Багшийн профайл эсвэл ангийн оноолт үүссэнгүй. Бүртгэлийг буцааж цэвэрлэлээ." }, 500);
    }
  } catch (error) {
    console.error("create-teacher unexpected error", error instanceof Error ? error.message : "unknown");
    return json({ error: "Серверт гэнэтийн алдаа гарлаа." }, 500);
  }
});
