import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.110.5";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const STATUSES = ["Ирсэн", "Чөлөөтэй", "Тасалсан", "Өвчтэй"];
const norm = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase("mn");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const apiKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!url || !apiKey) return json({ error: "Supabase function configuration is missing." }, 503);
    if (!geminiKey) return json({ error: "AI service is not configured. Add GEMINI_API_KEY to Supabase Edge Function secrets." }, 503);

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
      .from("profiles").select("id,email,full_name,role,active").eq("id", authData.user.id).single();
    if (profileError || !profile?.active) return json({ error: "Account is not active." }, 403);

    const body = await req.json();
    if (body?.dataConsent !== true) return json({ error: "AI боловсруулахын өмнө мэдээлэл дамжуулах зөвшөөрөл шаардлагатай." }, 400);
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    const history = Array.isArray(body?.history)
      ? body.history.slice(-10).map((item: any) => ({
          q: String(item?.q ?? "").slice(0, 500),
          a: String(item?.a ?? "").slice(0, 1000),
        }))
      : [];
    if (!question || question.length > 1200) return json({ error: "Question must be 1-1200 characters." }, 400);

    // Build context from database queries made with the caller's JWT; RLS limits teachers to assigned classes.
    const [classResult, studentResult, attendanceResult] = await Promise.all([
      userClient.from("classes").select("id,name").order("name"),
      userClient.from("students").select("id,class_id,full_name"),
      userClient.from("attendance")
        .select("class_id,student_id,attendance_date,period,status,teacher_name")
        .gte("attendance_date", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10))
        .order("attendance_date", { ascending: false }).limit(1500),
    ]);
    if (classResult.error || studentResult.error || attendanceResult.error) {
      return json({ error: "Attendance data could not be loaded." }, 403);
    }

    const classes = classResult.data || [];
    const students = studentResult.data || [];
    const attendance = attendanceResult.data || [];
    const classById = new Map(classes.map((c: any) => [c.id, c]));
    const studentsByClass = new Map<string, any[]>();
    for (const student of students) {
      if (!classById.has(student.class_id)) continue;
      const bucket = studentsByClass.get(student.class_id) || [];
      bucket.push(student);
      studentsByClass.set(student.class_id, bucket);
    }

    const classSummary = classes.map((c: any) => ({
      class: c.name,
      students: (studentsByClass.get(c.id) || []).map((s: any) => s.full_name),
    }));
    const daily = attendance.map((r: any) => ({
      class: classById.get(r.class_id)?.name,
      date: r.attendance_date,
      period: r.period,
      student: students.find((s: any) => s.id === r.student_id)?.full_name || "Тодорхойгүй",
      status: r.status,
    }));
    const summary = {
      today: new Date().toISOString().slice(0, 10),
      role: profile.role,
      classes: classSummary,
      recentAttendance: daily,
    };

    await userClient.from("ai_logs").insert({
      user_id: authData.user.id,
      email: profile.email || authData.user.email || "",
      full_name: profile.full_name || "",
      question: question.slice(0, 500),
    });

    const systemRules = [
      "Чи сургуулийн сурагчдын ирцийн системийн туслах.",
      "Үргэлж кирилл монгол хэлээр товч, тодорхой хариул.",
      "Зөвхөн өгөгдсөн ирцийн мэдээллийг ашигла. Баримт, нэр, тоо зохиож болохгүй.",
      "Ирцийн тайлан асуувал хариул. Ирц бүртгэх хүсэлтэд зөвхөн санал гарга; өгөгдөлд огт бичихгүй.",
      "Бүртгэх саналын JSON: type='proposal', reply='саналын тайлбар', proposal={class, date:'YYYY-MM-DD', period:1-6, entries:[{student,status}], rest?}.",
      "Хэрэв анги, огноо, цаг, төлөв эсвэл сурагч тодорхойгүй бол type='reply' ашиглаж ганц тодруулах асуулт асуу.",
      "Бусад сурагчдад ижил төлөв өгөхийг хэрэглэгч тодорхой хүссэн үед л rest талбарыг хэрэглэ.",
      "Энгийн хариултын JSON: {type:'reply', reply:'...'}.",
      profile.role === "teacher"
        ? "Хэрэглэгч багш. Зөвхөн өөрийн хариуцсан ангиудын мэдээлэлд хариул."
        : "Хэрэглэгч админ. Өгөгдсөн бүх ангийн мэдээллийг ашиглаж болно.",
      "Хариултаа хүчинтэй JSON объект хэлбэрээр буцаа. Markdown fence бүү ашигла.",
    ].join("\n");

    const prompt = [
      systemRules,
      "DATABASE_CONTEXT: " + JSON.stringify(summary),
      "RECENT_CHAT: " + JSON.stringify(history),
      "USER_QUESTION: " + question,
    ].join("\n\n");

    const aiResponse = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(geminiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1400, responseMimeType: "application/json" },
        }),
      },
    );
    if (!aiResponse.ok) return json({ error: "AI provider request failed." }, 502);
    const aiData = await aiResponse.json();
    const raw = aiData?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
    let answer: any;
    try { answer = JSON.parse(raw); } catch { return json({ type: "reply", reply: "AI-ийн хариуг уншиж чадсангүй. Дахин оролдоно уу." }); }

    if (answer?.type !== "proposal" || !answer?.proposal) {
      return json({ type: "reply", reply: String(answer?.reply || "Хариулт олдсонгүй.").slice(0, 4000) });
    }

    const proposal = answer.proposal;
    const classRow = classes.find((c: any) => norm(c.name) === norm(proposal.class));
    const date = String(proposal.date || "");
    const period = Number(proposal.period);
    if (!classRow || !/^\d{4}-\d{2}-\d{2}$/.test(date) || ![1,2,3,4,5,6].includes(period)) {
      return json({ type: "reply", reply: "Саналын анги, огноо эсвэл хичээлийн цагийг баталгаажуулж чадсангүй. Дахин тодорхой бичнэ үү." });
    }

    const roster = studentsByClass.get(classRow.id) || [];
    const picked = new Map<string, string>();
    for (const entry of Array.isArray(proposal.entries) ? proposal.entries : []) {
      const matches = roster.filter((s: any) => norm(s.full_name) === norm(entry?.student));
      if (matches.length !== 1 || !STATUSES.includes(entry?.status)) {
        return json({ type: "reply", reply: "Санал дахь сурагчийн нэр эсвэл ирцийн төлөвийг баталгаажуулж чадсангүй. Гараар шалгана уу." });
      }
      picked.set(matches[0].id, entry.status);
    }
    if (STATUSES.includes(proposal.rest)) {
      for (const student of roster) if (!picked.has(student.id)) picked.set(student.id, proposal.rest);
    }
    if (!picked.size) return json({ type: "reply", reply: "Бүртгэх сурагч тодорхойгүй байна." });

    const entries = [...picked.entries()].map(([student_id, status]) => ({
      student_id, status,
    }));
    return json({
      type: "proposal",
      reply: String(answer.reply || "Ирцийн санал бэлэн боллоо. Шалгаж баталгаажуулна уу.").slice(0, 1000),
      proposal: { class_id: classRow.id, date, period, entries },
    });
  } catch (error) {
    console.error("attendance-ai error:", error);
    return json({ error: "Unexpected server error." }, 500);
  }
});
