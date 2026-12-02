import Link from 'next/link';
import { createSupabaseServerClient, getCurrentUser } from '@/lib/supabase/server';
import { Alert, Card, EmptyState, PageHeader } from '@/components/ui';
import { LineupForm, type LineupPlayer } from '@/components/lineup-form';
import { submitLineup } from './actions';

export const metadata = { title: '선발 명단' };
export const dynamic = 'force-dynamic';

type Params = Promise<{ matchId: string }>;
type Search = Promise<{ team?: string }>;

export default async function CoachLineupPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Search;
}) {
  const { matchId } = await params;
  const { team: teamParam } = await searchParams;
  const user = await getCurrentUser();

  if (!user) {
    return (
      <>
        <PageHeader title="선발 명단" />
        <Alert kind="info">
          <Link href="/login" className="underline">로그인</Link> 후 이용하세요.
        </Alert>
      </>
    );
  }

  const supabase = await createSupabaseServerClient();

  const { data: myTeamIds } = await supabase.rpc('my_coached_teams');
  const coached: string[] = Array.isArray(myTeamIds) ? myTeamIds : [];

  const { data: match } = await supabase
    .from('matches')
    .select('id, match_date, team_a_id, team_b_id, is_confirmed')
    .eq('id', matchId)
    .maybeSingle();

  if (!match) {
    return (
      <>
        <PageHeader title="선발 명단" />
        <Alert kind="error">경기를 찾을 수 없습니다.</Alert>
      </>
    );
  }

  // 내가 맡은 팀 중 이 경기에 나가는 팀.
  const mine = [match.team_a_id, match.team_b_id].filter(
    (id): id is string => Boolean(id) && coached.includes(id),
  );
  const teamId = teamParam && mine.includes(teamParam) ? teamParam : mine[0];

  if (!teamId) {
    return (
      <>
        <PageHeader title="선발 명단" />
        <Alert kind="info">
          이 경기에 출전하는 팀 중 맡고 계신 팀이 없습니다.{' '}
          <Link href="/coach" className="underline">내 팀</Link>으로 돌아가세요.
        </Alert>
      </>
    );
  }

  const [{ data: teamRow }, { data: playerRows }, { data: lineupRow }] = await Promise.all([
    supabase.from('teams').select('id, name').eq('id', teamId).maybeSingle(),
    supabase
      .from('players')
      .select('id, name, student_no, number, position')
      .eq('team_id', teamId)
      .eq('status', 'approved')
      .order('name'),
    supabase
      .from('lineups')
      .select('id, formation, locked_at')
      .eq('match_id', matchId)
      .eq('team_id', teamId)
      .maybeSingle(),
  ]);

  const players = (playerRows as LineupPlayer[] | null) ?? [];

  let initial: Record<
    string,
    { jersey_number: number; position: string | null; is_starter: boolean }
  > = {};
  if (lineupRow?.id) {
    const { data: entryRows } = await supabase
      .from('lineup_entries')
      .select('player_id, jersey_number, position, is_starter')
      .eq('lineup_id', lineupRow.id);
    initial = Object.fromEntries(
      (entryRows ?? []).map((e) => [
        e.player_id as string,
        {
          jersey_number: e.jersey_number as number,
          position: (e.position as string | null) ?? null,
          is_starter: e.is_starter as boolean,
        },
      ]),
    );
  }

  return (
    <>
      <PageHeader
        title={`선발 명단 · ${teamRow?.name ?? ''}`}
        description={match.match_date ? `${match.match_date} 경기` : '날짜 미정 경기'}
      />

      {mine.length > 1 ? (
        <div className="mb-4 flex gap-2">
          {mine.map((id) => (
            <Link
              key={id}
              href={`/coach/lineup/${matchId}?team=${id}`}
              className={id === teamId ? 'btn-primary' : 'btn-secondary'}
            >
              {id === match.team_a_id ? 'A팀' : 'B팀'}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="mb-4">
        <Alert kind="info">
          여기서 정한 <strong>등번호</strong>가 경기 기록과 영상 분석에 쓰입니다. 선수가 실제로
          단 번호와 같게 적어 주세요.
        </Alert>
      </div>

      <Card title={`${teamRow?.name ?? ''} 선수 ${players.length}명`}>
        {players.length === 0 ? (
          <EmptyState>승인된 선수가 없습니다. 관리자에게 선수 등록을 요청하세요.</EmptyState>
        ) : (
          <LineupForm
            players={players}
            initial={initial}
            initialFormation={lineupRow?.formation ?? ''}
            matchId={matchId}
            teamId={teamId}
            locked={Boolean(lineupRow?.locked_at)}
            action={submitLineup}
          />
        )}
      </Card>
    </>
  );
}
