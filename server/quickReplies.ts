import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import multer from 'multer';
import { decryptSecret } from './crypto.ts';
import { getMetaEnvConfig } from './metaWhatsApp.ts';
import {
  assertWorkspaceAccess,
  buildWhatsAppCloudMessagePayload,
  normalizeShortcut,
  suggestUniqueShortcut,
  validateQuickReplyPayload,
  validateUploadedFile,
  type QuickReplyMessageType,
} from './quickRepliesLogic.ts';
import { getSupabaseAdmin, getSupabaseForToken } from './supabaseAdmin.ts';

export interface AuthedRequest extends Request {
  user?: { id: string; email?: string };
  jwt?: string;
}

const SUPABASE_BUCKET = 'wabachat-media';
const SIGNED_URL_EXPIRY_SEC = 600;
const STORAGE_PREFIX = 'storage://wabachat-media/';

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function respondDbError(res: Response, err: { code?: string; message?: string }) {
  if (isMissingSchemaError(err)) {
    res.status(503).json({
      error:
        'Quick Replies database table is not provisioned yet. Apply supabase/migrations/002_quick_replies.sql in your Supabase SQL Editor.',
      migrationRequired: true,
    });
    return;
  }
  res.status(400).json({ error: err.message || 'Database error' });
}

async function ensureMediaBucket() {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    const { data: buckets } = await admin.storage.listBuckets();
    if (!buckets?.some((b) => b.id === SUPABASE_BUCKET || b.name === SUPABASE_BUCKET)) {
      await admin.storage.createBucket(SUPABASE_BUCKET, { public: false });
    }
  } catch {
    // Bucket already exists or managed by SQL migration
  }
}

