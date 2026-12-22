import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return response({ error: "Function environment is incomplete" }, 500);
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return response({ error: "Authentication required" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return response({ error: "Invalid session" }, 401);

  let payload: { business_id?: string; hostname?: string };
  try { payload = await req.json(); } catch { return response({ error: "Invalid JSON body" }, 400); }
  const businessId = payload.business_id;
  const hostname = (payload.hostname || "").trim().toLowerCase();
  if (!businessId || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(hostname) || hostname.length > 253) {
    return response({ error: "A valid business ID and hostname are required" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: membership, error: membershipError } = await admin
    .from("business_memberships")
    .select("role,status")
    .eq("business_id", businessId)
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .in("role", ["owner", "manager"])
    .maybeSingle();
  if (membershipError || !membership) return response({ error: "Business owner or manager permission required" }, 403);

  const { data: domain, error: domainError } = await admin
    .from("business_domains")
    .select("id,verification_token,status")
    .eq("business_id", businessId)
    .eq("hostname", hostname)
    .eq("status", "pending")
    .maybeSingle();
  if (domainError || !domain) return response({ error: "No pending domain verification request was found" }, 404);

  const recordName = `_laverdure-verification.${hostname}`;
  const dnsUrl = new URL("https://cloudflare-dns.com/dns-query");
  dnsUrl.searchParams.set("name", recordName);
  dnsUrl.searchParams.set("type", "TXT");
  const dnsResponse = await fetch(dnsUrl, { headers: { Accept: "application/dns-json" } });
  if (!dnsResponse.ok) return response({ error: "DNS lookup service is temporarily unavailable" }, 502);
  const dnsData = await dnsResponse.json();
  const txtValues = (dnsData.Answer || []).filter((answer: { type: number }) => answer.type === 16)
    .map((answer: { data: string }) => answer.data.replace(/"/g, ""));
  if (!txtValues.includes(domain.verification_token)) {
    return response({ verified: false, recordName, error: "TXT record not found yet. DNS changes can take time to propagate." }, 409);
  }

  let hostingConfigured = false;
  const vercelToken = Deno.env.get("VERCEL_TOKEN");
  const vercelProjectId = Deno.env.get("VERCEL_PROJECT_ID");
  const vercelTeamId = Deno.env.get("VERCEL_TEAM_ID");
  if (vercelToken && vercelProjectId && vercelTeamId) {
    const vercelUrl = new URL(`https://api.vercel.com/v10/projects/${encodeURIComponent(vercelProjectId)}/domains`);
    vercelUrl.searchParams.set("teamId", vercelTeamId);
    const vercelResponse = await fetch(vercelUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${vercelToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: hostname }),
    });
    if (!vercelResponse.ok && vercelResponse.status !== 409) {
      const detail = await vercelResponse.text();
      return response({ error: "DNS is verified, but hosting could not attach the domain.", detail }, 502);
    }
    hostingConfigured = true;
  }

  const now = new Date().toISOString();
  const { error: updateDomainError } = await admin
    .from("business_domains")
    .update({ status: "verified", verified_at: now })
    .eq("id", domain.id);
  if (updateDomainError) return response({ error: "Domain verified but database update failed" }, 500);

  const { error: updateBusinessError } = await admin
    .from("businesses")
    .update({ custom_domain_verified_at: now })
    .eq("id", businessId);
  if (updateBusinessError) return response({ error: "Domain verified but business record update failed" }, 500);

  return response({ verified: true, hostname, hostingConfigured });
});
