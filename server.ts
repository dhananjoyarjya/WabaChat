import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { decryptSecret, encryptSecret, verifyHmacSha256Hex } from './server/crypto.ts';
import {
  completeMetaEmbeddedSignup,
  fetchLiveMetaAccountStatus,
  getMetaEnvConfig,
} from './server/metaWhatsApp.ts';
import { createQuickRepliesRouter } from './server/quickReplies.ts';
import {
  getSupabaseAdmin,
  getSupabaseForToken,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './server/supabaseAdmin.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const PLAN_PRICES_PAISE: Record<string, number> = {
  lite: 29900,
  starter: 59900,
  growth: 99900,
  business: 149900,
  pro: 199900,
};

const ADDON_PRICES_PAISE: Record<number, number> = {
  100: 300000,
  200: 600000,
};

interface AuthedRequest extends Request {
  rawBody?: Buffer;
  user?: { id: string; email?: string };
  jwt?: string;
}

async function requireUser(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing Authorization Bearer token' });
    return;
  }

  const userSb = getSupabaseForToken(token);
  const { data, error } = await userSb.auth.getUser();
  if (error || !data.user) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }

  req.user = { id: data.user.id, email: data.user.email };
  req.jwt = token;
  next();
}

async function sendFcmNotification(
  tokens: string[],
  title: string,
  body: string,
  data?: Record<string, string>
) {
  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const projectId = process.env.FIREBASE_PROJECT_ID || 'wabachat-ca83f';
  if (!saRaw || tokens.length === 0) return { sent: 0 };

  try {
    const sa = JSON.parse(saRaw);
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    ).toString('base64url');

    const sign = crypto.createSign('RSA-SHA256');
    sign.update(`${header}.${claim}`);
    const jwtAssertion = `${header}.${claim}.${sign.sign(sa.private_key, 'base64url')}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwtAssertion,
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) return { sent: 0 };

    let sent = 0;
    for (const token of tokens) {
      const fcmRes = await fetch(
        `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenJson.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: { title, body },
              data: data || {},
            },
          }),
        }
      );
      if (fcmRes.ok) sent += 1;
    }
    return { sent };
  } catch {
    return { sent: 0 };
  }
}