async function createSignedUrlForKey(objectKey: string | null | undefined, jwt: string): Promise<string | null> {
  if (!objectKey) return null;
  const cleanKey = objectKey.startsWith(STORAGE_PREFIX)
    ? objectKey.slice(STORAGE_PREFIX.length)
    : objectKey;
  const client = getSupabaseAdmin() || getSupabaseForToken(jwt);
  const { data, error } = await client.storage
    .from(SUPABASE_BUCKET)
    .createSignedUrl(cleanKey, SIGNED_URL_EXPIRY_SEC);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

async function hydrateReply<T extends { media_object_key?: string | null; media_url?: string | null }>(
  row: T,
  jwt: string
): Promise<T> {
  if (!row.media_object_key) return row;
  const signed = await createSignedUrlForKey(row.media_object_key, jwt);
  return {
    ...row,
    media_url: signed || row.media_url || null,
  };
}

async function removeStorageKeyIfUnused(
  objectKey: string | null | undefined,
  userId: string,
  jwt: string
) {
  if (!objectKey) return;
  const db = getSupabaseForToken(jwt);
  const { count } = await db
    .from('quick_replies')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', userId)
    .eq('media_object_key', objectKey);

  if ((count || 0) > 0) return;

  const client = getSupabaseAdmin() || db;
  await client.storage.from(SUPABASE_BUCKET).remove([objectKey]).catch(() => {});
}

export function createQuickRepliesRouter(
  requireUser: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
): Router {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  });

  // 1. List Quick Replies (supports ?q=... & ?type=...)
  router.get('/quick-replies', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getSupabaseForToken(req.jwt!);
    const typeFilter = String(req.query.type || 'all').toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    let query = db
      .from('quick_replies')
      .select('*')
      .eq('workspace_id', userId)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (['text', 'image', 'video', 'document', 'audio'].includes(typeFilter)) {
      query = query.eq('message_type', typeFilter);
    }

    const { data, error } = await query;
    if (error) {
      respondDbError(res, error);
      return;
    }

    const filtered = (data || []).filter((row) => {
      if (!q) return true;
      return (
        String(row.title || '').toLowerCase().includes(q) ||
        String(row.shortcut || '').toLowerCase().includes(q) ||
        String(row.message_content || '').toLowerCase().includes(q) ||
        String(row.caption || '').toLowerCase().includes(q) ||
        String(row.media_filename || '').toLowerCase().includes(q)
      );
    });

    const items = await Promise.all(filtered.map((row) => hydrateReply(row, req.jwt!)));
    res.json({ items });
  });

  // 2. Upload media file to existing Supabase 'wabachat-media' private bucket
  router.post(
    '/quick-replies/media/upload',
    requireUser,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'File upload failed.' });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      const userId = req.user!.id;
      const file = req.file;
      if (!file || !file.buffer) {
        res.status(400).json({ error: 'Select a media file to upload.' });
        return;
      }

      const check = validateUploadedFile({
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      });
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      await ensureMediaBucket();
      const objectKey = `${userId}/quick-replies/${crypto.randomUUID()}.${check.ext}`;
      const storageClient = getSupabaseAdmin() || getSupabaseForToken(req.jwt!);

      const { error: uploadErr } = await storageClient.storage
        .from(SUPABASE_BUCKET)
        .upload(objectKey, file.buffer, {
          contentType: check.normalizedMime,
          upsert: false,
        });

      if (uploadErr) {
        res.status(502).json({ error: uploadErr.message || 'Storage upload failed.' });
        return;
      }

      const signedUrl = await createSignedUrlForKey(objectKey, req.jwt!);
      res.status(201).json({
        media: {
          message_type: check.messageType,
          media_object_key: objectKey,
          media_url: signedUrl,
          media_filename: check.safeName,
          media_mime_type: check.normalizedMime,
          media_size: file.size,
        },
      });
    }
  );

  // 3. Sign private storage reference for chat / quick reply preview
  router.get('/quick-replies/media/sign', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const rawKey = String(req.query.key || '').trim();
    const cleanKey = rawKey.startsWith(STORAGE_PREFIX)
      ? rawKey.slice(STORAGE_PREFIX.length)
      : rawKey;

    // Workspace isolation: object key must strictly start with caller's userId prefix
    if (!cleanKey || !cleanKey.startsWith(`${userId}/`)) {
      res.status(403).json({ error: 'Access denied to requested media object.' });
      return;
    }

    const signedUrl = await createSignedUrlForKey(cleanKey, req.jwt!);
    if (!signedUrl) {
      res.status(404).json({ error: 'Media file could not be signed.' });
      return;
    }
    res.json({ signed_url: signedUrl });
  });

  // 4. Create Quick Reply
  router.post('/quick-replies', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const body = req.body as Record<string, unknown>;

    const objectKey = body.media_object_key ? String(body.media_object_key).trim() : null;
    if (objectKey && !objectKey.startsWith(`${userId}/`)) {
      res.status(403).json({ error: 'Attached media does not belong to your workspace.' });
      return;
    }

    const validated = validateQuickReplyPayload({
      title: body.title as string | undefined,
      shortcut: body.shortcut as string | undefined,
      message_content: body.message_content as string | undefined,
      message_type: body.message_type as string | undefined,
      media_object_key: objectKey,
      media_filename: body.media_filename as string | undefined,
      media_mime_type: body.media_mime_type as string | undefined,
      media_size: body.media_size ? Number(body.media_size) : null,
      caption: body.caption as string | undefined,
    });
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const db = getSupabaseForToken(req.jwt!);
    const { data: existingDup, error: dupErr } = await db
      .from('quick_replies')
      .select('id')
      .eq('workspace_id', userId)
      .ilike('shortcut', validated.value.shortcut)
      .maybeSingle();

    if (dupErr) {
      respondDbError(res, dupErr);
      return;
    }
    if (existingDup) {
      res.status(409).json({
        error: `Shortcut ${validated.value.shortcut} already exists in your workspace. Please choose another shortcut.`,
      });
      return;
    }

    const { data: created, error } = await db
      .from('quick_replies')
      .insert({
        workspace_id: userId,
        user_id: userId,
        title: validated.value.title,
        shortcut: validated.value.shortcut,
        message_content: validated.value.message_content,
        message_type: validated.value.message_type,
        media_url: validated.value.media_object_key
          ? `${STORAGE_PREFIX}${validated.value.media_object_key}`
          : null,
        media_object_key: validated.value.media_object_key,
        media_filename: validated.value.media_filename,
        media_mime_type: validated.value.media_mime_type,
        media_size: validated.value.media_size,
        caption: validated.value.caption,
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        res.status(409).json({
          error: `Shortcut ${validated.value.shortcut} already exists in your workspace.`,
        });
        return;
      }
      respondDbError(res, error);
      return;
    }

    res.status(201).json({ item: await hydrateReply(created, req.jwt!) });
  });

  // 5. Update Quick Reply
  router.patch('/quick-replies/:id', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getSupabaseForToken(req.jwt!);

    const { data: existing, error: fetchErr } = await db
      .from('quick_replies')
      .select('*')
      .eq('id', req.params.id)
      .eq('workspace_id', userId)
      .maybeSingle();

    if (fetchErr) {
      respondDbError(res, fetchErr);
      return;
    }
    if (!existing || !assertWorkspaceAccess(existing, userId)) {
      res.status(404).json({ error: 'Quick Reply not found.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const nextObjectKey =
      body.media_object_key !== undefined
        ? body.media_object_key
          ? String(body.media_object_key).trim()
          : null
        : existing.media_object_key;

    if (nextObjectKey && !nextObjectKey.startsWith(`${userId}/`)) {
      res.status(403).json({ error: 'Attached media does not belong to your workspace.' });
      return;
    }

    const validated = validateQuickReplyPayload({
      title: (body.title as string | undefined) ?? existing.title,
      shortcut: (body.shortcut as string | undefined) ?? existing.shortcut,
      message_content: (body.message_content as string | undefined) ?? existing.message_content,
      message_type: (body.message_type as string | undefined) ?? existing.message_type,
      media_object_key: nextObjectKey,
      media_filename:
        body.media_filename !== undefined
          ? (body.media_filename as string | null)
          : existing.media_filename,
      media_mime_type:
        body.media_mime_type !== undefined
          ? (body.media_mime_type as string | null)
          : existing.media_mime_type,
      media_size:
        body.media_size !== undefined
          ? body.media_size
            ? Number(body.media_size)
            : null
          : existing.media_size,
      caption: body.caption !== undefined ? (body.caption as string | null) : existing.caption,
    });
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { data: conflict } = await db
      .from('quick_replies')
      .select('id')
      .eq('workspace_id', userId)
      .neq('id', existing.id)
      .ilike('shortcut', validated.value.shortcut)
      .maybeSingle();

    if (conflict) {
      res.status(409).json({
        error: `Another Quick Reply already uses shortcut ${validated.value.shortcut}.`,
      });
      return;
    }

    const { data: updated, error: updErr } = await db
      .from('quick_replies')
      .update({
        title: validated.value.title,
        shortcut: validated.value.shortcut,
        message_content: validated.value.message_content,
        message_type: validated.value.message_type,
        media_url: validated.value.media_object_key
          ? `${STORAGE_PREFIX}${validated.value.media_object_key}`
          : null,
        media_object_key: validated.value.media_object_key,
        media_filename: validated.value.media_filename,
        media_mime_type: validated.value.media_mime_type,
        media_size: validated.value.media_size,
        caption: validated.value.caption,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('workspace_id', userId)
      .select('*')
      .single();

    if (updErr) {
      respondDbError(res, updErr);
      return;
    }

    if (existing.media_object_key && existing.media_object_key !== validated.value.media_object_key) {
      await removeStorageKeyIfUnused(existing.media_object_key, userId, req.jwt!);
    }

    res.json({ item: await hydrateReply(updated, req.jwt!) });
  });

  // 6. Duplicate Quick Reply (generates unique shortcut or uses provided one)
  router.post('/quick-replies/:id/duplicate', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getSupabaseForToken(req.jwt!);

    const { data: source, error: fetchErr } = await db
      .from('quick_replies')
      .select('*')
      .eq('id', req.params.id)
      .eq('workspace_id', userId)
      .maybeSingle();

    if (fetchErr) {
      respondDbError(res, fetchErr);
      return;
    }
    if (!source || !assertWorkspaceAccess(source, userId)) {
      res.status(404).json({ error: 'Quick Reply not found.' });
      return;
    }

    const { data: allRows } = await db
      .from('quick_replies')
      .select('shortcut')
      .eq('workspace_id', userId);
    const existingShortcuts = (allRows || []).map((r) => String(r.shortcut));

    const body = req.body as Record<string, unknown>;
    const requestedShortcut = body.shortcut
      ? normalizeShortcut(String(body.shortcut))
      : suggestUniqueShortcut(String(source.shortcut), existingShortcuts);

    if (!requestedShortcut) {
      res.status(400).json({ error: 'A valid unique shortcut is required.' });
      return;
    }
    if (existingShortcuts.some((s) => s.toLowerCase() === requestedShortcut.toLowerCase())) {
      res.status(409).json({ error: `Shortcut ${requestedShortcut} is already in use.` });
      return;
    }

    const nextObjectKey =
      body.media_object_key !== undefined
        ? body.media_object_key
          ? String(body.media_object_key).trim()
          : null
        : source.media_object_key;

    if (nextObjectKey && !nextObjectKey.startsWith(`${userId}/`)) {
      res.status(403).json({ error: 'Attached media does not belong to your workspace.' });
      return;
    }

    const validated = validateQuickReplyPayload({
      title: (body.title as string | undefined) || `${source.title} (Copy)`,
      shortcut: requestedShortcut,
      message_content:
        body.message_content !== undefined
          ? (body.message_content as string)
          : source.message_content,
      message_type:
        body.message_type !== undefined ? (body.message_type as string) : source.message_type,
      media_object_key: nextObjectKey,
      media_filename:
        body.media_filename !== undefined
          ? (body.media_filename as string | null)
          : source.media_filename,
      media_mime_type:
        body.media_mime_type !== undefined
          ? (body.media_mime_type as string | null)
          : source.media_mime_type,
      media_size:
        body.media_size !== undefined
          ? body.media_size
            ? Number(body.media_size)
            : null
          : source.media_size,
      caption: body.caption !== undefined ? (body.caption as string | null) : source.caption,
    });
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { data: duplicated, error: insErr } = await db
      .from('quick_replies')
      .insert({
        workspace_id: userId,
        user_id: userId,
        title: validated.value.title,
        shortcut: validated.value.shortcut,
        message_content: validated.value.message_content,
        message_type: validated.value.message_type,
        media_url: validated.value.media_object_key
          ? `${STORAGE_PREFIX}${validated.value.media_object_key}`
          : null,
        media_object_key: validated.value.media_object_key,
        media_filename: validated.value.media_filename,
        media_mime_type: validated.value.media_mime_type,
        media_size: validated.value.media_size,
        caption: validated.value.caption,
      })
      .select('*')
      .single();

    if (insErr) {
      respondDbError(res, insErr);
      return;
    }

    res.status(201).json({ item: await hydrateReply(duplicated, req.jwt!) });
  });

  // 7. Delete Quick Reply (and orphan media cleanup)
  router.delete('/quick-replies/:id', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getSupabaseForToken(req.jwt!);

    const { data: existing, error: fetchErr } = await db
      .from('quick_replies')
      .select('*')
      .eq('id', req.params.id)
      .eq('workspace_id', userId)
      .maybeSingle();

    if (fetchErr) {
      respondDbError(res, fetchErr);
      return;
    }
    if (!existing || !assertWorkspaceAccess(existing, userId)) {
      res.status(404).json({ error: 'Quick Reply not found.' });
      return;
    }

    const { error: delErr } = await db
      .from('quick_replies')
      .delete()
      .eq('id', existing.id)
      .eq('workspace_id', userId);

    if (delErr) {
      respondDbError(res, delErr);
      return;
    }

    await removeStorageKeyIfUnused(existing.media_object_key, userId, req.jwt!);
    res.json({ ok: true });
  });

  // 8. Fetch Conversation Messages with freshly signed storage media URLs
  router.get('/whatsapp/messages/:conversationId', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getSupabaseForToken(req.jwt!);

    const { data: convo } = await db
      .from('whatsapp_conversations')
      .select('id')
      .eq('id', req.params.conversationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!convo) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const { data: rows, error } = await db
      .from('whatsapp_messages')
      .select('id,direction,body,media_url,media_type,media_bytes,status,created_at')
      .eq('conversation_id', convo.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const messages = await Promise.all(
      (rows || []).map(async (m) => {
        if (m.media_url && String(m.media_url).startsWith(STORAGE_PREFIX)) {
          const signed = await createSignedUrlForKey(String(m.media_url), req.jwt!);
          return { ...m, media_url: signed || m.media_url };
        }
        return m;
      })
    );

    res.json({ messages });
  });

  // 9. Send Quick Reply (text or image/video/document/audio) manually via Meta WhatsApp Cloud API
  router.post('/whatsapp/send-quick-reply', requireUser, async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const {
      conversation_id,
      contact_id,
      to_phone,
      message_type,
      text,
      caption,
      media_object_key,
      media_filename,
      media_mime_type,
      media_size,
    } = req.body as {
      conversation_id?: string;
      contact_id?: string;
      to_phone?: string;
      message_type?: QuickReplyMessageType;
      text?: string;
      caption?: string;
      media_object_key?: string | null;
      media_filename?: string | null;
      media_mime_type?: string | null;
      media_size?: number | null;
    };

    if (media_object_key && !media_object_key.startsWith(`${userId}/`)) {
      res.status(403).json({ error: 'Media attachment does not belong to your workspace.' });
      return;
    }

    const db = getSupabaseForToken(req.jwt!);
    const { data: account } = await db
      .from('whatsapp_accounts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!account || !/^\d{5,30}$/.test(String(account.phone_number_id))) {
      res.status(400).json({ error: 'Register or connect your WhatsApp Business number first.' });
      return;
    }

    const signedMediaUrl = media_object_key
      ? await createSignedUrlForKey(media_object_key, req.jwt!)
      : null;

    if (media_object_key && !signedMediaUrl) {
      res.status(400).json({ error: 'Could not prepare attached media file for WhatsApp delivery.' });
      return;
    }

    const built = buildWhatsAppCloudMessagePayload({
      toPhone: to_phone || '',
      messageType: (message_type || (media_object_key ? 'document' : 'text')) as QuickReplyMessageType,
      text: text || '',
      caption: caption || text || '',
      mediaUrl: signedMediaUrl,
      mediaFilename: media_filename,
      mimeType: media_mime_type,
    });

    if (!built.ok) {
      res.status(400).json({ error: built.error });
      return;
    }

    const accessToken = decryptSecret(account.access_token_enc);
    const { graphApiVersion } = getMetaEnvConfig();

    const metaRes = await fetch(
      `https://graph.facebook.com/${graphApiVersion}/${account.phone_number_id}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(built.payload),
      }
    );

    const metaData = (await metaRes.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; error_user_msg?: string };
    };

    if (!metaRes.ok) {
      res.status(502).json({
        error:
          metaData.error?.error_user_msg ||
          metaData.error?.message ||
          'Meta Cloud API rejected the message.',
      });
      return;
    }

    const waMessageId = metaData.messages?.[0]?.id || null;
    const storedMediaRef = media_object_key ? `${STORAGE_PREFIX}${media_object_key}` : null;
    const mediaBytes = media_size ? Number(media_size) : Buffer.byteLength(built.previewText, 'utf8');

    if (conversation_id && contact_id) {
      await db.from('whatsapp_messages').insert({
        user_id: userId,
        conversation_id,
        contact_id,
        direction: 'outbound',
        wa_message_id: waMessageId,
        body: built.previewText,
        media_url: storedMediaRef,
        media_type: built.mediaType,
        media_bytes: mediaBytes,
        status: 'sent',
      });

      await db
        .from('whatsapp_conversations')
        .update({
          last_message_at: new Date().toISOString(),
          last_preview: built.previewText.slice(0, 140),
        })
        .eq('id', conversation_id)
        .eq('user_id', userId);
    }

    res.json({
      ok: true,
      wa_message_id: waMessageId,
    });
  });

  return router;
}
