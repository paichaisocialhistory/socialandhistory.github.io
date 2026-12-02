import Link from 'next/link';
import {
  createSupabaseServerClient,
  currentRole,
  getCurrentUser,
  isAdmin,
} from '@/lib/supabase/server';
import { Alert, Card, EmptyState, PageHeader } from '@/components/ui';
import { ActionForm } from '@/components/action-form';
import { SubmitButton } from '@/components/submit-button';
import { ROLES, ROLE_DESCRIPTION, ROLE_LABEL, assignableRoles, type Role } from '@/lib/roles';
import { assignCoach, changeRole, removeCoach } from './actions';

export const metadata = { title: '역할 관리' };
export const dynamic = 'force-dynamic';

type ProfileRow = {
  user_id: string;
  email: string | null;
  role: Role;
};

type TeamRow = { id: string; name: string };
type CoachRow = { team_id: string; user_id: string };

export default async function AdminRolesPage() {
  const user = await getCurrentUser();
  const admin = await isAdmin();

  if (!user || !admin) {
    return (
      <>
        <PageHeader title="역할 관리" />
        <Alert kind="info">
          관리자 전용 화면입니다.{' '}
          <Link href="/admin/login" className="underline">
            관리자 로그인
          </Link>{' '}
          후 이용하세요.
        </Alert>
      </>
    );
  }

  const myRole = await currentRole();
  const canGive = assignableRoles(myRole);

  const supabase = await createSupabaseServerClient();
  const [{ data: profileRows }, { data: teamRows }, { data: coachRows }] = await Promise.all([
    supabase.from('profiles').select('user_id, email, role').order('role').order('email'),
    supabase.from('teams').select('id, name').order('name'),
    supabase.from('team_coaches').select('team_id, user_id'),
  ]);

  const profiles = (profileRows as ProfileRow[] | null) ?? [];
  const teams = (teamRows as TeamRow[] | null) ?? [];
  const coaches = (coachRows as CoachRow[] | null) ?? [];

  const nameOf = (userId: string) =>
    profiles.find((p) => p.user_id === userId)?.email ?? '(이메일 없음)';

  return (
    <>
      <PageHeader
        title="역할 관리"
        description={`현재 내 역할: ${ROLE_LABEL[myRole]}`}
      />

      {myRole === 'admin' ? (
        <div className="mb-5">
          <Alert kind="info">
            관리자와 최종관리자를 임명하는 것은 <strong>최종관리자만</strong> 할 수 있습니다.
            목록에 학생·기록관·감독만 보이는 것은 그 때문입니다.
          </Alert>
        </div>
      ) : null}

      <Card title="역할이 하는 일" className="mb-5">
        <dl className="space-y-2 text-sm">
          {ROLES.map((role) => (
            <div key={role} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="w-28 shrink-0 font-medium">{ROLE_LABEL[role]}</dt>
              <dd className="text-muted">{ROLE_DESCRIPTION[role]}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title={`계정 ${profiles.length}개`} className="mb-5">
        {profiles.length === 0 ? (
          <EmptyState>계정이 없습니다. 본인이 먼저 로그인해야 목록에 나타납니다.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>이메일</th>
                  <th className="w-28">현재 역할</th>
                  <th className="w-64">바꾸기</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((profile) => {
                  const options = canGive.filter((r) => r !== profile.role);
                  return (
                    <tr key={profile.user_id}>
                      <td className="font-medium">{profile.email ?? '(이메일 없음)'}</td>
                      <td>{ROLE_LABEL[profile.role]}</td>
                      <td>
                        {options.length === 0 ? (
                          <span className="text-muted text-xs">바꿀 수 있는 역할이 없습니다</span>
                        ) : (
                          <ActionForm action={changeRole}>
                            <div className="flex items-center gap-2">
                              <input type="hidden" name="user_id" value={profile.user_id} />
                              <select name="role" className="input !py-1 !text-xs" defaultValue={options[0]}>
                                {options.map((role) => (
                                  <option key={role} value={role}>
                                    {ROLE_LABEL[role]}
                                  </option>
                                ))}
                              </select>
                              <SubmitButton
                                className="btn-secondary !px-2.5 !py-1 !text-xs"
                                pendingLabel="변경 중…"
                              >
                                변경
                              </SubmitButton>
                            </div>
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="팀별 감독"
        description="감독은 맡은 팀의 선발 명단과 포메이션, 등번호를 제출합니다. 학생도 맡을 수 있습니다."
      >
        {teams.length === 0 ? (
          <EmptyState>팀이 없습니다. 먼저 팀을 만드세요.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {teams.map((team) => {
              const mine = coaches.filter((c) => c.team_id === team.id);
              return (
                <li key={team.id} className="py-3">
                  <div className="mb-2 font-medium">{team.name}</div>

                  {mine.length === 0 ? (
                    <p className="text-muted mb-2 text-sm">감독이 없습니다.</p>
                  ) : (
                    <ul className="mb-2 space-y-1">
                      {mine.map((coach) => (
                        <li key={coach.user_id} className="flex items-center gap-2 text-sm">
                          <span>{nameOf(coach.user_id)}</span>
                          <ActionForm action={removeCoach}>
                            <input type="hidden" name="team_id" value={team.id} />
                            <input type="hidden" name="user_id" value={coach.user_id} />
                            <SubmitButton
                              className="btn-secondary !px-2 !py-0.5 !text-xs"
                              pendingLabel="해임 중…"
                            >
                              해임
                            </SubmitButton>
                          </ActionForm>
                        </li>
                      ))}
                    </ul>
                  )}

                  <ActionForm action={assignCoach}>
                    <div className="flex items-center gap-2">
                      <input type="hidden" name="team_id" value={team.id} />
                      <select name="user_id" className="input !py-1 !text-xs" defaultValue="">
                        <option value="" disabled>
                          계정 선택
                        </option>
                        {profiles
                          .filter((p) => !mine.some((c) => c.user_id === p.user_id))
                          .map((p) => (
                            <option key={p.user_id} value={p.user_id}>
                              {p.email ?? p.user_id.slice(0, 8)} · {ROLE_LABEL[p.role]}
                            </option>
                          ))}
                      </select>
                      <SubmitButton
                        className="btn-secondary !px-2.5 !py-1 !text-xs"
                        pendingLabel="임명 중…"
                      >
                        감독으로 임명
                      </SubmitButton>
                    </div>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
