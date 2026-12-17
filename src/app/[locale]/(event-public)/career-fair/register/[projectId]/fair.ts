import 'server-only';
import { connection } from 'next/server';
import type { CareerFairPublic } from '@/lib/careerFair/types';
import { UUID } from '@/lib/eventAttendance/api';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * The fair a registration link is for, read on every visit so that opening
 * and closing registration shows at once. Null: no such fair, or migration
 * 0079 is not applied yet.
 */
export async function loadFair(projectId: string): Promise<CareerFairPublic | null> {
  await connection();
  if (!UUID.test(projectId)) return null;
  const { data } = await createAdminClient().rpc('career_fair_public', { p_project: projectId });
  return (data as CareerFairPublic[] | null)?.[0] ?? null;
}
