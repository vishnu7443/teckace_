import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetSupabaseClientForTests } from '@/services/supabase';

afterEach(() => {
  cleanup();
  resetSupabaseClientForTests();
});
