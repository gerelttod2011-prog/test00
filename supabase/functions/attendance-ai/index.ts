import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.110.5";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://irts01.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const norm = (value: unknown) => String(value ?? "").toLocaleLowerCase("mn").replace(/\s+/g, "");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const apiKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!url || !apiKey) return json({ error: "Supabase function configuration is missing." }, 503);
    if (!geminiKey) return json({ error: "AI service is not configured." }, 503);

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authentication required." }, 401);

    const userClient = createClient(url, apiKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session." }, 401);

    const { data: profile, error: profileError } = await userClient
      .from("profiles").select("id,role,active").eq("id", authData.user.id).single();
    if (profileError || !profile?.active) return json({ error: "Account is not active." }, 403);

    const body = await req.json();
    if (body?.dataConsent !== true) {
      return json({ error: "AI ашиглахын өмнө өгөгдөл боловсруулах тухай мэдэгдлийг зөвшөөрнө үү." }, 400);
    }

    const question = typeof body?.question === "string" ? body.question.trim() : "";
    if (!question || question.length > 1200) {
      return json({ error: "Асуулт 1-1200 тэмдэгт байх ёстой." }, 400);
    }

    const [classResult, studentResult] = await Promise.all([
      userClient.from("classes").select("id,name").order("name"),
      userClient.from("students").select("class_id,full_name"),
    ]);
    if (classResult.error || studentResult.error) {
      return json({ error: "Ангийн мэдээллийг уншиж чадсангүй." }, 403);
    }

    const classes = classResult.data || [];
    const students = studentResult.data || [];

    // Reject known student names and common direct identifiers before any text is sent to Gemini.
    const normalizedQuestion = norm(question);
    const containsStudentName = students.some((student: any) => {
      const name = norm(student.full_name);
      return name.length >= 3 && normalizedQuestion.includes(name);
    });
    const containsDirectIdentifier =
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(question) ||
      /\b\d{8}\b/.test(question) ||
      /\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/i.test(question);
    if (containsStudentName || containsDirectIdentifier) {
      return json({
        error: "Асуултад сурагчийн нэр, ID, утас эсвэл email бүү оруул. Зөвхөн нэгтгэсэн статистикийн талаар асууна уу.",
      }, 400);
    }

    // Read only class/status fields. Individual attendance rows never leave this function.
    const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const attendance: Array<{ class_id: string; status: string }> = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 20000; offset += pageSize) {
      const { data, error } = await userClient.from("attendance")
        .select("class_id,status")
        .gte("attendance_date", since)
        .range(offset, offset + pageSize - 1);
      if (error) return json({ error: "Ирцийн статистик уншиж чадсангүй." }, 403);
      const page = data || [];
      attendance.push(...page);
      if (page.length < pageSize) break;
      if (offset + pageSize >= 20000) {
        return json({ error: "Сүүлийн 30 хоногийн мэдээлэл их байна. Админтай холбогдоно уу." }, 413);
      }
    }

    const studentsByClass = new Map<string, any[]>();
    for (const student of students) {
      const bucket = studentsByClass.get(student.class_id) || [];
      bucket.push(student);
      studentsByClass.set(student.class_id, bucket);
    }

    const statsByClass = new Map<string, Record<string, number>>();
    for (const row of attendance) {
      const counts = statsByClass.get(row.class_id) || {};
      counts[row.status] = (counts[row.status] || 0) + 1;
      statsByClass.set(row.class_id, counts);
    }

    // Suppress small cohorts to reduce re-identification risk.
    const classSummary = classes.flatMap((c: any) => {
      const roster = studentsByClass.get(c.id) || [];
      if (roster.length < 5) return [];
      const statusCounts = statsByClass.get(c.id) || {};
      return [{
        class: c.name,
        studentCount: roster.length,
        attendanceEntries: Object.values(statusCounts).reduce((sum, count) => sum + count, 0),
        statusCounts,
      }];
    });

    if (!classSummary.length) {
      return json({
        type: "reply",
        reply: "AI-д ашиглахад тохирох хэмжээний нэгтгэсэн ангийн статистик одоогоор алга.",
      });
    }

    const systemRules = [
      "Чи сургуулийн ирцийн системийн статистикийн туслах.",
      "Үргэлж кирилл монгол хэлээр товч, тодорхой хариул.",
      "Зөвхөн өгөгдсөн нэгтгэсэн статистикийг ашигла. Тоо, баримт зохиож болохгүй.",
      "Энд зөвхөн 30 хоногийн анги тус бүрийн нэгтгэсэн тоо байна; сурагчийн нэр, ID, нэг бүрчилсэн ирц байхгүй.",
      "Хувь тооцохдоо хуваарийн өгөгдөл хүрэлцэхгүй бол тодорхойгүй гэж хэл.",
      "Тодорхой сурагчийг нэрлэх, тасалсан сурагчийг жагсаах, эсвэл ирц өөрчлөх/бүртгэх санал гаргах боломжгүй.",
      "Зөвхөн тайлбар болон нэгтгэсэн статистикийн асуултад хариул.",
      "Хариултаа {type:'reply', reply:'...'} JSON объект хэлбэрээр буцаа. Markdown fence бүү ашигла.",
    ].join("\n");

    const prompt = [
      systemRules,
      "AGGREGATED_DATABASE_CONTEXT: " + JSON.stringify({
        period: "Сүүлийн 30 хоног",
        role: profile.role,
        classes: classSummary,
      }),
      "USER_QUESTION: " + question,
    ].join("\n\n");

    const aiResponse = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(geminiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1000, responseMimeType: "application/json" },
        }),
      },
    );
    if (!aiResponse.ok) return json({ error: "AI provider request failed." }, 502);

    const aiData = await aiResponse.json();
    const raw = aiData?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
    let answer: any;
    try {
      answer = JSON.parse(raw);
    } catch {
      return json({ type: "reply", reply: "AI-ийн хариуг уншиж чадсангүй. Дахин оролдоно уу." });
    }

    // Never accept an AI-generated attendance proposal or write attendance from this function.
    return json({
      type: "reply",
      reply: String(answer?.reply || "Хариулт олдсонгүй.").slice(0, 3000),
    });
  } catch (error) {
    console.error("attendance-ai error:", error);
    return json({ error: "Unexpected server error." }, 500);
  }
});
