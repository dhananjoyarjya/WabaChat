import path from 'node:path';

export type QuickReplyMessageType = 'text' | 'image' | 'video' | 'document' | 'audio';

export interface QuickReplyRecord {
  id: string;
  workspace_id: string;
  user_id: string;
  title: string;
  shortcut: string;
  message_content: string;
  message_type: QuickReplyMessageType;
  media_url: string | null;
  media_object_key: string | null;
  media_filename: string | null;
  media_mime_type: string | null;
  media_size: number | null;
  caption: string | null;
  created_at: string;
  updated_at: string;
}

export const MEDIA_RULES: Record<
  string,
  { messageType: Exclude<QuickReplyMessageType, 'text'>; maxBytes: number; ext: string }
> = {
  'image/jpeg': { messageType: 'image', maxBytes: 5 * 1024 * 1024, ext: 'jpg' },
  'image/jpg': { messageType: 'image', maxBytes: 5 * 1024 * 1024, ext: 'jpg' },
  'image/png': { messageType: 'image', maxBytes: 5 * 1024 * 1024, ext: 'png' },
  'image/webp': { messageType: 'image', maxBytes: 5 * 1024 * 1024, ext: 'webp' },
  'video/mp4': { messageType: 'video', maxBytes: 16 * 1024 * 1024, ext: 'mp4' },
  'application/pdf': { messageType: 'document', maxBytes: 25 * 1024 * 1024, ext: 'pdf' },
  'application/msword': { messageType: 'document', maxBytes: 25 * 1024 * 1024, ext: 'doc' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    messageType: 'document',
    maxBytes: 25 * 1024 * 1024,
    ext: 'docx',
  },
  'application/vnd.ms-excel': { messageType: 'document', maxBytes: 25 * 1024 * 1024, ext: 'xls' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    messageType: 'document',
    maxBytes: 25 * 1024 * 1024,
    ext: 'xlsx',
  },
  'audio/mpeg': { messageType: 'audio', maxBytes: 16 * 1024 * 1024, ext: 'mp3' },
  'audio/mp3': { messageType: 'audio', maxBytes: 16 * 1024 * 1024, ext: 'mp3' },
  'audio/ogg': { messageType: 'audio', maxBytes: 16 * 1024 * 1024, ext: 'ogg' },
  'audio/aac': { messageType: 'audio', maxBytes: 16 * 1024 * 1024, ext: 'aac' },
  'audio/mp4': { messageType: 'audio', maxBytes: 16 * 1024 * 1024, ext: 'm4a' },
};

export function sanitizeMediaFileName(rawName: string): string {
  const base = path.basename(String(rawName || 'file')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return (base || 'attachment').slice(0, 120);
}

export function validateUploadedFile(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}):
  | {
      ok: true;
      messageType: Exclude<QuickReplyMessageType, 'text'>;
      ext: string;
      safeName: string;
      normalizedMime: string;
    }
  | { ok: false; error: string } {
  const normalizedMime = String(params.mimeType || '').toLowerCase().split(';')[0].trim();
  const rule = MEDIA_RULES[normalizedMime];
  if (!rule) {
    return {
      ok: false,
      error:
        'Unsupported file type. Allowed: JPG, JPEG, PNG, WEBP, MP4, PDF, DOC, DOCX, XLS, XLSX, MP3, OGG, AAC.',
    };
  }

  const size = Number(params.sizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (size > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `${rule.messageType.toUpperCase()} exceeds WhatsApp limit of ${maxMb} MB.`,
    };
  }

  return {
    ok: true,
    messageType: rule.messageType,
    ext: rule.ext,
    safeName: sanitizeMediaFileName(params.fileName),
    normalizedMime: normalizedMime === 'audio/mp3' ? 'audio/mpeg' : normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
  };
}

export function normalizeShortcut(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned ? `/${cleaned}` : '';
}

export function validateQuickReplyPayload(input: {
  title?: string;
  shortcut?: string;
  message_content?: string;
  message_type?: string;
  media_object_key?: string | null;
  media_filename?: string | null;
  media_mime_type?: string | null;
  media_size?: number | null;
  caption?: string | null;
}):
  | {
      ok: true;
      value: {
        title: string;
        shortcut: string;
        message_content: string;
        message_type: QuickReplyMessageType;
        media_object_key: string | null;
        media_filename: string | null;
        media_mime_type: string | null;
        media_size: number | null;
        caption: string | null;
      };
    }
  | { ok: false; error: string } {
  const title = String(input.title || '').trim();
  if (!title) {
    return { ok: false, error: 'Title is required.' };
  }
  if (title.length > 80) {
    return { ok: false, error: 'Title must be 80 characters or fewer.' };
  }

  const shortcut = normalizeShortcut(input.shortcut || '');
  if (!shortcut || shortcut.length < 2 || shortcut.length > 41) {
    return {
      ok: false,
      error: 'Shortcut is required (letters, numbers, hyphens, or underscores, e.g. /welcome).',
    };
  }

  const rawType = String(input.message_type || 'text').toLowerCase() as QuickReplyMessageType;
  const message_type: QuickReplyMessageType = ['text', 'image', 'video', 'document', 'audio'].includes(rawType)
    ? rawType
    : 'text';

  const message_content = String(input.message_content || '').trim();
  const caption = String(input.caption ?? '').trim();
  const media_object_key = input.media_object_key ? String(input.media_object_key).trim() : null;

  if (message_content.length > 4096) {
    return { ok: false, error: 'Message content cannot exceed 4096 characters.' };
  }

  if (message_type === 'text') {
    if (!message_content) {
      return { ok: false, error: 'Message content is required for a text Quick Reply.' };
    }
    return {
      ok: true,
      value: {
        title,
        shortcut,
        message_content,
        message_type: 'text',
        media_object_key: null,
        media_filename: null,
        media_mime_type: null,
        media_size: null,
        caption: null,
      },
    };
  }

  if (!media_object_key) {
    return {
      ok: false,
      error: `Please attach a ${message_type} file or switch Message Type to Text.`,
    };
  }

  // WhatsApp audio supports audio-only; image/video/document support optional caption
  const effectiveCaption =
    message_type === 'audio' ? null : (caption || message_content).slice(0, 1024) || null;

  return {
    ok: true,
    value: {
      title,
      shortcut,
      message_content: message_content || effectiveCaption || '',
      message_type,
      media_object_key,
      media_filename: input.media_filename ? sanitizeMediaFileName(input.media_filename) : null,
      media_mime_type: input.media_mime_type ? String(input.media_mime_type).trim() : null,
      media_size: input.media_size ? Number(input.media_size) : null,
      caption: effectiveCaption,
    },
  };
}