async function generateAiReplyText(
  provider: string,
  apiKey: string,
  systemPromptEn: string,
  knowledgeSnippets: string[],
  customerMessage: string,
  targetLanguage: string
): Promise<string> {
  const kbContext =
    knowledgeSnippets.length > 0
      ? `\n\nEnglish Knowledge Base:\n${knowledgeSnippets.join('\n---\n')}`
      : '';

  const instruction = `${systemPromptEn}\n\nIMPORTANT RULES:\n1. You are trained strictly on the English knowledge base provided below.\n2. Always reply fluently in the customer's language (${targetLanguage || 'auto-detect from customer message'}).\n3. Keep replies concise, accurate, and helpful for WhatsApp Business messaging.${kbContext}`;

  if (provider === 'Gemini') {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: customerMessage,
      config: { systemInstruction: instruction },
    });
    return response.text || '';
  }

  const endpoint =
    provider === 'Grok'
      ? 'https://api.x.ai/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
  const model = provider === 'Grok' ? 'grok-2-latest' : 'gpt-4o-mini';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: customerMessage },
      ],
      temperature: 0.4,
    }),
  });

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `${provider} request failed`);
  }
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as AuthedRequest).rawBody = buf;
      },
    })
  );

  // 1. Health & Schema Diagnostics
  app.get('/api/health', async (_req, res) => {
    let schemaReady = false;
    let schemaError = '';
    try {
      const checkRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=id&limit=1`, {
        headers: { apikey: SUPABASE_ANON_KEY },
      });
      if (checkRes.ok || checkRes.status === 401 || checkRes.status === 403) {
        schemaReady = true;
      } else {
        const body = await checkRes.text();
        schemaError = body;
      }
    } catch (err) {
      schemaError = String(err);
    }

    res.json({
      ok: true,
      supabaseUrl: SUPABASE_URL,
      schemaReady,
      schemaError: schemaReady ? null : schemaError,
      integrations: {
        supabaseAdmin: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
        razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        razorpayWebhook: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
        metaApp: Boolean(getMetaEnvConfig().appId && getMetaEnvConfig().appSecret),
        metaEmbeddedConfig: Boolean(getMetaEnvConfig().configId),
        metaWebhookVerify: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
        fcmServer: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
      },
    });
  });

  app.get('/api/setup/migration.sql', (_req, res) => {
    const sqlPath = path.resolve(__dirname, 'supabase/migrations/001_wabachat_schema.sql');
    if (!fs.existsSync(sqlPath)) {
      res.status(404).send('-- Migration file not found');
      return;
    }
    res.type('text/plain').send(fs.readFileSync(sqlPath, 'utf8'));
  });

  app.get('/api/setup/quick-replies.sql', (_req, res) => {
    const sqlPath = path.resolve(__dirname, 'supabase/migrations/002_quick_replies.sql');
    if (!fs.existsSync(sqlPath)) {
      res.status(404).send('-- Migration file not found');
      return;
    }
    res.type('text/plain').send(fs.readFileSync(sqlPath, 'utf8'));
  });

  app.post('/api/auth/ensure-profile', requireUser, async (req: AuthedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Server service role key not configured.' });
      return;
    }

    const email = (req.user!.email || '').toLowerCase();
    const { data: existing } = await admin
      .from('profiles')
      .select('*')
      .eq('id', req.user!.id)
      .maybeSingle();

    if (existing) {
      res.json({ profile: existing });
      return;
    }

    const { data: inserted, error: insertErr } = await admin
      .from('profiles')
      .insert({
        id: req.user!.id,
        email,
        full_name: email.split('@')[0] || 'User',
        role: 'customer',
      })
      .select()
      .single();

    if (insertErr) {
      res.status(400).json({ error: insertErr.message });
      return;
    }

    await admin.from('subscriptions').insert({
      user_id: req.user!.id,
      plan_id: 'trial',
      status: 'active',
      starts_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
    });

    await admin
      .from('storage_usage')
      .upsert({ user_id: req.user!.id, bytes_used: 0 }, { onConflict: 'user_id' });

    res.json({ profile: inserted });
  });

  // 2. Razorpay Checkout & Verification
  app.post('/api/razorpay/create-order', requireUser, async (req: AuthedRequest, res) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      res.status(503).json({
        error: 'Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured on the server.',
      });
      return;
    }

    const admin = getSupabaseAdmin();
    const db = admin || getSupabaseForToken(req.jwt!);
    const { plan, addon_gb } = req.body as { plan?: string; addon_gb?: number };

    let amountPaise = 0;
    let kind = '';
    let referenceId = '';

    if (plan && PLAN_PRICES_PAISE[plan]) {
      amountPaise = PLAN_PRICES_PAISE[plan];
      kind = 'plan';
      referenceId = plan;
    } else if (addon_gb && ADDON_PRICES_PAISE[Number(addon_gb)]) {
      const { data: sub } = await db
        .from('subscriptions')
        .select('plan_id')
        .eq('user_id', req.user!.id)
        .eq('status', 'active')
        .order('starts_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sub?.plan_id !== 'pro') {
        res.status(403).json({ error: 'Extra storage packs are available only on Grand Master (₹1,999).' });
        return;
      }
      amountPaise = ADDON_PRICES_PAISE[Number(addon_gb)];
      kind = 'addon';
      referenceId = String(addon_gb);
    } else {
      res.status(400).json({ error: 'Invalid plan or storage pack selection.' });
      return;
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: `wbc_${Date.now()}_${req.user!.id.slice(0, 8)}`,
        notes: { user_id: req.user!.id, kind, reference_id: referenceId },
      }),
    });

    const order = (await rzpRes.json()) as { id?: string; error?: { description?: string } };
    if (!rzpRes.ok || !order.id) {
      res.status(502).json({ error: order.error?.description || 'Failed to create Razorpay order.' });
      return;
    }

    if (admin) {
      await admin.from('payment_transactions').insert({
        user_id: req.user!.id,
        kind,
        reference_id: referenceId,
        razorpay_order_id: order.id,
        amount_paise: amountPaise,
        status: 'created',
      });
    }

    res.json({ key: keyId, order_id: order.id, amount: amountPaise, currency: 'INR' });
  });

  app.post('/api/razorpay/verify-payment', requireUser, async (req: AuthedRequest, res) => {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      res.status(503).json({ error: 'Razorpay key secret not configured on server.' });
      return;
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, plan, addon_gb } = req.body as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
      plan?: string;
      addon_gb?: number;
    };

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      res.status(400).json({ error: 'Missing Razorpay payment confirmation fields.' });
      return;
    }

    const isValid = verifyHmacSha256Hex(
      keySecret,
      `${razorpay_order_id}|${razorpay_payment_id}`,
      razorpay_signature
    );

    if (!isValid) {
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({
        error: 'SUPABASE_SERVICE_ROLE_KEY must be configured on the server to finalize subscriptions.',
      });
      return;
    }

    const { data: tx } = await admin
      .from('payment_transactions')
      .select('*')
      .eq('razorpay_order_id', razorpay_order_id)
      .eq('user_id', req.user!.id)
      .maybeSingle();

    const kind = tx?.kind || (addon_gb ? 'addon' : 'plan');
    const referenceId = tx?.reference_id || (addon_gb ? String(addon_gb) : plan || '');

    if (tx && tx.status !== 'paid') {
      await admin
        .from('payment_transactions')
        .update({ status: 'paid', razorpay_payment_id })
        .eq('id', tx.id);
    }

    if (kind === 'plan' && PLAN_PRICES_PAISE[referenceId]) {
      await admin
        .from('subscriptions')
        .update({ status: 'expired' })
        .eq('user_id', req.user!.id)
        .eq('status', 'active');

      await admin.from('subscriptions').insert({
        user_id: req.user!.id,
        plan_id: referenceId,
        status: 'active',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        razorpay_order_id,
        razorpay_payment_id,
      });
    } else if (kind === 'addon' && ADDON_PRICES_PAISE[Number(referenceId)]) {
      const gb = Number(referenceId);
      await admin.from('storage_addons').insert({
        user_id: req.user!.id,
        gb,
        amount_inr: Math.round(ADDON_PRICES_PAISE[gb] / 100),
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        razorpay_order_id,
        razorpay_payment_id,
      });
    }

    res.json({ ok: true });
  });

  app.post('/api/razorpay/create-payment-link', requireUser, async (req: AuthedRequest, res) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      res.status(503).json({ error: 'Razorpay credentials not configured on server.' });
      return;
    }

    const { title, amount_inr, contact_id, customer_name, customer_phone } = req.body as {
      title?: string;
      amount_inr?: number;
      contact_id?: string;
      customer_name?: string;
      customer_phone?: string;
    };

    const amount = Number(amount_inr);
    if (!title || !Number.isFinite(amount) || amount < 1) {
      res.status(400).json({ error: 'Valid title and amount (>= ₹1) are required.' });
      return;
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(amount * 100),
        currency: 'INR',
        description: title.slice(0, 200),
        customer: {
          name: customer_name || 'Customer',
          contact: customer_phone || undefined,
        },
        notify: { sms: false, email: false },
        notes: { user_id: req.user!.id },
      }),
    });

    const linkData = (await rzpRes.json()) as {
      id?: string;
      short_url?: string;
      status?: string;
      error?: { description?: string };
    };
    if (!rzpRes.ok || !linkData.id) {
      res.status(502).json({ error: linkData.error?.description || 'Failed to create Razorpay payment link.' });
      return;
    }

    const userSb = getSupabaseForToken(req.jwt!);
    const { data: saved, error: dbErr } = await userSb
      .from('payment_links')
      .insert({
        user_id: req.user!.id,
        contact_id: contact_id || null,
        title,
        amount_inr: amount,
        razorpay_payment_link_id: linkData.id,
        short_url: linkData.short_url,
        status: linkData.status || 'created',
      })
      .select()
      .single();

    if (dbErr) {
      res.status(400).json({ error: dbErr.message });
      return;
    }

    res.json({ payment_link: saved });
  });

  app.post('/api/webhooks/razorpay', async (req: AuthedRequest, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));

    if (!verifyHmacSha256Hex(webhookSecret, rawBody, signature)) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Server service role not configured' });
      return;
    }

    const event = req.body?.event;
    if (event === 'payment.captured' || event === 'order.paid') {
      const payment = req.body?.payload?.payment?.entity;
      const orderId = payment?.order_id;
      const paymentId = payment?.id;

      if (orderId) {
        const { data: tx } = await admin
          .from('payment_transactions')
          .select('*')
          .eq('razorpay_order_id', orderId)
          .maybeSingle();

        if (tx && tx.status !== 'paid') {
          await admin
            .from('payment_transactions')
            .update({ status: 'paid', razorpay_payment_id: paymentId })
            .eq('id', tx.id);

          if (tx.kind === 'plan') {
            await admin
              .from('subscriptions')
              .update({ status: 'expired' })
              .eq('user_id', tx.user_id)
              .eq('status', 'active');

            await admin.from('subscriptions').insert({
              user_id: tx.user_id,
              plan_id: tx.reference_id,
              status: 'active',
              starts_at: new Date().toISOString(),
              expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
              razorpay_order_id: orderId,
              razorpay_payment_id: paymentId,
            });
          } else if (tx.kind === 'addon') {
            await admin.from('storage_addons').insert({
              user_id: tx.user_id,
              gb: Number(tx.reference_id),
              amount_inr: Math.round(tx.amount_paise / 100),
              starts_at: new Date().toISOString(),
              expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
              razorpay_order_id: orderId,
              razorpay_payment_id: paymentId,
            });
          }
        }
      }
    }

    res.json({ ok: true });
  });

  // 3. Meta / WhatsApp Cloud API Webhook & Messaging
  app.get('/api/webhooks/meta', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;

    if (mode === 'subscribe' && expected && token === expected) {
      res.status(200).send(String(challenge || ''));
      return;
    }
    res.status(403).send('Forbidden');
  });

  app.post('/api/webhooks/meta', async (req: AuthedRequest, res) => {
    const appSecret = process.env.META_APP_SECRET || '';
    const sigHeader = String(req.headers['x-hub-signature-256'] || '');
    const expectedHex = sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : '';
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));

    if (!verifyHmacSha256Hex(appSecret, rawBody, expectedHex)) {
      res.status(401).json({ error: 'Invalid Meta signature' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(200).json({ received: true, note: 'Service role key unset' });
      return;
    }

    for (const entry of req.body?.entry || []) {
      const entryWabaId = String(entry?.id || '').trim();

      for (const change of entry?.changes || []) {
        const field = String(change?.field || '');
        const value = change?.value || {};

        // A. Meta Display Name Review Update (APPROVED / REJECTED / PENDING / DEFERRED)
        if (field === 'phone_number_name_update' && entryWabaId) {
          const decision = String(value.decision || '').toUpperCase();
          const reason = String(value.rejection_reason || '').trim();
          const requestedName = String(value.requested_display_name || '').trim();
          const phoneNumber = String(value.display_phone_number || '').trim();

          const nextStatus =
            decision === 'APPROVED'
              ? 'connected'
              : decision === 'REJECTED' || decision === 'DECLINED'
              ? reason
                ? `rejected: ${reason}`
                : 'rejected'
              : 'pending_review';

          const { data: matchedAccounts } = await admin
            .from('whatsapp_accounts')
            .select('id, user_id, display_phone')
            .eq('waba_id', entryWabaId);

          for (const acc of matchedAccounts || []) {
            if (phoneNumber && acc.display_phone && acc.display_phone !== phoneNumber) continue;
            await admin
              .from('whatsapp_accounts')
              .update({
                verify_status: nextStatus,
                ...(decision === 'APPROVED' && requestedName ? { business_name: requestedName } : {}),
              })
              .eq('id', acc.id);

            const { data: tokens } = await admin
              .from('fcm_tokens')
              .select('token')
              .eq('user_id', acc.user_id);

            await sendFcmNotification(
              (tokens || []).map((t) => t.token),
              decision === 'APPROVED'
                ? 'WhatsApp Display Name Approved'
                : decision === 'REJECTED' || decision === 'DECLINED'
                ? 'WhatsApp Display Name Rejected'
                : 'WhatsApp Review Update',
              decision === 'APPROVED'
                ? `${requestedName || 'Your business name'} is now approved and active.`
                : reason || `Meta review status: ${decision || 'Pending'}`,
              { waba_id: entryWabaId }
            );
          }
          continue;
        }

        // B. Meta WABA Account Review / Policy Update (APPROVED / REJECTED / DISABLED / VERIFIED)
        if ((field === 'account_review_update' || field === 'account_update') && entryWabaId) {
          const decision = String(value.decision || value.event || '').toUpperCase();
          const nextStatus =
            decision === 'APPROVED' || decision === 'VERIFIED_ACCOUNT'
              ? 'connected'
              : decision === 'REJECTED' || decision === 'DISABLED_UPDATE'
              ? 'rejected'
              : decision === 'ACCOUNT_VIOLATION' || decision === 'ACCOUNT_RESTRICTION'
              ? 'restricted'
              : 'pending_review';

          const { data: wabaAccounts } = await admin
            .from('whatsapp_accounts')
            .select('id, user_id')
            .eq('waba_id', entryWabaId);

          for (const acc of wabaAccounts || []) {
            await admin
              .from('whatsapp_accounts')
              .update({ verify_status: nextStatus })
              .eq('id', acc.id);

            const { data: tokens } = await admin
              .from('fcm_tokens')
              .select('token')
              .eq('user_id', acc.user_id);

            await sendFcmNotification(
              (tokens || []).map((t) => t.token),
              nextStatus === 'connected'
                ? 'WhatsApp Account Approved'
                : nextStatus === 'rejected'
                ? 'WhatsApp Account Rejected by Meta'
                : 'WhatsApp Account Status Updated',
              `Meta status: ${decision || nextStatus}`,
              { waba_id: entryWabaId }
            );
          }
          continue;
        }

        // C. Phone Number Quality & Status Update (CONNECTED / FLAGGED / RESTRICTED / BANNED)
        if (field === 'phone_number_quality_update' && entryWabaId) {
          const evt = String(value.event || '').toUpperCase();
          const phoneNumber = String(value.display_phone_number || '').trim();
          const nextStatus =
            evt === 'CONNECTED'
              ? 'connected'
              : evt === 'BANNED'
              ? 'rejected'
              : evt === 'FLAGGED' || evt === 'RESTRICTED'
              ? 'restricted'
              : 'pending';

          const { data: wabaAccounts } = await admin
            .from('whatsapp_accounts')
            .select('id, display_phone')
            .eq('waba_id', entryWabaId);

          for (const acc of wabaAccounts || []) {
            if (phoneNumber && acc.display_phone && acc.display_phone !== phoneNumber) continue;
            await admin
              .from('whatsapp_accounts')
              .update({ verify_status: nextStatus })
              .eq('id', acc.id);
          }
          continue;
        }

        // D. Inbound WhatsApp Messages & Outbound Message Statuses
        const phoneNumberId = value?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;

        const { data: account } = await admin
          .from('whatsapp_accounts')
          .select('*')
          .eq('phone_number_id', phoneNumberId)
          .maybeSingle();

        if (!account) continue;

        for (const st of value.statuses || []) {
          const waId = String(st.id || '');
          const nextMsgStatus = String(st.status || '').toLowerCase();
          if (waId && ['sent', 'delivered', 'read', 'failed'].includes(nextMsgStatus)) {
            await admin
              .from('whatsapp_messages')
              .update({ status: nextMsgStatus })
              .eq('wa_message_id', waId);
          }
        }

        for (const msg of value.messages || []) {
          const fromPhone = String(msg.from || '');
          const profileName = String(value.contacts?.[0]?.profile?.name || fromPhone);
          const textBody = String(msg.text?.body || msg.button?.text || `[${msg.type || 'media'}]`);

          const { data: contact } = await admin
            .from('contacts')
            .upsert(
              { user_id: account.user_id, phone: fromPhone, name: profileName, opted_in: true },
              { onConflict: 'user_id,phone' }
            )
            .select()
            .single();

          if (!contact) continue;

          const { data: convo } = await admin
            .from('whatsapp_conversations')
            .upsert(
              {
                user_id: account.user_id,
                contact_id: contact.id,
                last_message_at: new Date().toISOString(),
                last_preview: textBody.slice(0, 140),
                status: 'open',
              },
              { onConflict: 'user_id,contact_id' }
            )
            .select()
            .single();

          if (convo) {
            await admin.from('whatsapp_messages').insert({
              user_id: account.user_id,
              conversation_id: convo.id,
              contact_id: contact.id,
              direction: 'inbound',
              wa_message_id: msg.id,
              body: textBody,
              media_bytes: Buffer.byteLength(textBody, 'utf8'),
              status: 'delivered',
            });

            const { data: tokens } = await admin
              .from('fcm_tokens')
              .select('token')
              .eq('user_id', account.user_id);

            await sendFcmNotification(
              (tokens || []).map((t) => t.token),
              `WhatsApp from ${profileName}`,
              textBody.slice(0, 100),
              { conversation_id: convo.id }
            );
          }
        }
      }
    }

    res.json({ received: true });
  });

  // Public Meta Embedded Signup configuration (never exposes META_APP_SECRET)
  app.get('/api/whatsapp/meta-config', (_req, res) => {
    const cfg = getMetaEnvConfig();
    res.json({
      appId: cfg.appId,
      configId: cfg.configId,
      graphApiVersion: cfg.graphApiVersion,
      configured: Boolean(cfg.appId && cfg.configId),
    });
  });

  // Step 4 Backend Token Exchange & Setup for Meta Embedded Signup
  app.post('/api/whatsapp/embedded-signup', requireUser, async (req: AuthedRequest, res) => {
    const { code, waba_id, phone_number_id, business_id, pin } = req.body as {
      code?: string;
      waba_id?: string;
      phone_number_id?: string;
      business_id?: string;
      pin?: string;
    };

    if (!code || typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Authorization code from Meta popup is required.' });
      return;
    }

    try {
      const setup = await completeMetaEmbeddedSignup({
        code: code.trim(),
        wabaId: waba_id,
        phoneNumberId: phone_number_id,
        businessId: business_id,
        pin,
      });

      const userSb = getSupabaseForToken(req.jwt!);
      const { data: existing } = await userSb
        .from('whatsapp_accounts')
        .select('id')
        .eq('user_id', req.user!.id)
        .eq('phone_number_id', setup.phoneNumberId)
        .maybeSingle();

      const payload = {
        user_id: req.user!.id,
        waba_id: setup.wabaId,
        phone_number_id: setup.phoneNumberId,
        display_phone: setup.displayPhone || null,
        business_name: setup.businessName || null,
        access_token_enc: encryptSecret(setup.accessToken),
        verify_status: setup.verifyStatus,
      };

      const query = existing
        ? userSb
            .from('whatsapp_accounts')
            .update(payload)
            .eq('id', existing.id)
            .select('id, waba_id, phone_number_id, display_phone, business_name, verify_status, created_at')
            .single()
        : userSb
            .from('whatsapp_accounts')
            .insert(payload)
            .select('id, waba_id, phone_number_id, display_phone, business_name, verify_status, created_at')
            .single();

      const { data: saved, error: dbErr } = await query;
      if (dbErr) {
        res.status(400).json({ error: dbErr.message });
        return;
      }

      res.json({
        account: saved,
        cloudRegistered: setup.cloudRegistered,
        statusDetails: setup.statusDetails,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Meta Embedded Signup setup failed.',
      });
    }
  });

  // Live Meta verification & review status sync (queries Meta Graph API + updates DB)
  app.get('/api/whatsapp/accounts/status', requireUser, async (req: AuthedRequest, res) => {
    const userSb = getSupabaseForToken(req.jwt!);
    const { data: accounts, error } = await userSb
      .from('whatsapp_accounts')
      .select('id, waba_id, phone_number_id, display_phone, business_name, verify_status, access_token_enc, created_at')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const cfg = getMetaEnvConfig();
    const enriched = await Promise.all(
      (accounts || []).map(async (acc) => {
        const base = {
          id: acc.id,
          waba_id: acc.waba_id,
          phone_number_id: acc.phone_number_id,
          display_phone: acc.display_phone,
          business_name: acc.business_name,
          verify_status: acc.verify_status,
          created_at: acc.created_at,
        };

        try {
          const token = decryptSecret(acc.access_token_enc);
          const live = await fetchLiveMetaAccountStatus({
            wabaId: acc.waba_id,
            phoneNumberId: acc.phone_number_id,
            accessToken: token,
            cfg,
          });

          // Preserve detailed rejection reason if webhook recorded one and status is still rejected
          const nextVerifyStatus =
            live.derivedStatus === 'rejected' &&
            String(acc.verify_status || '').startsWith('rejected:')
              ? acc.verify_status
              : live.derivedStatus;

          if (
            nextVerifyStatus !== acc.verify_status ||
            (live.displayPhone && live.displayPhone !== acc.display_phone) ||
            (live.businessName && live.businessName !== acc.business_name)
          ) {
            await userSb
              .from('whatsapp_accounts')
              .update({
                verify_status: nextVerifyStatus,
                display_phone: live.displayPhone || acc.display_phone,
                business_name: live.businessName || acc.business_name,
              })
              .eq('id', acc.id);
          }

          return {
            ...base,
            display_phone: live.displayPhone || acc.display_phone,
            business_name: live.businessName || acc.business_name,
            verify_status: nextVerifyStatus,
            statusDetails: live,
          };
        } catch {
          return { ...base, statusDetails: null };
        }
      })
    );

    res.json({ accounts: enriched });
  });

  // Step 1: Register a brand-new phone number under WABA & request Meta SMS/Voice OTP
  app.post('/api/whatsapp/register-number/start', requireUser, async (req: AuthedRequest, res) => {
    const { waba_id, access_token, cc, phone_number, verified_name, code_method } = req.body as {
      waba_id?: string;
      access_token?: string;
      cc?: string;
      phone_number?: string;
      verified_name?: string;
      code_method?: 'SMS' | 'VOICE';
    };

    const cleanWaba = String(waba_id || '').trim();
    const cleanToken = String(access_token || '').trim();
    const cleanCc = String(cc || '').replace(/\D/g, '');
    const cleanPhone = String(phone_number || '').replace(/\D/g, '');
    const cleanName = String(verified_name || '').trim();
    const method = code_method === 'VOICE' ? 'VOICE' : 'SMS';

    if (!/^\d{5,30}$/.test(cleanWaba) || !cleanToken || !cleanCc || !cleanPhone || !cleanName) {
      res.status(400).json({
        error: 'Valid WABA ID, Access Token, Country Code, Phone Number, and Business Display Name are required.',
      });
      return;
    }

    // Create phone number on WABA
    const createRes = await fetch(`https://graph.facebook.com/v21.0/${cleanWaba}/phone_numbers`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        cc: cleanCc,
        phone_number: cleanPhone,
        verified_name: cleanName,
      }),
    });
    const createJson = (await createRes.json()) as {
      id?: string;
      error?: { message?: string };
    };

    if (!createRes.ok || !createJson.id || !/^\d{5,30}$/.test(createJson.id)) {
      res.status(400).json({
        error: createJson.error?.message || 'Meta could not add this phone number to the WABA.',
      });
      return;
    }

    const phoneNumberId = createJson.id;

    // Request SMS / Voice OTP verification code
    const otpRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/request_code`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code_method: method, language: 'en_US' }),
    });
    const otpJson = (await otpRes.json()) as { success?: boolean; error?: { message?: string } };

    if (!otpRes.ok) {
      res.status(400).json({
        error: otpJson.error?.message || 'Number added, but Meta could not send the OTP verification code.',
      });
      return;
    }

    res.json({
      ok: true,
      phone_number_id: phoneNumberId,
      display_phone: `+${cleanCc}${cleanPhone}`,
      business_name: cleanName,
    });
  });

  // Step 2: Verify the SMS/Voice OTP code with Meta Cloud API
  app.post('/api/whatsapp/register-number/verify', requireUser, async (req: AuthedRequest, res) => {
    const { phone_number_id, access_token, code } = req.body as {
      phone_number_id?: string;
      access_token?: string;
      code?: string;
    };

    const cleanPhoneId = String(phone_number_id || '').trim();
    const cleanToken = String(access_token || '').trim();
    const cleanCode = String(code || '').replace(/\D/g, '');

    if (!/^\d{5,30}$/.test(cleanPhoneId) || !cleanToken || cleanCode.length < 4) {
      res.status(400).json({ error: 'Phone Number ID, Access Token, and 6-digit OTP code are required.' });
      return;
    }

    const verifyRes = await fetch(`https://graph.facebook.com/v21.0/${cleanPhoneId}/verify_code`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: cleanCode }),
    });
    const verifyJson = (await verifyRes.json()) as { success?: boolean; error?: { message?: string } };

    if (!verifyRes.ok) {
      res.status(400).json({
        error: verifyJson.error?.message || 'OTP verification failed with Meta.',
      });
      return;
    }

    res.json({ ok: true });
  });

  // Step 3: Register number with 6-digit Cloud API PIN, subscribe WABA, and save to workspace
  app.post('/api/whatsapp/register-number/activate', requireUser, async (req: AuthedRequest, res) => {
    const { waba_id, phone_number_id, access_token, pin, display_phone, business_name } = req.body as {
      waba_id?: string;
      phone_number_id?: string;
      access_token?: string;
      pin?: string;
      display_phone?: string;
      business_name?: string;
    };

    const cleanWaba = String(waba_id || '').trim();
    const cleanPhoneId = String(phone_number_id || '').trim();
    const cleanToken = String(access_token || '').trim();
    const cleanPin = String(pin || '').replace(/\D/g, '');

    if (!/^\d{5,30}$/.test(cleanWaba) || !/^\d{5,30}$/.test(cleanPhoneId) || !cleanToken || cleanPin.length !== 6) {
      res.status(400).json({ error: 'WABA ID, Phone Number ID, Access Token, and a 6-digit PIN are required.' });
      return;
    }

    const regRes = await fetch(`https://graph.facebook.com/v21.0/${cleanPhoneId}/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin: cleanPin }),
    });
    const regJson = (await regRes.json()) as { success?: boolean; error?: { message?: string } };

    if (!regRes.ok) {
      res.status(400).json({
        error: regJson.error?.message || 'Meta could not activate this number on Cloud API.',
      });
      return;
    }

    await fetch(`https://graph.facebook.com/v21.0/${cleanWaba}/subscribed_apps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cleanToken}` },
    }).catch(() => {});

    const userSb = getSupabaseForToken(req.jwt!);
    const { data: saved, error: dbErr } = await userSb
      .from('whatsapp_accounts')
      .insert({
        user_id: req.user!.id,
        waba_id: cleanWaba,
        phone_number_id: cleanPhoneId,
        display_phone: display_phone || null,
        business_name: business_name || null,
        access_token_enc: encryptSecret(cleanToken),
        verify_status: 'connected',
      })
      .select('id, waba_id, phone_number_id, display_phone, business_name, verify_status, created_at')
      .single();

    if (dbErr) {
      res.status(400).json({ error: dbErr.message });
      return;
    }

    res.json({ account: saved });
  });

  app.post('/api/whatsapp/connect', requireUser, async (req: AuthedRequest, res) => {
    const { waba_id, phone_number_id, display_phone, business_name, access_token } = req.body as {
      waba_id?: string;
      phone_number_id?: string;
      display_phone?: string;
      business_name?: string;
      access_token?: string;
    };

    const cleanWaba = String(waba_id || '').trim();
    const cleanPhoneId = String(phone_number_id || '').trim();
    const cleanToken = String(access_token || '').trim();

    if (!/^\d{5,30}$/.test(cleanWaba) || !/^\d{5,30}$/.test(cleanPhoneId) || !cleanToken) {
      res.status(400).json({ error: 'Valid numeric WABA ID, Phone Number ID, and Permanent Access Token are required.' });
      return;
    }

    let verifiedPhone = display_phone || '';
    let verifiedName = business_name || '';

    const metaRes = await fetch(
      `https://graph.facebook.com/v21.0/${cleanPhoneId}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${cleanToken}` } }
    );
    const metaJson = (await metaRes.json()) as {
      display_phone_number?: string;
      verified_name?: string;
      error?: { message?: string };
    };

    if (!metaRes.ok) {
      res.status(400).json({
        error: metaJson.error?.message || 'Meta Graph API rejected the Phone Number ID or Access Token.',
      });
      return;
    }

    verifiedPhone = metaJson.display_phone_number || verifiedPhone;
    verifiedName = metaJson.verified_name || verifiedName;

    // Auto-subscribe webhook so customer receives live WhatsApp messages
    await fetch(`https://graph.facebook.com/v21.0/${cleanWaba}/subscribed_apps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cleanToken}` },
    }).catch(() => {});

    const userSb = getSupabaseForToken(req.jwt!);
    const { data: saved, error: dbErr } = await userSb
      .from('whatsapp_accounts')
      .insert({
        user_id: req.user!.id,
        waba_id: cleanWaba,
        phone_number_id: cleanPhoneId,
        display_phone: verifiedPhone,
        business_name: verifiedName,
        access_token_enc: encryptSecret(cleanToken),
        verify_status: 'connected',
      })
      .select('id, waba_id, phone_number_id, display_phone, business_name, verify_status, created_at')
      .single();

    if (dbErr) {
      res.status(400).json({ error: dbErr.message });
      return;
    }

    res.json({ account: saved });
  });

  app.post('/api/whatsapp/send', requireUser, async (req: AuthedRequest, res) => {
    const {
      conversation_id,
      contact_id,
      to_phone,
      contact_name,
      body,
      template_name,
      template_language,
    } = req.body as {
      conversation_id?: string;
      contact_id?: string;
      to_phone?: string;
      contact_name?: string;
      body?: string;
      template_name?: string;
      template_language?: string;
    };

    const cleanPhone = String(to_phone || '').replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 7 || (!body && !template_name)) {
      res.status(400).json({ error: 'Valid recipient phone number and message body or template are required.' });
      return;
    }

    const userSb = getSupabaseForToken(req.jwt!);
    const { data: account } = await userSb
      .from('whatsapp_accounts')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!account || !/^\d{5,30}$/.test(String(account.phone_number_id))) {
      res.status(400).json({ error: 'Register or connect your WhatsApp Business number first.' });
      return;
    }

    const accessToken = decryptSecret(account.access_token_enc);
    const metaPayload = template_name
      ? {
          messaging_product: 'whatsapp',
          to: cleanPhone,
          type: 'template',
          template: {
            name: template_name,
            language: { code: template_language || 'en_US' },
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanPhone,
          type: 'text',
          text: { preview_url: false, body },
        };

    const { graphApiVersion } = getMetaEnvConfig();
    const metaRes = await fetch(
      `https://graph.facebook.com/${graphApiVersion}/${account.phone_number_id}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metaPayload),
      }
    );

    const metaData = (await metaRes.json()) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string };
    };

    if (!metaRes.ok) {
      res.status(502).json({ error: metaData.error?.message || 'Meta Cloud API send failed.' });
      return;
    }

    const messageText = body || `[Template: ${template_name}]`;
    const waMessageId = metaData.messages?.[0]?.id || null;

    let resolvedContactId = contact_id || null;
    let resolvedConvoId = conversation_id || null;

    if (!resolvedContactId) {
      const { data: upsertedContact } = await userSb
        .from('contacts')
        .upsert(
          {
            user_id: req.user!.id,
            phone: cleanPhone,
            name: (contact_name || '').trim() || `+${cleanPhone}`,
            opted_in: true,
          },
          { onConflict: 'user_id,phone' }
        )
        .select('id')
        .single();
      resolvedContactId = upsertedContact?.id || null;
    }

    if (!resolvedConvoId && resolvedContactId) {
      const { data: upsertedConvo } = await userSb
        .from('whatsapp_conversations')
        .upsert(
          {
            user_id: req.user!.id,
            contact_id: resolvedContactId,
            last_message_at: new Date().toISOString(),
            last_preview: messageText.slice(0, 140),
            status: 'open',
          },
          { onConflict: 'user_id,contact_id' }
        )
        .select('id')
        .single();
      resolvedConvoId = upsertedConvo?.id || null;
    }

    if (resolvedConvoId && resolvedContactId) {
      await userSb.from('whatsapp_messages').insert({
        user_id: req.user!.id,
        conversation_id: resolvedConvoId,
        contact_id: resolvedContactId,
        direction: 'outbound',
        wa_message_id: waMessageId,
        body: messageText,
        media_bytes: Buffer.byteLength(messageText, 'utf8'),
        status: 'sent',
      });

      await userSb
        .from('whatsapp_conversations')
        .update({
          last_message_at: new Date().toISOString(),
          last_preview: messageText.slice(0, 140),
        })
        .eq('id', resolvedConvoId);
    }

    res.json({
      ok: true,
      wa_message_id: waMessageId,
      conversation_id: resolvedConvoId,
      contact_id: resolvedContactId,
    });
  });

  // 4. AI Agent Configuration & Multi-Language Test Reply (Grand Master Plan Only)
  app.post('/api/ai/connect', requireUser, async (req: AuthedRequest, res) => {
    const userSb = getSupabaseForToken(req.jwt!);
    const { data: sub } = await userSb
      .from('subscriptions')
      .select('plan_id')
      .eq('user_id', req.user!.id)
      .eq('status', 'active')
      .order('starts_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (sub?.plan_id !== 'pro') {
      res.status(403).json({ error: 'AI Agent is available exclusively on Grand Master (₹1,999).' });
      return;
    }

    const { provider, key, system_prompt_en, auto_reply } = req.body as {
      provider?: string;
      key?: string;
      system_prompt_en?: string;
      auto_reply?: boolean;
    };

    if (!provider || !['Gemini', 'ChatGPT / OpenAI', 'Grok'].includes(provider)) {
      res.status(400).json({ error: 'Select Gemini, ChatGPT / OpenAI, or Grok.' });
      return;
    }
    if (!key || key.trim().length < 8) {
      res.status(400).json({ error: 'Enter a valid provider API key.' });
      return;
    }

    const { error } = await userSb.from('ai_configurations').upsert({
      user_id: req.user!.id,
      provider,
      api_key_enc: encryptSecret(key.trim()),
      system_prompt_en:
        system_prompt_en || 'You are a helpful WabaChat business assistant trained in English.',
      auto_reply: Boolean(auto_reply),
      updated_at: new Date().toISOString(),
    });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ ok: true, provider });
  });

  app.post('/api/ai/reply', requireUser, async (req: AuthedRequest, res) => {
    const userSb = getSupabaseForToken(req.jwt!);
    const { data: sub } = await userSb
      .from('subscriptions')
      .select('plan_id')
      .eq('user_id', req.user!.id)
      .eq('status', 'active')
      .order('starts_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (sub?.plan_id !== 'pro') {
      res.status(403).json({ error: 'AI Agent requires Grand Master (₹1,999).' });
      return;
    }

    const { customer_message, target_language } = req.body as {
      customer_message?: string;
      target_language?: string;
    };
    if (!customer_message?.trim()) {
      res.status(400).json({ error: 'Customer message is required.' });
      return;
    }

    const { data: cfg } = await userSb
      .from('ai_configurations')
      .select('*')
      .eq('user_id', req.user!.id)
      .maybeSingle();

    if (!cfg) {
      res.status(400).json({ error: 'Connect an AI provider key first.' });
      return;
    }

    const { data: kb } = await userSb
      .from('knowledge_articles')
      .select('title, content_en')
      .eq('user_id', req.user!.id)
      .limit(20);

    const snippets = (kb || []).map((a) => `${a.title}: ${a.content_en}`);
    try {
      const reply = await generateAiReplyText(
        cfg.provider,
        decryptSecret(cfg.api_key_enc),
        cfg.system_prompt_en || '',
        snippets,
        customer_message,
        target_language || 'auto'
      );
      res.json({ reply, provider: cfg.provider });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 5. Admin Routes (Create Employee)
  app.post('/api/admin/create-employee', requireUser, async (req: AuthedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to create employees.',
      });
      return;
    }

    const { data: caller } = await admin
      .from('profiles')
      .select('role')
      .eq('id', req.user!.id)
      .single();

    if (caller?.role !== 'admin') {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }

    const { email, full_name } = req.body as { email?: string; full_name?: string };
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      res.status(400).json({ error: 'Valid employee email is required.' });
      return;
    }

    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('email', normalized)
      .maybeSingle();

    if (existing) {
      await admin.from('profiles').update({ role: 'employee' }).eq('id', existing.id);
      res.json({ ok: true, id: existing.id, promoted: true });
      return;
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: normalized,
      email_confirm: true,
      user_metadata: { role: 'employee', full_name: full_name || normalized.split('@')[0] },
    });

    if (createErr) {
      res.status(400).json({ error: createErr.message });
      return;
    }

    if (created.user) {
      await admin.from('profiles').update({ role: 'employee' }).eq('id', created.user.id);
    }

    res.json({ ok: true, id: created.user?.id });
  });

  // 6. FCM Push Notification Registration & Dispatch
  app.post('/api/notifications/register-token', requireUser, async (req: AuthedRequest, res) => {
    const { token, device_label } = req.body as { token?: string; device_label?: string };
    if (!token) {
      res.status(400).json({ error: 'FCM registration token is required.' });
      return;
    }

    const userSb = getSupabaseForToken(req.jwt!);
    const { error } = await userSb.from('fcm_tokens').upsert(
      {
        user_id: req.user!.id,
        token,
        device_label: device_label || 'Web Browser',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'token' }
    );

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/send-test', requireUser, async (req: AuthedRequest, res) => {
    const userSb = getSupabaseForToken(req.jwt!);
    const { data: tokens } = await userSb
      .from('fcm_tokens')
      .select('token')
      .eq('user_id', req.user!.id);

    const list = (tokens || []).map((t) => t.token);
    if (list.length === 0) {
      res.status(400).json({ error: 'No registered push notification tokens for this account yet.' });
      return;
    }

    const result = await sendFcmNotification(
      list,
      'WabaChat Push Notifications Active',
      'Live WhatsApp and support alerts are wired to your device.',
      { source: 'wabachat' }
    );

    res.json({ ok: true, ...result });
  });

  // 7. Quick Replies & Media Management Router
  app.use('/api', createQuickRepliesRouter(requireUser));

  // Vite / Static Frontend Serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WabaChat server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
