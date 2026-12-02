'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, getCurrentUser } from '@/lib/supabase/server';
import { describeError, fail, ok, text, type ActionState } from '@/lib/action-result';

type Entry = {
  player_id: string;
  jersey_number: number;
  position: string | null;
  is_starter: boolean;
};

/**
 * 선발 명단 제출.
 *
 * 화면에서도 번호 중복 같은 것을 미리 보여 주지만, 실제 판정은 DB 의
 * submit_lineup 이 한다. 화면만 고쳐 보내도 거기서 막힌다.
 */
export async function submitLineup(formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail('로그인이 필요합니다.');

  const matchId = text(formData, 'match_id');
  const teamId = text(formData, 'team_id');
  const formation = text(formData, 'formation');
  const raw = text(formData, 'entries');

  if (!matchId || !teamId) return fail('경기와 팀을 찾을 수 없습니다.');
  if (!raw) return fail('출전 선수를 한 명 이상 고르세요.');

  let entries: Entry[];
  try {
    entries = JSON.parse(raw) as Entry[];
  } catch {
    return fail('명단을 읽지 못했습니다. 화면을 새로고침하고 다시 해 보세요.');
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return fail('출전 선수를 한 명 이상 고르세요.');
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('submit_lineup', {
    p_match_id: matchId,
    p_team_id: teamId,
    p_formation: formation,
    p_entries: entries,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/coach/lineup/${matchId}`);
  revalidatePath('/coach');
  return ok(`선발 ${entries.filter((e) => e.is_starter).length}명으로 제출했습니다.`);
}
