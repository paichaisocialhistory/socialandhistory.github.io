'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, isAdmin } from '@/lib/supabase/server';
import { describeError, fail, ok, text, type ActionState } from '@/lib/action-result';
import { ROLE_LABEL, isRole } from '@/lib/roles';

/**
 * 역할 변경.
 *
 * 누가 어떤 역할을 줄 수 있는지는 DB 의 set_profile_role 이 판정한다. 여기서
 * 막는 것은 화면을 거친 명백한 오입력까지이고, 실제 차단은 DB 가 한다.
 * 화면만 고쳐서 우회하는 것을 막으려면 그래야 한다.
 */
export async function changeRole(formData: FormData): Promise<ActionState> {
  if (!(await isAdmin())) return fail('관리자만 역할을 변경할 수 있습니다.');

  const userId = text(formData, 'user_id');
  const role = text(formData, 'role');
  if (!userId) return fail('계정을 찾을 수 없습니다.');
  if (!isRole(role)) return fail('알 수 없는 역할입니다.');

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_profile_role', {
    p_user_id: userId,
    p_role: role,
  });
  if (error) return fail(describeError(error));

  revalidatePath('/admin/roles');
  revalidatePath('/admin/accounts');
  return ok(`${ROLE_LABEL[role]}(으)로 지정했습니다.`);
}

export async function assignCoach(formData: FormData): Promise<ActionState> {
  if (!(await isAdmin())) return fail('관리자만 감독을 임명할 수 있습니다.');

  const teamId = text(formData, 'team_id');
  const userId = text(formData, 'user_id');
  if (!teamId) return fail('팀을 선택하세요.');
  if (!userId) return fail('계정을 선택하세요.');

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('assign_team_coach', {
    p_team_id: teamId,
    p_user_id: userId,
  });
  if (error) return fail(describeError(error));

  revalidatePath('/admin/roles');
  return ok('감독으로 임명했습니다.');
}

export async function removeCoach(formData: FormData): Promise<ActionState> {
  if (!(await isAdmin())) return fail('관리자만 감독을 해임할 수 있습니다.');

  const teamId = text(formData, 'team_id');
  const userId = text(formData, 'user_id');
  if (!teamId || !userId) return fail('대상을 찾을 수 없습니다.');

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('remove_team_coach', {
    p_team_id: teamId,
    p_user_id: userId,
  });
  if (error) return fail(describeError(error));

  revalidatePath('/admin/roles');
  return ok('감독에서 해임했습니다.');
}
