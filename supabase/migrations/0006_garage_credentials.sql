-- Private Garage credentials, accessible only to the authenticated Edge Function service role.
CREATE TABLE IF NOT EXISTS public.garage_credentials (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  access_key_id text NOT NULL,
  secret_access_key text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.garage_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.garage_credentials FROM anon, authenticated;
GRANT ALL ON public.garage_credentials TO service_role;
