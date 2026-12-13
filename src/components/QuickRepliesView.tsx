import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bold,
  Check,
  Copy,
  Database,
  Edit3,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Italic,
  Loader2,
  MessageSquareText,
  Music,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smile,
  Strikethrough,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  uploadQuickReplyMedia,
} from '../lib/api';
import {
  formatFileSize,
  QUICK_REPLY_EMOJIS,
  renderWhatsAppFormattedText,
} from '../lib/whatsappFormat';
import type {
  Profile,
  QuickReply,
  QuickReplyMessageType,
  UploadedQuickReplyMedia,
} from '../types';

interface QuickRepliesViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
  onUseQuickReply?: (reply: QuickReply) => void;
}

type TypeFilter = 'all' | QuickReplyMessageType;

const FILTER_OPTIONS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Text' },
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'document', label: 'Document' },
  { id: 'audio', label: 'Audio' },
];

const TYPE_ACCEPT: Record<Exclude<QuickReplyMessageType, 'text'>, string> = {
  image: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
  video: '.mp4,video/mp4',
  document:
    '.pdf,.doc,.docx,.xls,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  audio: '.mp3,.ogg,.aac,.m4a,audio/mpeg,audio/mp3,audio/ogg,audio/aac,audio/mp4',
};

function typeLabel(type: QuickReplyMessageType): string {
  switch (type) {
    case 'image':
      return 'Image';
    case 'video':
      return 'Video';
    case 'document':
      return 'Document';
    case 'audio':
      return 'Audio';
    default:
      return 'Text';
  }
}

