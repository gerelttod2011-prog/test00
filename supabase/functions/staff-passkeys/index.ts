import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from "npm:@simplewebauthn/server@14.2.1";

const CONSENT_VERSION = "2027-01";
const ALLOWED_ORIGINS = new Set(["https://irts01.github.io","http://localhost:5500","http://127.0.0.1:5500"]);
function readKey(primary: string, fallback: string) {
  const raw = Deno.env.get(primary);
  if (raw) { try { const parsed = JSON.parse(raw); if (typeof parsed?.default === "string" && parsed.default) return parsed.default; } catch { console.error(primary + " is not valid JSON"); } }
  return Deno.env.get(fallback) || "";
}
function originOf(req: Request) {
  const origin = req.headers.get("Origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) throw new Error("Энэ домэйнээс хүсэлт зөвшөөрөгдөөгүй.");
  return { origin, rpID: new URL(origin).hostname };
}
function headers(origin: string) {
  return {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"600","Vary":"Origin","Content-Type":"application/json; charset=utf-8"};
}
function json(body: unknown, status: number, origin: string) { return new Response(JSON.stringify(body),{status,headers:headers(origin)}); }
function toB64Url(bytes: Uint8Array) { let binary=""; for (const byte of bytes) binary+=String.fromCharCode(byte); return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
function fromB64Url(value: string) { const normalized=value.replace(/-/g,"+").replace(/_/g,"/"); const binary=atob(normalized+"=".repeat((4-normalized.length%4)%4)); return Uint8Array.from(binary,char=>char.charCodeAt(0)); }
function secretKey() { return readKey("SUPABASE_SECRET_KEYS","SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""; }
async function getContext(req: Request, origin: string) {
  const url=Deno.env.get("SUPABASE_URL");
  const publishable=readKey("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const secret=secretKey();
  if(!url||!publishable||!secret) throw new Error("Серверийн Supabase тохиргоо дутуу байна.");
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!token) throw new Error("Нэвтрэх эрх шаардлагатай.");
  const caller=createClient(url,publishable,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await caller.auth.getUser(token);
  if(error||!data.user) throw new Error("Нэвтрэлт хүчингүй байна.");
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await admin.from("profiles").select("id,email,full_name,role,active").eq("id",data.user.id).single();
  if(profileError||!profile||profile.active!==true||!["admin","teacher"].includes(profile.role)) throw new Error("Зөвхөн идэвхтэй админ, багш ашиглах боломжтой.");
  return {admin,user:data.user,profile};
}
async function saveChallenge(admin:any,userId:string,ceremony:string,challenge:string) {
  await admin.from("staff_passkey_challenges").delete().eq("user_id",userId).eq("ceremony",ceremony);
  const {error}=await admin.from("staff_passkey_challenges").insert({user_id:userId,ceremony,challenge,expires_at:new Date(Date.now()+5*60*1000).toISOString()});
  if(error) throw error;
}
async function takeChallenge(admin:any,userId:string,ceremony:string) {
  const {data,error}=await admin.from("staff_passkey_challenges").select("id,challenge").eq("user_id",userId).eq("ceremony",ceremony).gt("expires_at",new Date().toISOString()).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(error||!data) throw new Error("Баталгаажуулах хугацаа дууссан байна. Дахин оролдоно уу.");
  await admin.from("staff_passkey_challenges").delete().eq("id",data.id);
  return data.challenge as string;
}
async function getPasskeys(admin:any,userId:string) {
  const {data,error}=await admin.from("staff_passkeys").select("id,credential_id,public_key,counter,transports,device_type,backed_up").eq("user_id",userId);
  if(error) throw error; return data||[];
}
Deno.serve(async(req:Request)=>{
  let origin="";
  try { ({origin}=originOf(req)); } catch(error) { return new Response(JSON.stringify({error:error instanceof Error?error.message:"Origin denied"}),{status:403,headers:{"Content-Type":"application/json"}}); }
  if(req.method==="OPTIONS") return new Response("ok",{headers:headers(origin)});
  if(req.method!=="POST") return json({error:"Method not allowed."},405,origin);
  try {
    const {admin,user,profile}=await getContext(req,origin);
    const body=await req.json().catch(()=>null);
    const action=typeof body?.action==="string"?body.action:"";
    if(action==="status") { const keys=await getPasskeys(admin,user.id); return json({hasPasskey:keys.length>0,count:keys.length},200,origin); }
    if(action==="register-options") {
      const keys=await getPasskeys(admin,user.id);
      if(keys.length>=5) return json({error:"Нэг хэрэглэгч 5 хүртэл төхөөрөмж бүртгүүлэх боломжтой."},400,origin);
      const options=await generateRegistrationOptions({
        rpName:"Ирцийн систем",rpID:new URL(origin).hostname,userID:new TextEncoder().encode(user.id),
        userName:profile.email,userDisplayName:profile.full_name||profile.email,attestationType:"none",
        authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"preferred",userVerification:"required"},
        excludeCredentials:keys.map((key:any)=>({id:key.credential_id,transports:key.transports||[]})),
      });
      await saveChallenge(admin,user.id,"registration",options.challenge);
      return json({options},200,origin);
    }
    if(action==="register-verify") {
      if(body?.consent!==true||body?.consent_version!==CONSENT_VERSION) return json({error:"Биометрийн нэвтрэлтийн зөвшөөрөл баталгаажаагүй байна."},400,origin);
      const expectedChallenge=await takeChallenge(admin,user.id,"registration");
      const verification=await verifyRegistrationResponse({response:body.response,expectedChallenge,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,requireUserVerification:true});
      if(!verification.verified||!verification.registrationInfo) return json({error:"Төхөөрөмжийн баталгаажуулалт амжилтгүй."},400,origin);
      const info=verification.registrationInfo; const credential=info.credential;
      const {error}=await admin.from("staff_passkeys").insert({
        user_id:user.id,credential_id:credential.id,public_key:toB64Url(credential.publicKey),counter:credential.counter,
        transports:credential.transports||[],device_type:info.credentialDeviceType||null,backed_up:info.credentialBackedUp||false,
        consented_at:new Date().toISOString(),consent_version:CONSENT_VERSION,
      });
      if(error) { console.error("staff-passkey insert failed",error.message); return json({error:"Нэвтрэлтийн төхөөрөмжийг хадгалж чадсангүй."},500,origin); }
      return json({verified:true},200,origin);
    }
    if(action==="auth-options") {
      const keys=await getPasskeys(admin,user.id); if(!keys.length) return json({error:"Бүртгэлтэй төхөөрөмж олдсонгүй."},404,origin);
      const options=await generateAuthenticationOptions({rpID:new URL(origin).hostname,allowCredentials:keys.map((key:any)=>({id:key.credential_id,transports:key.transports||[]})),userVerification:"required"});
      await saveChallenge(admin,user.id,"authentication",options.challenge);
      return json({options},200,origin);
    }
    if(action==="auth-verify") {
      const expectedChallenge=await takeChallenge(admin,user.id,"authentication");
      const credentialId=body?.response?.id; if(typeof credentialId!=="string") return json({error:"Төхөөрөмжийн мэдээлэл буруу байна."},400,origin);
      const keys=await getPasskeys(admin,user.id); const key=keys.find((item:any)=>item.credential_id===credentialId);
      if(!key) return json({error:"Энэ төхөөрөмж таны бүртгэлд байхгүй байна."},403,origin);
      const verification=await verifyAuthenticationResponse({
        response:body.response,expectedChallenge,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,
        credential:{id:key.credential_id,publicKey:fromB64Url(key.public_key),counter:Number(key.counter),transports:key.transports||[]},
        requireUserVerification:true,
      });
      if(!verification.verified) return json({error:"Төхөөрөмжийн баталгаажуулалт амжилтгүй."},403,origin);
      const {error}=await admin.from("staff_passkeys").update({counter:verification.authenticationInfo.newCounter,last_used_at:new Date().toISOString()}).eq("id",key.id);
      if(error) throw error; return json({verified:true},200,origin);
    }
    if(action==="remove") {
      const {error}=await admin.from("staff_passkeys").delete().eq("user_id",user.id); if(error) throw error;
      await admin.from("staff_passkey_challenges").delete().eq("user_id",user.id);
      return json({removed:true},200,origin);
    }
    return json({error:"Үйлдэл тодорхойгүй байна."},400,origin);
  } catch(error) {
    const message=error instanceof Error?error.message:"Unexpected error";
    const status=/Нэвтрэх эрх|Нэвтрэлт хүчингүй/.test(message)?401:/Зөвхөн идэвхтэй/.test(message)?403:400;
    console.error("staff-passkeys:",message); return json({error:message},status,origin);
  }
});
