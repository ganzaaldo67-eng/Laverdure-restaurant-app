import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const env = (key: string) => {
  const value = Deno.env.get(key);
  if (!value) throw new Error(`Missing server configuration: ${key}`);
  return value;
};

const supabaseUrl = env("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  JSON.parse(env("SUPABASE_SECRET_KEYS"))["default"];
const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function equalSecret(a: string, b: string) {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function callbackUrl(provider: "mtn_momo" | "airtel_money") {
  const token = provider === "mtn_momo"
    ? env("MTN_CALLBACK_TOKEN")
    : env("AIRTEL_CALLBACK_TOKEN");
  const url = new URL("/functions/v1/subscription-payments", supabaseUrl);
  url.searchParams.set("provider", provider);
  url.searchParams.set("callback_token", token);
  return url.toString();
}

async function mtnToken() {
  const base = env("MTN_BASE_URL").replace(/\/$/, "");
  const credentials = btoa(`${env("MTN_API_USER")}:${env("MTN_API_KEY")}`);
  const response = await fetch(`${base}/collection/token/`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Ocp-Apim-Subscription-Key": env("MTN_COLLECTION_SUBSCRIPTION_KEY"),
    },
  });
  if (!response.ok) throw new Error("MTN authentication failed");
  const data = await response.json();
  if (!data.access_token) throw new Error("MTN returned no access token");
  return data.access_token as string;
}

async function initiateMtn(payment: Record<string, any>) {
  const base = env("MTN_BASE_URL").replace(/\/$/, "");
  const target = Deno.env.get("MTN_TARGET_ENVIRONMENT") ?? "sandbox";
  const token = await mtnToken();
  const response = await fetch(`${base}/collection/v1_0/requesttopay`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Ocp-Apim-Subscription-Key": env("MTN_COLLECTION_SUBSCRIPTION_KEY"),
      "X-Reference-Id": payment.provider_reference_id,
      "X-Target-Environment": target,
      "X-Callback-Url": callbackUrl("mtn_momo"),
    },
    body: JSON.stringify({
      amount: String(payment.amount_minor),
      currency: "RWF",
      externalId: payment.id,
      payer: {
        partyIdType: "msisdn",
        partyId: payment.payer_msisdn.replace(/^\+/, ""),
      },
      payerMessage: "Laverdure business subscription",
      payeeNote: `Subscription ${payment.plan} ${payment.billing_interval}`,
    }),
  });
  if (response.status !== 202) {
    const message = await response.text();
    throw new Error(`MTN payment request rejected (${response.status}): ${message.slice(0, 300)}`);
  }
}

async function getMtnStatus(referenceId: string) {
  const base = env("MTN_BASE_URL").replace(/\/$/, "");
  const token = await mtnToken();
  const response = await fetch(
    `${base}/collection/v1_0/requesttopay/${encodeURIComponent(referenceId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "Ocp-Apim-Subscription-Key": env("MTN_COLLECTION_SUBSCRIPTION_KEY"),
        "X-Target-Environment": Deno.env.get("MTN_TARGET_ENVIRONMENT") ?? "sandbox",
      },
    },
  );
  if (!response.ok) throw new Error("Could not verify MTN payment status");
  return await response.json();
}

async function airtelToken() {
  const base = env("AIRTEL_BASE_URL").replace(/\/$/, "");
  const response = await fetch(`${base}/auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "*/*" },
    body: JSON.stringify({
      client_id: env("AIRTEL_CLIENT_ID"),
      client_secret: env("AIRTEL_CLIENT_SECRET"),
      grant_type: "client_credentials",
    }),
  });
  if (!response.ok) throw new Error("Airtel authentication failed");
  const data = await response.json();
  if (!data.access_token) throw new Error("Airtel returned no access token");
  return data.access_token as string;
}

async function initiateAirtel(payment: Record<string, any>) {
  const base = env("AIRTEL_BASE_URL").replace(/\/$/, "");
  const token = await airtelToken();
  const country = Deno.env.get("AIRTEL_COUNTRY") ?? "RW";
  const currency = "RWF";
  const msisdn = payment.payer_msisdn.replace(/^\+?250/, "").replace(/^0/, "");
  const response = await fetch(`${base}/merchant/v1/payments/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "*/*",
      "X-Country": country,
      "X-Currency": currency,
    },
    body: JSON.stringify({
      reference: `Laverdure ${payment.plan} subscription`,
      subscriber: { country, currency, msisdn },
      transaction: {
        amount: payment.amount_minor,
        country,
        currency,
        id: payment.provider_reference_id,
      },
    }),
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Airtel payment request rejected (${response.status}): ${message.slice(0, 300)}`);
  }
}

