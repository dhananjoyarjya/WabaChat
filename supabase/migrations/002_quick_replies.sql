-- WabaChat Quick Replies System Schema Migration
-- Uses existing Supabase PostgreSQL & private 'wabachat-media' Storage bucket

ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_type text;

CREATE TABLE IF NOT EXISTS public.quick_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  shortcut text NOT NULL,
  message_content text NOT NULL DEFAULT '',
  message_type text NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'image', 'video', 'document', 'audio')),
  media_url text,
  media_object_key text,
  media_filename text,
  media_mime_type text,
  media_size bigint,
  caption text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS quick_replies_workspace_shortcut_uidx
  ON public.quick_replies (workspace_id, lower(shortcut));

CREATE INDEX IF NOT EXISTS quick_replies_workspace_updated_idx
  ON public.quick_replies (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS quick_replies_workspace_type_idx
  ON public.quick_replies (workspace_id, message_type);

ALTER TABLE public.quick_replies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "quick_replies_own" ON public.quick_replies;
CREATE POLICY "quick_replies_own" ON public.quick_replies
  FOR ALL
  USING (user_id = auth.uid() AND workspace_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND workspace_id = auth.uid());
