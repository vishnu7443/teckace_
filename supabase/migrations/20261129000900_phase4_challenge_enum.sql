-- ============================================================================
-- Migration: 20261129000900_phase4_challenge_enum.sql
-- Purpose:   Extend question_type enumeration cleanly to support configurable
--            Password / Final Challenges (`final_password`) in Phase 4.
--            Isolated into its own migration so enum addition commits before
--            DML/RPC references.
-- Depends:   20261129000800_team_identity_and_clock_rpc.sql
-- ============================================================================

ALTER TYPE public.question_type ADD VALUE IF NOT EXISTS 'final_password';