async function getAirtelStatus(transactionId: string) {
  const base = env("AIRTEL_BASE_URL").replace(/\/$/, "");
  const token = await airtelToken();
  const country = Deno.env.get("AIRTEL_COUNTRY") ?? "RW";
  const response = await fetch(
    `${base}/standard/v1/payments/${encodeURIComponent(transactionId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "*/*",
        "X-Country": country,
        "X-Currency": "RWF",
      },
    },
  );
  if (!response.ok) throw new Error("Could not verify Airtel payment status");
  return await response.json();
}

function providerStatus(provider: string, data: any): string {
  if (provider === "mtn_momo") return String(data.status ?? "").toUpperCase();
  return String(
    data?.data?.transaction?.status ??
    data?.data?.transaction?.status_code ??
    data?.transaction?.status ??
    data?.transaction?.status_code ??
    "",
  ).toUpperCase();
}

function providerTransactionId(provider: string, data: any, fallback: string) {
  if (provider === "mtn_momo") return String(data.financialTransactionId ?? fallback);
  return String(
    data?.data?.transaction?.airtel_money_id ??
    data?.data?.transaction?.id ??
    data?.transaction?.airtel_money_id ??
    data?.transaction?.id ??
    fallback,
  );
}

function assertVerifiedAmount(payment: Record<string, any>, provider: string, data: any) {
  const transaction = provider === "mtn_momo"
    ? data
    : (data?.data?.transaction ?? data?.transaction ?? {});
  const amount = transaction.amount;
  const currency = transaction.currency;
  if (amount == null || currency == null) {
    throw new Error("Provider status response is missing amount or currency");
  }
  if (Number(amount) !== Number(payment.amount_minor)) {
    throw new Error("Provider transaction amount does not match the payment attempt");
  }
  if (String(currency).toUpperCase() !== payment.currency) {
    throw new Error("Provider transaction currency does not match the payment attempt");
  }
}

async function applyVerifiedStatus(provider: "mtn_momo" | "airtel_money", payment: Record<string, any>, statusData: any) {
  const status = providerStatus(provider, statusData);
  assertVerifiedAmount(payment, provider, statusData);
  const ref = payment.provider_reference_id;
  const eventId = `${ref}:${status || "unknown"}`;
  await admin.from("billing_events").upsert({
    provider,
    provider_event_id: eventId,
    event_type: "subscription_payment_status_verified",
    business_id: payment.business_id,
    payload: { reference_id: ref, verified_status: status },
  }, { onConflict: "provider,provider_event_id", ignoreDuplicates: true });

  if (status === "SUCCESSFUL" || status === "TS") {
    const transactionId = providerTransactionId(provider, statusData, ref);
    const { data: completed, error: completeError } = await admin.rpc(
      "complete_verified_subscription_payment",
      {
        p_payment_id: payment.id,
        p_provider_transaction_id: transactionId,
        p_provider_status: status,
      },
    );
    if (completeError) throw completeError;
    await admin.from("billing_events")
      .update({ processed_at: new Date().toISOString(), processing_error: null })
      .eq("provider", provider).eq("provider_event_id", eventId);
    return completed ? "paid" : "not_eligible";
  }

  if (status === "FAILED" || status === "TF") {
    await admin.from("subscription_payment_attempts")
      .update({ status: "failed", provider_status: status, updated_at: new Date().toISOString() })
      .eq("id", payment.id).eq("status", "pending");
  }
  await admin.from("billing_events")
    .update({ processed_at: new Date().toISOString() })
    .eq("provider", provider).eq("provider_event_id", eventId);
  return status || "pending";
}

async function reconcilePendingPayments() {
  const cutoff = new Date(Date.now() - 30_000).toISOString();
  const now = new Date().toISOString();
  await admin.from("subscription_payment_attempts")
    .update({ status: "expired", updated_at: now })
    .eq("status", "pending").lt("expires_at", now);

  const { data: pending, error } = await admin.from("subscription_payment_attempts")
    .select("*").eq("status", "pending").lt("created_at", cutoff)
    .gt("expires_at", now).order("created_at", { ascending: true }).limit(50);
  if (error) throw error;

  let checked = 0;
  let paid = 0;
  let failed = 0;
  for (const payment of pending || []) {
    try {
      const statusData = payment.provider === "mtn_momo"
        ? await getMtnStatus(payment.provider_reference_id)
        : await getAirtelStatus(payment.provider_reference_id);
      const result = await applyVerifiedStatus(payment.provider, payment, statusData);
      checked++;
      if (result === "paid") paid++;
      if (result === "FAILED" || result === "TF") failed++;
    } catch {
      // Keep the attempt pending for the next reconciliation pass; never infer success.
    }
  }
  return json({ checked, paid, failed });
}

async function processVerifiedCallback(provider: "mtn_momo" | "airtel_money", body: any) {
  const ref = provider === "mtn_momo"
    ? String(body.referenceId ?? body.externalId ?? "")
    : String(body?.transaction?.id ?? body?.data?.transaction?.id ?? "");
  if (!ref) return json({ received: true, verified: false }, 202);

  const { data: payment, error } = await admin
    .from("subscription_payment_attempts")
    .select("*")
    .eq("provider", provider)
    .eq("provider_reference_id", ref)
    .maybeSingle();
  if (error || !payment) return json({ received: true, matched: false }, 202);

  const statusData = provider === "mtn_momo"
    ? await getMtnStatus(payment.provider_reference_id)
    : await getAirtelStatus(payment.provider_reference_id);
  const result = await applyVerifiedStatus(provider, payment, statusData);
  return json({ received: true, verified: true, status: result }, result === "not_eligible" ? 409 : 200);
}

async function startPayment(req: Request) {
  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization) return json({ error: "Authentication required" }, 401);
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json({ error: "Invalid session" }, 401);

  const input = await req.json();
  const businessId = String(input.business_id ?? "");
  const plan = String(input.plan ?? "");
  const interval = String(input.billing_interval ?? "");
  const provider = String(input.provider ?? "");
  const phone = String(input.phone ?? "").replace(/[\s()-]/g, "");
  if (!businessId || !["starter", "professional", "premium"].includes(plan) ||
      !["monthly", "yearly"].includes(interval) ||
      !["mtn_momo", "airtel_money"].includes(provider) ||
      !/^\+?2507\d{8}$/.test(phone)) {
    return json({ error: "Invalid subscription payment details" }, 400);
  }

  const { data: membership } = await admin.from("business_memberships")
    .select("role,status").eq("business_id", businessId).eq("user_id", user.id)
    .eq("status", "active").maybeSingle();
  if (!membership || !["owner", "manager"].includes(membership.role)) {
    return json({ error: "You are not allowed to manage billing for this business" }, 403);
  }

  const { data: business } = await admin.from("businesses")
    .select("id,status").eq("id", businessId).maybeSingle();
  if (!business || business.status === "suspended") {
    return json({ error: "This business cannot start a subscription payment" }, 403);
  }

  const { data: pricing } = await admin.from("business_subscription_plans")
    .select("monthly_amount_minor,yearly_amount_minor,currency,enabled")
    .eq("plan", plan).maybeSingle();
  const amount = interval === "monthly"
    ? pricing?.monthly_amount_minor
    : pricing?.yearly_amount_minor;
  if (!pricing?.enabled || !amount || amount <= 0 || pricing.currency !== "RWF") {
    return json({ error: "This subscription plan is not yet available for payment. Contact Laverdure support." }, 409);
  }

  const recentCutoff = new Date(Date.now() - 60_000).toISOString();
  const { data: recentAttempt } = await admin.from("subscription_payment_attempts")
    .select("id").eq("business_id", businessId).eq("created_by", user.id)
    .gt("created_at", recentCutoff).limit(1).maybeSingle();
  if (recentAttempt) return json({ error: "Please wait a minute before trying another payment." }, 429);

  const { data: openAttempt } = await admin.from("subscription_payment_attempts")
    .select("id").eq("business_id", businessId).eq("status", "pending")
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (openAttempt) return json({ error: "A subscription payment is already pending for this business." }, 409);

  const { data: payment, error: insertError } = await admin
    .from("subscription_payment_attempts")
    .insert({
      business_id: businessId,
      created_by: user.id,
      plan,
      billing_interval: interval,
      provider,
      amount_minor: amount,
      currency: "RWF",
      payer_msisdn: "••••" + phone.slice(-4),
      provider_reference_id: reference,
    })
    .select("*").single();
  if (insertError || !payment) return json({ error: "Could not create payment attempt" }, 500);

  try {
    if (provider === "mtn_momo") await initiateMtn({ ...payment, payer_msisdn: phone });
    else await initiateAirtel({ ...payment, payer_msisdn: phone });
    return json({
      payment_id: payment.id,
      status: "pending",
      provider,
      amount,
      currency: "RWF",
      message: "Approve the payment prompt on your mobile phone. Laverdure will activate the subscription only after provider-side verification.",
    }, 202);
  } catch (error) {
    await admin.from("subscription_payment_attempts").update({
      status: "failed",
      failure_reason: "Provider request rejected or unavailable",
      updated_at: new Date().toISOString(),
    }).eq("id", payment.id).eq("status", "pending");
    return json({ error: "The provider did not accept the payment request. No subscription was activated." }, 502);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = new URL(req.url);
    const provider = url.searchParams.get("provider");
    if (url.searchParams.get("action") === "reconcile") {
      const expected = env("BILLING_RECONCILE_TOKEN");
      const supplied = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      if (!equalSecret(supplied, expected)) return json({ error: "Unauthorized" }, 401);
      return await reconcilePendingPayments();
    }
    if (provider === "mtn_momo" || provider === "airtel_money") {
      const supplied = url.searchParams.get("callback_token") ?? "";
      const expected = provider === "mtn_momo"
        ? env("MTN_CALLBACK_TOKEN")
        : env("AIRTEL_CALLBACK_TOKEN");
      if (!equalSecret(supplied, expected)) return json({ error: "Unauthorized callback" }, 401);
      const body = await req.json();
      return await processVerifiedCallback(provider, body);
    }
    if (!provider) return await startPayment(req);
    return json({ error: "Unknown payment action" }, 404);
  } catch (error) {
    // Do not return provider credentials, bearer tokens, or raw request payloads.
    return json({ error: "Payment processing failed", detail: String(error).slice(0, 180) }, 500);
  }
});