function TypeIcon({ type, className = 'w-4 h-4' }: { type: QuickReplyMessageType; className?: string }) {
  switch (type) {
    case 'image':
      return <ImageIcon className={className} />;
    case 'video':
      return <Film className={className} />;
    case 'document':
      return <FileText className={className} />;
    case 'audio':
      return <Music className={className} />;
    default:
      return <MessageSquareText className={className} />;
  }
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function normalizeClientShortcut(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned ? `/${cleaned}` : '';
}

function generateDuplicateShortcut(sourceShortcut: string, allItems: QuickReply[]): string {
  const existing = new Set(allItems.map((i) => i.shortcut.toLowerCase()));
  const base = normalizeClientShortcut(sourceShortcut) || '/reply';
  if (!existing.has(`${base}-copy`)) return `${base}-copy`;
  let idx = 2;
  while (existing.has(`${base}-copy-${idx}`) && idx < 999) idx += 1;
  return `${base}-copy-${idx}`;
}

export function QuickRepliesView({ profile, onToast, onUseQuickReply }: QuickRepliesViewProps) {
  const [items, setItems] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [sqlText, setSqlText] = useState('');
  const [sqlCopied, setSqlCopied] = useState(false);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  // Create / Edit / Duplicate Modal state
  const [modalMode, setModalMode] = useState<'create' | 'edit' | 'duplicate' | null>(null);
  const [editingItem, setEditingItem] = useState<QuickReply | null>(null);
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('/');
  const [messageType, setMessageType] = useState<QuickReplyMessageType>('text');
  const [messageContent, setMessageContent] = useState('');
  const [mediaObjectKey, setMediaObjectKey] = useState<string | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaFilename, setMediaFilename] = useState<string | null>(null);
  const [mediaMimeType, setMediaMimeType] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Preview Modal & Delete Confirmation Dialog
  const [previewItem, setPreviewItem] = useState<QuickReply | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuickReply | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadQuickReplies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ items: QuickReply[] }>('/api/quick-replies');
      setItems(res.items || []);
      setMigrationRequired(false);
    } catch (err) {
      if (err instanceof ApiError && err.migrationRequired) {
        setMigrationRequired(true);
        fetch('/api/setup/quick-replies.sql')
          .then((r) => r.text())
          .then((txt) => setSqlText(txt))
          .catch(() => {});
      } else {
        onToast(err instanceof Error ? err.message : 'Could not load Quick Replies.');
      }
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadQuickReplies();
  }, [loadQuickReplies]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== 'all' && item.message_type !== typeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.shortcut.toLowerCase().includes(q) ||
        item.message_content.toLowerCase().includes(q) ||
        (item.caption || '').toLowerCase().includes(q) ||
        (item.media_filename || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, typeFilter]);

  function openCreateModal() {
    setModalMode('create');
    setEditingItem(null);
    setTitle('');
    setShortcut('/');
    setMessageType('text');
    setMessageContent('');
    setMediaObjectKey(null);
    setMediaUrl(null);
    setMediaFilename(null);
    setMediaMimeType(null);
    setMediaSize(null);
    setFormError('');
    setEmojiOpen(false);
  }

  function openEditModal(item: QuickReply) {
    setModalMode('edit');
    setEditingItem(item);
    setTitle(item.title);
    setShortcut(item.shortcut);
    setMessageType(item.message_type);
    setMessageContent(item.message_content || item.caption || '');
    setMediaObjectKey(item.media_object_key);
    setMediaUrl(item.media_url);
    setMediaFilename(item.media_filename);
    setMediaMimeType(item.media_mime_type);
    setMediaSize(item.media_size);
    setFormError('');
    setEmojiOpen(false);
  }

  function openDuplicateModal(item: QuickReply) {
    setModalMode('duplicate');
    setEditingItem(item);
    setTitle(`${item.title} (Copy)`);
    setShortcut(generateDuplicateShortcut(item.shortcut, items));
    setMessageType(item.message_type);
    setMessageContent(item.message_content || item.caption || '');
    setMediaObjectKey(item.media_object_key);
    setMediaUrl(item.media_url);
    setMediaFilename(item.media_filename);
    setMediaMimeType(item.media_mime_type);
    setMediaSize(item.media_size);
    setFormError('');
    setEmojiOpen(false);
  }

  function closeModal() {
    if (saving || uploading) return;
    setModalMode(null);
    setEditingItem(null);
    setEmojiOpen(false);
  }

  function applyFormatting(marker: '*' | '_' | '~') {
    const el = textareaRef.current;
    if (!el) {
      setMessageContent((prev) => `${prev}${marker}text${marker}`);
      return;
    }
    const start = el.selectionStart ?? messageContent.length;
    const end = el.selectionEnd ?? messageContent.length;
    const selected = messageContent.slice(start, end) || 'text';
    const next =
      messageContent.slice(0, start) +
      `${marker}${selected}${marker}` +
      messageContent.slice(end);
    setMessageContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorEnd = start + marker.length * 2 + selected.length;
      el.setSelectionRange(start + marker.length, cursorEnd - marker.length);
    });
  }

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    if (!el) {
      setMessageContent((prev) => `${prev}${emoji}`);
      setEmojiOpen(false);
      return;
    }
    const start = el.selectionStart ?? messageContent.length;
    const end = el.selectionEnd ?? messageContent.length;
    const next = messageContent.slice(0, start) + emoji + messageContent.slice(end);
    setMessageContent(next);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setFormError('');
    setUploading(true);
    setUploadProgress(0);
    try {
      const res = await uploadQuickReplyMedia<{ media: UploadedQuickReplyMedia }>(file, (pct) => {
        setUploadProgress(pct);
      });
      setMediaObjectKey(res.media.media_object_key);
      setMediaUrl(res.media.media_url);
      setMediaFilename(res.media.media_filename);
      setMediaMimeType(res.media.media_mime_type);
      setMediaSize(res.media.media_size);
      setMessageType(res.media.message_type);
      onToast(`${res.media.media_filename} uploaded.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File upload failed.';
      setFormError(msg);
      onToast(msg);
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function clearMediaAttachment() {
    setMediaObjectKey(null);
    setMediaUrl(null);
    setMediaFilename(null);
    setMediaMimeType(null);
    setMediaSize(null);
  }

  async function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    setFormError('');

    const cleanTitle = title.trim();
    const cleanShortcut = normalizeClientShortcut(shortcut);
    const cleanMessage = messageContent.trim();

    if (!cleanTitle) {
      setFormError('Title is required.');
      return;
    }
    if (!cleanShortcut || cleanShortcut.length < 2) {
      setFormError('Shortcut is required (for example: /welcome).');
      return;
    }
    if (messageType === 'text' && !cleanMessage) {
      setFormError('Enter message text or attach a media file.');
      return;
    }
    if (messageType !== 'text' && !mediaObjectKey) {
      setFormError(`Please attach a ${messageType} file or switch Message Type to Text.`);
      return;
    }

    const payload = {
      title: cleanTitle,
      shortcut: cleanShortcut,
      message_content: cleanMessage,
      message_type: messageType,
      media_object_key: messageType === 'text' ? null : mediaObjectKey,
      media_filename: messageType === 'text' ? null : mediaFilename,
      media_mime_type: messageType === 'text' ? null : mediaMimeType,
      media_size: messageType === 'text' ? null : mediaSize,
      caption: messageType === 'image' || messageType === 'video' || messageType === 'document'
        ? cleanMessage || null
        : null,
    };

    setSaving(true);
    try {
      if (modalMode === 'edit' && editingItem) {
        const res = await apiPatch<{ item: QuickReply }>(`/api/quick-replies/${editingItem.id}`, payload);
        setItems((prev) => prev.map((it) => (it.id === editingItem.id ? res.item : it)));
        onToast('Quick Reply updated.');
      } else if (modalMode === 'duplicate' && editingItem) {
        const res = await apiPost<{ item: QuickReply }>(
          `/api/quick-replies/${editingItem.id}/duplicate`,
          payload
        );
        setItems((prev) => [res.item, ...prev]);
        onToast('Quick Reply duplicated.');
      } else {
        const res = await apiPost<{ item: QuickReply }>('/api/quick-replies', payload);
        setItems((prev) => [res.item, ...prev]);
        onToast('Quick Reply created.');
      }
      setModalMode(null);
      setEditingItem(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save Quick Reply.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiDelete(`/api/quick-replies/${deleteTarget.id}`);
      setItems((prev) => prev.filter((it) => it.id !== deleteTarget.id));
      onToast(`Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete Quick Reply.');
    } finally {
      setDeleting(false);
    }
  }

  async function copySqlMigration() {
    if (!sqlText) return;
    await navigator.clipboard.writeText(sqlText);
    setSqlCopied(true);
    setTimeout(() => setSqlCopied(false), 2500);
  }

  const inputCls =
    'w-full px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]';

  return (
    <div className="space-y-5" data-workspace-id={profile.id}>
      {/* Header */}
      <div className="wbc-card p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#18132a] dark:text-white">
            Quick Replies
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Save frequently used messages and send them instantly.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Quick Reply</span>
        </button>
      </div>

      {/* Supabase Schema Provisioning Helper if 002_quick_replies.sql not run yet */}
      {migrationRequired && (
        <div className="wbc-card p-5 sm:p-6 border border-amber-200 dark:border-amber-800/60 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#18132a] dark:text-white">
                  Run Quick Replies Table Migration in Supabase
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Copy and run the SQL below in your Supabase SQL Editor to activate Quick Replies storage in your workspace, then click Retry.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copySqlMigration}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 cursor-pointer"
              >
                {sqlCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{sqlCopied ? 'Copied' : 'Copy SQL'}</span>
              </button>
              <button
                type="button"
                onClick={loadQuickReplies}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl wbc-btn-primary text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          </div>
          {sqlText && (
            <pre className="p-3.5 rounded-2xl bg-[#faf8ff] dark:bg-[#100d1f] border border-violet-100 dark:border-violet-900/40 text-[11px] font-mono overflow-x-auto max-h-48 text-slate-700 dark:text-slate-300">
              {sqlText}
            </pre>
          )}
        </div>
      )}

      {/* Search Bar & Type Filter Tabs */}
      <div className="wbc-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title, /shortcut, message text, or media filename..."
              aria-label="Search quick replies"
              className="w-full pl-10 pr-9 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836] overflow-x-auto no-scrollbar">
          {FILTER_OPTIONS.map((opt) => {
            const active = typeFilter === opt.id;
            const count =
              opt.id === 'all'
                ? items.length
                : items.filter((i) => i.message_type === opt.id).length;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#7c3aed] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9] dark:hover:text-white'
                }`}
              >
                <span>{opt.label}</span>
                <span className="text-[11px] font-mono-num opacity-85">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Saved Quick Replies List */}
      {loading ? (
        <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
          <span>Loading Quick Replies...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="wbc-card p-10 text-center space-y-3">
          <MessageSquareText className="w-9 h-9 mx-auto text-violet-300" />
          <div className="text-base font-bold text-[#18132a] dark:text-white">
            {items.length === 0 ? 'No Quick Replies yet' : 'No matching Quick Replies'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {items.length === 0
              ? 'Create your first Quick Reply with a /shortcut, formatted WhatsApp text, or image, video, PDF, or audio attachment.'
              : 'Try searching by another title, /shortcut, keyword, or switch the media filter tab.'}
          </p>
          {items.length === 0 ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-1 inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Quick Reply</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
              }}
              className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-[#7c3aed] dark:text-violet-300 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="wbc-card p-5 flex flex-col justify-between gap-4 hover:border-[#7c3aed]/35 transition-colors"
            >
              <div className="space-y-3">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#6d28d9] dark:text-violet-300">
                        <TypeIcon type={item.message_type} className="w-3.5 h-3.5" />
                        <span>{typeLabel(item.message_type)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-xs font-bold text-[#18132a] dark:text-slate-200">
                        {item.shortcut}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-[#18132a] dark:text-white truncate">
                      {item.title}
                    </h2>
                  </div>
                </div>

                {/* Attached Media Preview */}
                {item.message_type !== 'text' && (
                  <div className="rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] overflow-hidden">
                    {item.message_type === 'image' && item.media_url ? (
                      <div className="flex items-center gap-3 p-2.5">
                        <img
                          src={item.media_url}
                          alt={item.media_filename || item.title}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl object-cover shrink-0 bg-violet-100 dark:bg-violet-950"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#18132a] dark:text-slate-100 truncate">
                            {item.media_filename || 'Image attachment'}
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                            {formatFileSize(item.media_size)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 p-3">
                        <div className="w-10 h-10 rounded-xl bg-[#f3eefe] dark:bg-violet-950/70 text-[#7c3aed] dark:text-violet-300 flex items-center justify-center shrink-0">
                          <TypeIcon type={item.message_type} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#18132a] dark:text-slate-100 truncate">
                            {item.media_filename || `${typeLabel(item.message_type)} attachment`}
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                            {formatFileSize(item.media_size)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Message Preview */}
                {(item.message_content || item.caption) && (
                  <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 line-clamp-3 leading-relaxed break-words">
                    {renderWhatsAppFormattedText(item.message_content || item.caption || '')}
                  </div>
                )}

                {/* Timestamps */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                  <span>Created {formatDateShort(item.created_at)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Updated {formatDateShort(item.updated_at)}</span>
                </div>
              </div>

              {/* Action Row */}
              <div className="pt-3 border-t border-violet-100/80 dark:border-violet-900/40 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {onUseQuickReply && (
                    <button
                      type="button"
                      onClick={() => onUseQuickReply(item)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl wbc-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Use</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-violet-200/80 dark:border-violet-800/50 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    aria-label={`Edit ${item.title}`}
                    title="Edit"
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 hover:text-[#6d28d9] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openDuplicateModal(item)}
                    aria-label={`Duplicate ${item.title}`}
                    title="Duplicate"
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 hover:text-[#6d28d9] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`Delete ${item.title}`}
                    title="Delete"
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit / Duplicate Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="w-full max-w-2xl wbc-card p-5 sm:p-6 my-auto space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#18132a] dark:text-white">
                  {modalMode === 'edit'
                    ? 'Edit Quick Reply'
                    : modalMode === 'duplicate'
                    ? 'Duplicate Quick Reply'
                    : 'Create Quick Reply'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {modalMode === 'duplicate'
                    ? 'Edit the duplicated reply and unique shortcut before saving.'
                    : 'Create a reusable WhatsApp reply with optional rich formatting and media.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-violet-50 dark:hover:bg-violet-950/50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4">
              {/* A. Title & B. Shortcut */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Welcome Message"
                    maxLength={80}
                    required
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Shortcut
                  </label>
                  <input
                    type="text"
                    value={shortcut}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShortcut(val.startsWith('/') ? val : `/${val.replace(/^\/+/, '')}`);
                    }}
                    placeholder="/welcome"
                    maxLength={41}
                    required
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {/* C. Message Type */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Message Type
                </label>
                <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836]">
                  {(['text', 'image', 'video', 'document', 'audio'] as QuickReplyMessageType[]).map(
                    (t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setMessageType(t);
                          if (t === 'text') clearMediaAttachment();
                        }}
                        className={`flex-1 min-w-[82px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                          messageType === t
                            ? 'bg-[#7c3aed] text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9]'
                        }`}
                      >
                        <TypeIcon type={t} className="w-3.5 h-3.5" />
                        <span>{typeLabel(t)}</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* E. Media Attachment (shown when Image/Video/Document/Audio) */}
              {messageType !== 'text' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {typeLabel(messageType)} Attachment
                    </label>
                    <span className="text-[11px] text-slate-400">
                      {messageType === 'image' && 'JPG, JPEG, PNG, WEBP (max 5 MB)'}
                      {messageType === 'video' && 'MP4 (max 16 MB)'}
                      {messageType === 'document' && 'PDF, DOC, DOCX, XLS, XLSX (max 25 MB)'}
                      {messageType === 'audio' && 'MP3, OGG, AAC (max 16 MB)'}
                    </span>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={TYPE_ACCEPT[messageType]}
                    onChange={(e) => handleFileSelected(e.target.files?.[0])}
                    className="hidden"
                  />

                  {uploading ? (
                    <div className="p-4 rounded-2xl border border-violet-200 dark:border-violet-800/60 bg-[#faf8ff] dark:bg-[#1e1a36] space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#6d28d9] dark:text-violet-300">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Uploading media...
                        </span>
                        <span className="font-mono-num">{uploadProgress}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-violet-100 dark:bg-violet-950 overflow-hidden">
                        <div
                          className="h-full bg-[#7c3aed] transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : mediaObjectKey ? (
                    <div className="p-3.5 rounded-2xl border border-violet-200 dark:border-violet-800/60 bg-[#faf8ff] dark:bg-[#1e1a36] space-y-3">
                      {messageType === 'image' && mediaUrl && (
                        <img
                          src={mediaUrl}
                          alt={mediaFilename || 'Attachment preview'}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-48 object-contain rounded-xl bg-white dark:bg-[#100d1f]"
                        />
                      )}
                      {messageType === 'video' && mediaUrl && (
                        <video
                          src={mediaUrl}
                          controls
                          className="w-full max-h-48 rounded-xl bg-black"
                        />
                      )}
                      {messageType === 'audio' && mediaUrl && (
                        <audio src={mediaUrl} controls className="w-full" />
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#f3eefe] dark:bg-violet-950/70 text-[#7c3aed] dark:text-violet-300 flex items-center justify-center shrink-0">
                            <TypeIcon type={messageType} className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                              {mediaFilename || 'Uploaded media'}
                            </div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              {formatFileSize(mediaSize)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 cursor-pointer"
                          >
                            Replace attachment
                          </button>
                          <button
                            type="button"
                            onClick={clearMediaAttachment}
                            className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            Remove attachment
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full p-6 rounded-2xl border border-dashed border-violet-300 dark:border-violet-700 bg-[#faf8ff] dark:bg-[#1e1a36] hover:border-[#7c3aed] flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer"
                    >
                      <UploadCloud className="w-6 h-6 text-[#7c3aed]" />
                      <div className="text-xs font-bold text-[#18132a] dark:text-white">
                        Choose {typeLabel(messageType)} file to attach
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Stored securely in your workspace vault
                      </div>
                    </button>
                  )}
                </div>
              )}

              {/* D. Rich Message Content / Caption Editor */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {messageType === 'text'
                      ? 'Message Content'
                      : messageType === 'audio'
                      ? 'Optional Note (WhatsApp sends audio without caption)'
                      : 'Caption (Optional)'}
                  </label>
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {messageContent.length} / {messageType === 'text' ? 4096 : 1024}
                  </span>
                </div>

                {/* Formatting Toolbar */}
                <div className="relative flex items-center gap-1 p-1.5 rounded-t-2xl border border-b-0 border-violet-100 dark:border-violet-900/50 bg-[#f3eefe]/70 dark:bg-[#1a1630]">
                  <button
                    type="button"
                    onClick={() => applyFormatting('*')}
                    title="Bold (*text*)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-violet-950/60 cursor-pointer"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormatting('_')}
                    title="Italic (_text_)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-violet-950/60 cursor-pointer"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormatting('~')}
                    title="Strikethrough (~text~)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-violet-950/60 cursor-pointer"
                  >
                    <Strikethrough className="w-3.5 h-3.5" />
                  </button>
                  <div className="h-4 w-px bg-violet-200 dark:bg-violet-800 mx-1" />
                  <button
                    type="button"
                    onClick={() => setEmojiOpen((v) => !v)}
                    title="Insert emoji"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-violet-950/60 cursor-pointer"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  <span className="ml-auto pr-2 text-[11px] text-slate-500 dark:text-slate-400">
                    *bold* _italic_ ~strike~
                  </span>

                  {emojiOpen && (
                    <div className="absolute left-2 top-11 z-20 p-2.5 rounded-2xl bg-white dark:bg-[#161329] border border-violet-200 dark:border-violet-800 shadow-xl grid grid-cols-8 gap-1">
                      {QUICK_REPLY_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => insertEmoji(em)}
                          className="w-8 h-8 rounded-lg hover:bg-[#f3eefe] dark:hover:bg-violet-950/60 flex items-center justify-center text-base cursor-pointer"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <textarea
                  ref={textareaRef}
                  rows={4}
                  value={messageContent}
                  onChange={(e) => setMessageContent(e.target.value)}
                  maxLength={messageType === 'text' ? 4096 : 1024}
                  placeholder={
                    messageType === 'text'
                      ? 'Hello! Welcome to our business. How can we help you today?'
                      : 'Write an optional caption for this attachment...'
                  }
                  className="w-full px-4 py-3 text-sm rounded-b-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
                />
              </div>

              {/* Live WhatsApp Bubble Preview inside editor */}
              {(messageContent.trim() || mediaObjectKey) && (
                <div className="p-3.5 rounded-2xl bg-[#efeae2] dark:bg-[#0f1722] space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    WhatsApp Customer Preview
                  </div>
                  <div className="ml-auto max-w-[85%] rounded-2xl bg-[#d9fdd3] dark:bg-[#005c4b] text-[#111b21] dark:text-white px-3.5 py-2.5 text-sm shadow-xs space-y-2">
                    {messageType === 'image' && mediaUrl && (
                      <img
                        src={mediaUrl}
                        alt={mediaFilename || 'Preview'}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-44 object-cover rounded-xl"
                      />
                    )}
                    {messageType === 'video' && mediaUrl && (
                      <video src={mediaUrl} controls className="w-full max-h-44 rounded-xl bg-black" />
                    )}
                    {messageType === 'document' && mediaFilename && (
                      <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 dark:bg-white/10">
                        <FileText className="w-5 h-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{mediaFilename}</div>
                          <div className="text-[11px] opacity-75">{formatFileSize(mediaSize)}</div>
                        </div>
                      </div>
                    )}
                    {messageType === 'audio' && mediaUrl && (
                      <audio src={mediaUrl} controls className="w-full" />
                    )}
                    {messageContent.trim() && messageType !== 'audio' && (
                      <div className="text-xs sm:text-sm leading-relaxed break-words">
                        {renderWhatsAppFormattedText(messageContent.trim())}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-2xl px-3.5 py-2.5"
                >
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving || uploading}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl wbc-btn-primary text-xs sm:text-sm font-bold disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {modalMode === 'edit'
                      ? 'Save Changes'
                      : modalMode === 'duplicate'
                      ? 'Save Duplicate'
                      : 'Save Quick Reply'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="w-full max-w-md wbc-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-mono font-bold text-[#7c3aed] dark:text-violet-300">
                  {previewItem.shortcut}
                </div>
                <h3 className="text-base font-extrabold text-[#18132a] dark:text-white">
                  {previewItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close preview"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#efeae2] dark:bg-[#0f1722] p-4 space-y-3">
              <div className="ml-auto max-w-[88%] rounded-2xl bg-[#d9fdd3] dark:bg-[#005c4b] text-[#111b21] dark:text-white p-3 shadow-sm space-y-2.5">
                {previewItem.message_type === 'image' && previewItem.media_url && (
                  <img
                    src={previewItem.media_url}
                    alt={previewItem.media_filename || previewItem.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-60 object-cover rounded-xl"
                  />
                )}
                {previewItem.message_type === 'video' && previewItem.media_url && (
                  <video
                    src={previewItem.media_url}
                    controls
                    className="w-full max-h-60 rounded-xl bg-black"
                  />
                )}
                {previewItem.message_type === 'document' && (
                  <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 dark:bg-white/10">
                    <FileText className="w-6 h-6 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">
                        {previewItem.media_filename || 'Document'}
                      </div>
                      <div className="text-[11px] font-mono-num opacity-80">
                        {formatFileSize(previewItem.media_size)}
                      </div>
                    </div>
                  </div>
                )}
                {previewItem.message_type === 'audio' && previewItem.media_url && (
                  <audio src={previewItem.media_url} controls className="w-full" />
                )}

                {(previewItem.caption || previewItem.message_content) && (
                  <div className="text-sm leading-relaxed break-words">
                    {renderWhatsAppFormattedText(
                      previewItem.caption || previewItem.message_content
                    )}
                  </div>
                )}
                <div className="text-[10px] text-right opacity-70 font-mono-num">
                  {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ✓✓
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {onUseQuickReply && (
                <button
                  type="button"
                  onClick={() => {
                    const chosen = previewItem;
                    setPreviewItem(null);
                    onUseQuickReply(chosen);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl wbc-btn-primary text-xs font-bold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Use in Inbox</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="w-full max-w-sm wbc-card p-6 space-y-4">
            <h3 className="text-base font-extrabold text-[#18132a] dark:text-white">
              Are you sure you want to delete this Quick Reply?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <strong className="text-slate-700 dark:text-slate-200">{deleteTarget.title}</strong> ({deleteTarget.shortcut}) will be removed from your workspace.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
