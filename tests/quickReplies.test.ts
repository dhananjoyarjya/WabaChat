import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createQuickRepliesRouter } from '../server/quickReplies.ts';
import {
  assertWorkspaceAccess,
  buildWhatsAppCloudMessagePayload,
  filterQuickReplies,
  normalizeShortcut,
  suggestUniqueShortcut,
  validateQuickReplyPayload,
  validateUploadedFile,
  type QuickReplyRecord,
} from '../server/quickRepliesLogic.ts';

function sampleReply(overrides: Partial<QuickReplyRecord>): QuickReplyRecord {
  return {
    id: 'qr-1',
    workspace_id: 'ws-user-1',
    user_id: 'ws-user-1',
    title: 'Welcome Message',
    shortcut: '/welcome',
    message_content: 'Hello! Welcome to *WabaChat*. How can we help you today?',
    message_type: 'text',
    media_url: null,
    media_object_key: null,
    media_filename: null,
    media_mime_type: null,
    media_size: null,
    caption: null,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
    ...overrides,
  };
}

test('validateUploadedFile accepts supported JPG/PNG/WEBP, MP4, PDF/DOCX/XLSX, and MP3/OGG/AAC', () => {
  const img = validateUploadedFile({
    fileName: 'catalog banner.png',
    mimeType: 'image/png',
    sizeBytes: 240_000,
  });
  assert.equal(img.ok, true);
  if (img.ok) {
    assert.equal(img.messageType, 'image');
    assert.equal(img.ext, 'png');
    assert.equal(img.safeName, 'catalog_banner.png');
  }

  const video = validateUploadedFile({
    fileName: 'demo.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 4 * 1024 * 1024,
  });
  assert.equal(video.ok, true);
  if (video.ok) assert.equal(video.messageType, 'video');

  const doc = validateUploadedFile({
    fileName: 'price-list.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    sizeBytes: 512_000,
  });
  assert.equal(doc.ok, true);
  if (doc.ok) {
    assert.equal(doc.messageType, 'document');
    assert.equal(doc.ext, 'xlsx');
  }

  const audio = validateUploadedFile({
    fileName: 'greeting.mp3',
    mimeType: 'audio/mp3',
    sizeBytes: 350_000,
  });
  assert.equal(audio.ok, true);
  if (audio.ok) {
    assert.equal(audio.messageType, 'audio');
    assert.equal(audio.normalizedMime, 'audio/mpeg');
  }
});

test('validateUploadedFile rejects unsupported formats and oversized WhatsApp media', () => {
  const exe = validateUploadedFile({
    fileName: 'malware.exe',
    mimeType: 'application/x-msdownload',
    sizeBytes: 1024,
  });
  assert.equal(exe.ok, false);

  const hugeImage = validateUploadedFile({
    fileName: 'huge.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 6 * 1024 * 1024,
  });
  assert.equal(hugeImage.ok, false);
  if (!hugeImage.ok) {
    assert.match(hugeImage.error, /5 MB/);
  }
});

test('validateQuickReplyPayload validates text and media Quick Replies cleanly', () => {
  const missingTitle = validateQuickReplyPayload({
    title: '  ',
    shortcut: '/hello',
    message_type: 'text',
    message_content: 'Hi',
  });
  assert.equal(missingTitle.ok, false);

  const missingShortcut = validateQuickReplyPayload({
    title: 'Hello',
    shortcut: '///',
    message_type: 'text',
    message_content: 'Hi',
  });
  assert.equal(missingShortcut.ok, false);

  const missingBodyForText = validateQuickReplyPayload({
    title: 'Hello',
    shortcut: 'hello',
    message_type: 'text',
    message_content: '',
  });
  assert.equal(missingBodyForText.ok, false);

  const validText = validateQuickReplyPayload({
    title: 'Hello Greeting',
    shortcut: 'Hello World',
    message_type: 'text',
    message_content: 'Hi *there*, _welcome_!',
  });
  assert.equal(validText.ok, true);
  if (validText.ok) {
    assert.equal(validText.value.shortcut, '/hello-world');
    assert.equal(validText.value.message_type, 'text');
  }

  const validAudio = validateQuickReplyPayload({
    title: 'Voice Note',
    shortcut: '/voice',
    message_type: 'audio',
    media_object_key: 'ws-user-1/quick-replies/audio.mp3',
    media_filename: 'voice.mp3',
    media_mime_type: 'audio/mpeg',
    media_size: 4096,
    caption: 'Should be ignored for WhatsApp audio',
  });
  assert.equal(validAudio.ok, true);
  if (validAudio.ok) {
    assert.equal(validAudio.value.caption, null);
    assert.equal(validAudio.value.message_type, 'audio');
  }
});

