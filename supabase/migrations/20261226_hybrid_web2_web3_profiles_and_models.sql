-- =============================================================================
-- FASE 1: Soporte híbrido Web2 (Supabase Auth / Google) + Web3 (Soneium Minato)
-- Migración 100% no destructiva: preserva todas las filas y upserts existentes.
-- =============================================================================

-- 1. Evolucionar public.leaderboard para soportar perfiles sin wallet (Web2)
ALTER TABLE public.leaderboard
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid() NOT NULL;

ALTER TABLE public.leaderboard
  DROP CONSTRAINT IF EXISTS leaderboard_pkey;

ALTER TABLE public.leaderboard
  ADD CONSTRAINT leaderboard_pkey PRIMARY KEY (id);

ALTER TABLE public.leaderboard
  ALTER COLUMN wallet_address DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.leaderboard'::regclass
      AND conname = 'leaderboard_wallet_address_key'
  ) THEN
    ALTER TABLE public.leaderboard
      ADD CONSTRAINT leaderboard_wallet_address_key UNIQUE (wallet_address);
  END IF;
END $$;

ALTER TABLE public.leaderboard
  ADD COLUMN IF NOT EXISTS auth_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS points_pending bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS display_name text NULL,
  ADD COLUMN IF NOT EXISTS avatar_url text NULL,
  ADD COLUMN IF NOT EXISTS airdrop_eligible boolean GENERATED ALWAYS AS (wallet_address IS NOT NULL) STORED;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.leaderboard'::regclass
      AND conname = 'leaderboard_auth_user_id_key'
  ) THEN
    ALTER TABLE public.leaderboard
      ADD CONSTRAINT leaderboard_auth_user_id_key UNIQUE (auth_user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.leaderboard'::regclass
      AND conname = 'leaderboard_identity_required'
  ) THEN
    ALTER TABLE public.leaderboard
      ADD CONSTRAINT leaderboard_identity_required
      CHECK (wallet_address IS NOT NULL OR auth_user_id IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.leaderboard'::regclass
      AND conname = 'leaderboard_wallet_lowercase'
  ) THEN
    ALTER TABLE public.leaderboard
      ADD CONSTRAINT leaderboard_wallet_lowercase
      CHECK (wallet_address IS NULL OR wallet_address = lower(wallet_address));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_leaderboard_airdrop_eligible
  ON public.leaderboard (airdrop_eligible)
  WHERE airdrop_eligible = true;

-- 2. Crear tabla public.models para trazabilidad de modelos Web2 / híbridos
CREATE TABLE IF NOT EXISTS public.models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  wallet_address text NULL,
  token_id bigint NULL,
  tx_hash text NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Hobby & DIY',
  file_format text NOT NULL DEFAULT 'STL',
  file_size bigint NOT NULL DEFAULT 0,
  original_file_name text NULL,
  ipfs_cid text NOT NULL,
  metadata_cid text NULL,
  photo_cids jsonb NOT NULL DEFAULT '[]'::jsonb,
  file_hash text NOT NULL,
  onchain_status text NOT NULL DEFAULT 'pending_onchain'
    CHECK (onchain_status IN ('pending_onchain', 'onchain_verified')),
  access_mode text NOT NULL DEFAULT 'preview_only'
    CHECK (access_mode IN ('preview_only', 'personal_free', 'testnet_licensed')),
  print_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT models_owner_required CHECK (auth_user_id IS NOT NULL OR wallet_address IS NOT NULL),
  CONSTRAINT models_wallet_lowercase CHECK (wallet_address IS NULL OR wallet_address = lower(wallet_address))
);

CREATE INDEX IF NOT EXISTS idx_models_auth_user_id ON public.models (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_models_wallet_address ON public.models (wallet_address);
CREATE INDEX IF NOT EXISTS idx_models_onchain_status ON public.models (onchain_status);
CREATE INDEX IF NOT EXISTS idx_models_file_hash ON public.models (file_hash);

-- RLS y permisos explícitos en public.models
ALTER TABLE public.models ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.models TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.models TO authenticated;

DROP POLICY IF EXISTS "Public read models" ON public.models;
CREATE POLICY "Public read models"
  ON public.models
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users insert own pending models" ON public.models;
CREATE POLICY "Authenticated users insert own pending models"
  ON public.models
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = auth_user_id
    AND onchain_status = 'pending_onchain'
  );

DROP POLICY IF EXISTS "Authenticated users update own models" ON public.models;
CREATE POLICY "Authenticated users update own models"
  ON public.models
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = auth_user_id)
  WITH CHECK ((select auth.uid()) = auth_user_id);

DROP POLICY IF EXISTS "Authenticated users delete own pending models" ON public.models;
CREATE POLICY "Authenticated users delete own pending models"
  ON public.models
  FOR DELETE
  TO authenticated
  USING (
    (select auth.uid()) = auth_user_id
    AND onchain_status = 'pending_onchain'
  );
