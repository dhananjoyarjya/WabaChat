import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

Deno.serve(async (req) => {
  const secret = req.headers.get('x-retention-secret');
  const expected = Deno.env.get('RETENTION_CRON_SECRET');
  if (expected && secret !== expected) {
    return new Response('Forbidden', { status: 403 });
  }

  const adminClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const now = Date.now();
  const thirtyDaysAgo = new Date(now - 30 * 86400 * 1000).toISOString();
  const twelveMonthsAgo = new Date(now - 365 * 86400 * 1000).toISOString();
  const warnThreshold = new Date(now - 364 * 86400 * 1000).toISOString();

  // 1. 30-day inactivity: delete stored files & media messages
  const { data: inactiveProfiles } = await adminClient
    .from('profiles')
    .select('id')
    .lt('last_seen', thirtyDaysAgo);

  for (const p of inactiveProfiles || []) {
    await adminClient.from('whatsapp_messages').delete().eq('user_id', p.id).not('media_url', 'is', null);
    await adminClient.from('storage_usage').update({ bytes_used: 0, updated_at: new Date().toISOString() }).eq('user_id', p.id);
  }

  // 2. 24-hour warning before 12-month data deletion
  await adminClient
    .from('profiles')
    .update({ retention_warned_at: new Date().toISOString() })
    .lt('created_at', warnThreshold)
    .is('retention_warned_at', null);

  // 3. Delete stored data older than 12 months
  await adminClient.from('whatsapp_messages').delete().lt('created_at', twelveMonthsAgo);
  await adminClient.from('messages').delete().lt('created_at', twelveMonthsAgo);

  return new Response(
    JSON.stringify({ ok: true, inactive_cleaned: inactiveProfiles?.length || 0 }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
