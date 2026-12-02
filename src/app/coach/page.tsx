import Link from 'next/link';
import { createSupabaseServerClient, getCurrentUser } from '@/lib/supabase/server';
import { Alert, Card, EmptyState, PageHeader } from '@/components/ui';

export const metadata = { title: '내 팀' };
export const dynamic = 'force-dynamic';

type MatchRow = {
  id: string;
  match_date: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  is_confirmed: boolean;
};

export default async function CoachPage() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <>
        <PageHeader title="내 팀" />
        <Alert kind="info">
          <Link href="/login" className="underline">로그인</Link> 후 이용하세요.
        </Alert>
      </>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: myTeamIds } = await supabase.rpc('my_coached_teams');
  const coached: string[] = Array.isArray(myTeamIds) ? myTeamIds : [];

  if (coached.length === 0) {
    return (
      <>
        <PageHeader title="내 팀" />
        <Alert kind="info">
          맡고 계신 팀이 없습니다. 관리자가 감독으로 임명하면 여기에 나타납니다.
        </Alert>
      </>
    );
  }

  const [{ data: teamRows }, { data: matchRows }, { data: lineupRows }] = await Promise.all([
    supabase.from('teams').select('id, name').in('id', coached),
    supabase
      .from('matches')
      .select('id, match_date, team_a_id, team_b_id, is_confirmed')
      .or(coached.map((id) => `team_a_id.eq.${id},team_b_id.eq.${id}`).join(','))
      .order('match_date', { nullsFirst: false }),
    supabase.from('lineups').select('match_id, team_id, locked_at'),
  ]);

  const teams = (teamRows as { id: string; name: string }[] | null) ?? [];
  const matches = (matchRows as MatchRow[] | null) ?? [];
  const lineups = (lineupRows as { match_id: string; team_id: string; locked_at: string | null }[] | null) ?? [];

  const teamName = (id: string | null) =>
    id ? (teams.find((t) => t.id === id)?.name ?? '상대팀') : '미정';

  return (
    <>
      <PageHeader title="내 팀" description="맡은 팀의 경기마다 선발 명단과 등번호를 제출합니다." />

      {teams.map((team) => {
        const theirs = matches.filter(
          (m) => m.team_a_id === team.id || m.team_b_id === team.id,
        );
        return (
          <Card key={team.id} title={team.name} className="mb-5">
            {theirs.length === 0 ? (
              <EmptyState>예정된 경기가 없습니다.</EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="w-32">날짜</th>
                      <th>상대</th>
                      <th className="w-28">명단</th>
                      <th className="w-28" />
                    </tr>
                  </thead>
                  <tbody>
                    {theirs.map((m) => {
                      const other = m.team_a_id === team.id ? m.team_b_id : m.team_a_id;
                      const line = lineups.find(
                        (l) => l.match_id === m.id && l.team_id === team.id,
                      );
                      return (
                        <tr key={m.id}>
                          <td>{m.match_date ?? '미정'}</td>
                          <td className="font-medium">{teamName(other)}</td>
                          <td className="text-sm">
                            {line ? (line.locked_at ? '제출(잠김)' : '제출됨') : '미제출'}
                          </td>
                          <td className="text-right">
                            <Link
                              href={`/coach/lineup/${m.id}?team=${team.id}`}
                              className="btn-secondary !px-2.5 !py-1 !text-xs"
                            >
                              {line ? '수정' : '작성'}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}
