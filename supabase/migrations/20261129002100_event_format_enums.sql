-- ============================================================================
-- Migration: 20261129002100_event_format_enums.sql
-- Purpose:   Extend public.event_type cleanly with all CSE club interactive
--            competition formats and flagship technical simulation themes.
--            Isolated into its own migration so enum values commit before
--            function/DML references.
-- Depends:   20261129002000_admin_delete_event_and_quick_ops.sql
-- ============================================================================

ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'connection_game';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'dumb_charades';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'minute_to_win_it';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'guess_the_logo';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'mystery_box';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'meme_creation';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'ad_making';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'treasure_hunt';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'ghost_in_the_machine';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'ai_apocalypse';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'impossible_computer';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'zero_internet_challenge';
ALTER TYPE public.event_type ADD VALUE IF NOT EXISTS 'code_red_60';
