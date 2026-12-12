import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get('x-razorpay-signature') || '';
  const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') || '';

  const expected = await hmacSha256Hex(webhookSecret, rawBody);
  if (!signature || expected !== signature) {
    return new Response('Invalid signature', { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  const event = payload.event;
  if (event !== 'payment.captured' && event !== 'order.paid') {
    return new Response(JSON.stringify({ ignored: true }), { status: 200 });
  }

  const payment = payload.payload?.payment?.entity;
  const orderId = payment?.order_id;
  const paymentId = payment?.id;
  if (!orderId) {
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }

  const adminClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data: tx } = await adminClient
    .from('payment_transactions')
    .select('*')
    .eq('razorpay_order_id', orderId)
    .maybeSingle();

  if (tx && tx.status !== 'paid') {
    await adminClient
      .from('payment_transactions')
      .update({ status: 'paid', razorpay_payment_id: paymentId })
      .eq('id', tx.id);

    if (tx.kind === 'plan') {
      await adminClient
        .from('subscriptions')
        .update({ status: 'expired' })
        .eq('user_id', tx.user_id)
        .eq('status', 'active');

      await adminClient.from('subscriptions').insert({
        user_id: tx.user_id,
        plan_id: tx.reference_id,
        status: 'active',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
      });
    } else if (tx.kind === 'addon') {
      await adminClient.from('storage_addons').insert({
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

  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
