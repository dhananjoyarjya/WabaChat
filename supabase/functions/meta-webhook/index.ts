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
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const verifyToken = Deno.env.get('META_WEBHOOK_VERIFY_TOKEN') || '';

    if (mode === 'subscribe' && token && token === verifyToken) {
      return new Response(challenge || '', { status: 200 });
    }
    return new Response('Forbidden', { status: 403 });
  }

  if (req.method === 'POST') {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get('x-hub-signature-256') || '';
    const appSecret = Deno.env.get('META_APP_SECRET') || '';
    const expected = `sha256=${await hmacSha256Hex(appSecret, rawBody)}`;

    if (!signatureHeader || signatureHeader !== expected) {
      return new Response('Invalid Meta signature', { status: 401 });
    }

    const body = JSON.parse(rawBody);
    const adminClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        const phoneNumberId = value?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;

        const { data: account } = await adminClient
          .from('whatsapp_accounts')
          .select('user_id')
          .eq('phone_number_id', phoneNumberId)
          .maybeSingle();
        if (!account) continue;

        for (const msg of value.messages || []) {
          const fromPhone = msg.from;
          const profileName = value.contacts?.[0]?.profile?.name || fromPhone;
          const textBody = msg.text?.body || msg.button?.text || `[${msg.type}]`;

          const { data: contact } = await adminClient
            .from('contacts')
            .upsert(
              { user_id: account.user_id, phone: fromPhone, name: profileName, opted_in: true },
              { onConflict: 'user_id,phone' }
            )
            .select()
            .single();

          if (!contact) continue;

          const { data: convo } = await adminClient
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
            await adminClient.from('whatsapp_messages').insert({
              user_id: account.user_id,
              conversation_id: convo.id,
              contact_id: contact.id,
              direction: 'inbound',
              wa_message_id: msg.id,
              body: textBody,
              status: 'delivered',
            });
          }
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response('Method Not Allowed', { status: 405 });
});