export function assertWorkspaceAccess(
  record: { workspace_id?: string; user_id?: string },
  authenticatedUserId: string
): boolean {
  if (!authenticatedUserId) return false;
  return record.user_id === authenticatedUserId && record.workspace_id === authenticatedUserId;
}

export function filterQuickReplies<
  T extends Pick<
    QuickReplyRecord,
    'title' | 'shortcut' | 'message_content' | 'caption' | 'media_filename' | 'message_type'
  >,
>(items: T[], query: string, typeFilter: 'all' | QuickReplyMessageType): T[] {
  const q = String(query || '').trim().toLowerCase();
  return items.filter((item) => {
    if (typeFilter !== 'all' && item.message_type !== typeFilter) {
      return false;
    }
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.shortcut.toLowerCase().includes(q) ||
      item.message_content.toLowerCase().includes(q) ||
      (item.caption || '').toLowerCase().includes(q) ||
      (item.media_filename || '').toLowerCase().includes(q)
    );
  });
}

export function suggestUniqueShortcut(baseShortcut: string, existingShortcuts: string[]): string {
  const existing = new Set(existingShortcuts.map((s) => normalizeShortcut(s)));
  const cleanBase = normalizeShortcut(baseShortcut) || '/reply';
  if (!existing.has(`${cleanBase}-copy`)) return `${cleanBase}-copy`;
  let idx = 2;
  while (existing.has(`${cleanBase}-copy-${idx}`) && idx < 999) {
    idx += 1;
  }
  return `${cleanBase}-copy-${idx}`;
}

export function buildWhatsAppCloudMessagePayload(params: {
  toPhone: string;
  messageType: QuickReplyMessageType;
  text: string;
  caption?: string | null;
  mediaUrl?: string | null;
  mediaFilename?: string | null;
  mimeType?: string | null;
}):
  | { ok: true; payload: Record<string, unknown>; previewText: string; mediaType: QuickReplyMessageType | null }
  | { ok: false; error: string } {
  const cleanPhone = String(params.toPhone || '').replace(/\D/g, '');
  if (cleanPhone.length < 7) {
    return { ok: false, error: 'Valid recipient WhatsApp phone number is required.' };
  }

  const trimmedText = String(params.text || '').trim();
  const trimmedCaption = String(params.caption || '').trim().slice(0, 1024);

  if (params.messageType === 'text' || !params.mediaUrl) {
    const body = trimmedText || trimmedCaption;
    if (!body) {
      return { ok: false, error: 'Message text or media attachment is required.' };
    }
    return {
      ok: true,
      mediaType: null,
      previewText: body,
      payload: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'text',
        text: { preview_url: false, body },
      },
    };
  }

  if (params.messageType === 'image') {
    const imageObj: Record<string, unknown> = { link: params.mediaUrl };
    const effectiveCaption = trimmedCaption || trimmedText;
    // WhatsApp Cloud API does not accept captions on webp stickers
    if (effectiveCaption && params.mimeType !== 'image/webp') {
      imageObj.caption = effectiveCaption.slice(0, 1024);
    }
    return {
      ok: true,
      mediaType: 'image',
      previewText: effectiveCaption || `[Image: ${params.mediaFilename || 'image'}]`,
      payload: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'image',
        image: imageObj,
      },
    };
  }

  if (params.messageType === 'video') {
    const videoObj: Record<string, unknown> = { link: params.mediaUrl };
    const effectiveCaption = trimmedCaption || trimmedText;
    if (effectiveCaption) videoObj.caption = effectiveCaption.slice(0, 1024);
    return {
      ok: true,
      mediaType: 'video',
      previewText: effectiveCaption || `[Video: ${params.mediaFilename || 'video.mp4'}]`,
      payload: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'video',
        video: videoObj,
      },
    };
  }

  if (params.messageType === 'document') {
    const docObj: Record<string, unknown> = {
      link: params.mediaUrl,
      filename: params.mediaFilename || 'document.pdf',
    };
    const effectiveCaption = trimmedCaption || trimmedText;
    if (effectiveCaption) docObj.caption = effectiveCaption.slice(0, 1024);
    return {
      ok: true,
      mediaType: 'document',
      previewText: effectiveCaption || `[Document: ${params.mediaFilename || 'document'}]`,
      payload: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'document',
        document: docObj,
      },
    };
  }

  // Audio: Meta WhatsApp Cloud API does not accept captions on audio objects
  return {
    ok: true,
    mediaType: 'audio',
    previewText: `[Audio: ${params.mediaFilename || 'audio'}]`,
    payload: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'audio',
      audio: { link: params.mediaUrl },
    },
  };
}
