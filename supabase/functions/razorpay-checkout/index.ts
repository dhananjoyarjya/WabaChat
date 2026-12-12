import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const rzpKeyId = Deno.env.get('RAZORPAY_KEY_ID')!;
    const rzpKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET')!;

    const authHeader = req.headers.get('Authorization') || '';
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();

    if (body.action === 'create_order') {
      let amountPaise = 0;
      let kind = '';
      let referenceId = '';

      if (body.plan && PLAN_PRICES_PAISE[body.plan]) {
        amountPaise = PLAN_PRICES_PAISE[body.plan];
        kind = 'plan';
        referenceId = body.plan;
      } else if (body.addon_gb && ADDON_PRICES_PAISE[Number(body.addon_gb)]) {
        const { data: sub } = await adminClient
          .from('subscriptions')
          .select('plan_id')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .order('starts_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (sub?.plan_id !== 'pro') {
          return new Response(JSON.stringify({ error: 'Extra storage packs require Grand Master (Pro) plan.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        amountPaise = ADDON_PRICES_PAISE[Number(body.addon_gb)];
        kind = 'addon';
        referenceId = String(body.addon_gb);
      } else {
        return new Response(JSON.stringify({ error: 'Invalid plan or storage pack' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const auth = btoa(`${rzpKeyId}:${rzpKeySecret}`);
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `wbc_${Date.now()}_${user.id.slice(0, 8)}`,
          notes: { user_id: user.id, kind, reference_id: referenceId },
        }),
      });

      const order = await rzpRes.json();
      if (!rzpRes.ok) {
        return new Response(JSON.stringify({ error: order?.error?.description || 'Razorpay order failed' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      await adminClient.from('payment_transactions').insert({
        user_id: user.id,
        kind,
        reference_id: referenceId,
        razorpay_order_id: order.id,
        amount_paise: amountPaise,
        status: 'created',
      });

      return new Response(
        JSON.stringify({ key: rzpKeyId, order_id: order.id, amount: amountPaise, currency: 'INR' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (body.action === 'verify_payment') {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
      const expected = await hmacSha256Hex(rzpKeySecret, `${razorpay_order_id}|${razorpay_payment_id}`);
      if (expected !== razorpay_signature) {
        return new Response(JSON.stringify({ error: 'Invalid payment signature' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { data: tx } = await adminClient
        .from('payment_transactions')
        .select('*')
        .eq('razorpay_order_id', razorpay_order_id)
        .eq('user_id', user.id)
        .single();

      if (!tx) {
        return new Response(JSON.stringify({ error: 'Order not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      if (tx.status !== 'paid') {
        await adminClient
          .from('payment_transactions')
          .update({ status: 'paid', razorpay_payment_id })
          .eq('id', tx.id);

        if (tx.kind === 'plan') {
          await adminClient
            .from('subscriptions')
            .update({ status: 'expired' })
            .eq('user_id', user.id)
            .eq('status', 'active');

          await adminClient.from('subscriptions').insert({
            user_id: user.id,
            plan_id: tx.reference_id,
            status: 'active',
            starts_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
            razorpay_order_id,
            razorpay_payment_id,
          });
        } else if (tx.kind === 'addon') {
          const gb = Number(tx.reference_id);
          await adminClient.from('storage_addons').insert({
            user_id: user.id,
            gb,
            amount_inr: Math.round(tx.amount_paise / 100),
            starts_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
            razorpay_order_id,
            razorpay_payment_id,
          });
        }
      }

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Unsupported action' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