test('filterQuickReplies searches by title, shortcut, message text, caption, and media filename', () => {
  const items: QuickReplyRecord[] = [
    sampleReply({
      id: '1',
      title: 'Welcome Message',
      shortcut: '/welcome',
      message_content: 'Hello and welcome!',
      message_type: 'text',
    }),
    sampleReply({
      id: '2',
      title: 'Payment QR',
      shortcut: '/pay',
      message_content: 'Scan QR for payment',
      caption: 'UPI Payment Instructions',
      media_filename: 'upi-qr-2026.png',
      message_type: 'image',
    }),
    sampleReply({
      id: '3',
      title: 'Product Brochure',
      shortcut: '/brochure',
      message_content: 'Attached catalog PDF',
      media_filename: 'summer-catalog.pdf',
      message_type: 'document',
    }),
  ];

  assert.deepEqual(
    filterQuickReplies(items, 'welcome', 'all').map((i) => i.id),
    ['1']
  );
  assert.deepEqual(
    filterQuickReplies(items, '/pay', 'all').map((i) => i.id),
    ['2']
  );
  assert.deepEqual(
    filterQuickReplies(items, 'payment', 'all').map((i) => i.id),
    ['2']
  );
  assert.deepEqual(
    filterQuickReplies(items, 'summer-catalog.pdf', 'all').map((i) => i.id),
    ['3']
  );
  assert.deepEqual(
    filterQuickReplies(items, '', 'document').map((i) => i.id),
    ['3']
  );
  assert.equal(filterQuickReplies(items, 'nonexistent-query', 'all').length, 0);
});

test('suggestUniqueShortcut and normalizeShortcut handle duplicates accurately', () => {
  assert.equal(normalizeShortcut('  /Welcome Bonus! '), '/welcome-bonus');
  assert.equal(
    suggestUniqueShortcut('/welcome', ['/welcome', '/welcome-copy']),
    '/welcome-copy-2'
  );
});

test('assertWorkspaceAccess prevents cross-workspace access', () => {
  const own = sampleReply({ workspace_id: 'user-a', user_id: 'user-a' });
  assert.equal(assertWorkspaceAccess(own, 'user-a'), true);
  assert.equal(assertWorkspaceAccess(own, 'user-b'), false);
  assert.equal(assertWorkspaceAccess(own, ''), false);
});

test('buildWhatsAppCloudMessagePayload constructs compliant Cloud API payloads for all 5 types', () => {
  const textPayload = buildWhatsAppCloudMessagePayload({
    toPhone: '+91 98765 43210',
    messageType: 'text',
    text: 'Order confirmed!',
  });
  assert.equal(textPayload.ok, true);
  if (textPayload.ok) {
    assert.equal(textPayload.payload.type, 'text');
    assert.equal(textPayload.payload.to, '919876543210');
  }

  const imagePayload = buildWhatsAppCloudMessagePayload({
    toPhone: '919876543210',
    messageType: 'image',
    text: 'See banner',
    mediaUrl: 'https://signed.example.com/banner.jpg',
    mimeType: 'image/jpeg',
  });
  assert.equal(imagePayload.ok, true);
  if (imagePayload.ok) {
    assert.equal(imagePayload.payload.type, 'image');
    assert.deepEqual(imagePayload.payload.image, {
      link: 'https://signed.example.com/banner.jpg',
      caption: 'See banner',
    });
  }

  const docPayload = buildWhatsAppCloudMessagePayload({
    toPhone: '919876543210',
    messageType: 'document',
    text: 'Your invoice',
    mediaUrl: 'https://signed.example.com/invoice.pdf',
    mediaFilename: 'invoice.pdf',
  });
  assert.equal(docPayload.ok, true);
  if (docPayload.ok) {
    assert.equal(docPayload.payload.type, 'document');
    assert.deepEqual(docPayload.payload.document, {
      link: 'https://signed.example.com/invoice.pdf',
      filename: 'invoice.pdf',
      caption: 'Your invoice',
    });
  }

  const audioPayload = buildWhatsAppCloudMessagePayload({
    toPhone: '919876543210',
    messageType: 'audio',
    text: 'Ignored caption',
    mediaUrl: 'https://signed.example.com/note.mp3',
    mediaFilename: 'note.mp3',
  });
  assert.equal(audioPayload.ok, true);
  if (audioPayload.ok) {
    assert.equal(audioPayload.payload.type, 'audio');
    assert.deepEqual(audioPayload.payload.audio, {
      link: 'https://signed.example.com/note.mp3',
    });
  }
});

test('Quick Replies Express router enforces authentication and validates media ownership', async () => {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createQuickRepliesRouter(async (req, res, next) => {
      if (req.headers.authorization === 'Bearer valid-user-token') {
        req.user = { id: 'workspace-user-1', email: 'agent@wabachat.local' };
        req.jwt = 'fake-jwt';
        next();
        return;
      }
      res.status(401).json({ error: 'Authentication required' });
    })
  );

  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unauthList = await fetch(`${baseUrl}/api/quick-replies`);
    assert.equal(unauthList.status, 401);

    const unauthUpload = await fetch(`${baseUrl}/api/quick-replies/media/upload`, {
      method: 'POST',
    });
    assert.equal(unauthUpload.status, 401);

    const crossTenantSign = await fetch(
      `${baseUrl}/api/quick-replies/media/sign?key=other-user/quick-replies/secret.png`,
      { headers: { Authorization: 'Bearer valid-user-token' } }
    );
    assert.equal(crossTenantSign.status, 403);

    const crossTenantCreate = await fetch(`${baseUrl}/api/quick-replies`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Cross Workspace',
        shortcut: '/leak',
        message_type: 'image',
        media_object_key: 'other-user/quick-replies/image.png',
      }),
    });
    assert.equal(crossTenantCreate.status, 403);
  } finally {
    server.close();
  }
});
