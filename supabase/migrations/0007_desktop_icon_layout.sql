-- Persist A desktop icon positions per authenticated Supabase user.
CREATE TABLE IF NOT EXISTS public.desktop_icon_layout (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  positions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(positions) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.desktop_icon_layout ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS desktop_icon_layout_owner_all ON public.desktop_icon_layout;
CREATE POLICY desktop_icon_layout_owner_all ON public.desktop_icon_layout
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

REVOKE ALL ON public.desktop_icon_layout FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.desktop_icon_layout TO authenticated;
