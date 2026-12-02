'use client';

import { useActionState, useMemo, useState } from 'react';
import { Alert } from './ui';
import { SubmitButton } from './submit-button';
import type { ActionState } from '@/lib/action-result';
import { duplicateJerseyNumbers, lineupProblems } from '@/lib/lineup';

export type LineupPlayer = {
  id: string;
  name: string;
  student_no: string | null;
  /** 시즌 기본 번호. 경기 등번호의 초기값으로 쓴다. */
  number: string | null;
  position: string | null;
};

export type LineupEntryValue = {
  player_id: string;
  jersey_number: string;
  position: string;
  is_starter: boolean;
  selected: boolean;
};

const POSITIONS = ['GK', 'DF', 'MF', 'FW'] as const;

/**
 * 선발 명단 입력.
 *
 * 팀 선수를 모두 줄로 보여 주고, 출전하는 선수만 고른다. 등번호를 여기서
 * 정하는 것이 이 화면의 핵심이다. 영상에서 번호를 읽어 학생을 찾으려면
 * 경기마다 누가 몇 번을 달았는지가 남아 있어야 한다.
 */
export function LineupForm({
  players,
  initial,
  initialFormation,
  matchId,
  teamId,
  locked,
  action,
}: {
  players: LineupPlayer[];
  initial: Record<string, { jersey_number: number; position: string | null; is_starter: boolean }>;
  initialFormation: string;
  matchId: string;
  teamId: string;
  locked: boolean;
  action: (formData: FormData) => Promise<ActionState>;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (_prev, formData) => action(formData),
    null,
  );

  const [rows, setRows] = useState<Record<string, LineupEntryValue>>(() => {
    const out: Record<string, LineupEntryValue> = {};
    for (const p of players) {
      const saved = initial[p.id];
      out[p.id] = {
        player_id: p.id,
        jersey_number: saved ? String(saved.jersey_number) : (p.number ?? ''),
        position: saved?.position ?? p.position ?? '',
        is_starter: saved ? saved.is_starter : true,
        selected: Boolean(saved),
      };
    }
    return out;
  });
  const [formation, setFormation] = useState(initialFormation);

  const update = (id: string, patch: Partial<LineupEntryValue>) =>
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const chosen = useMemo(() => Object.values(rows).filter((r) => r.selected), [rows]);
  const starters = chosen.filter((r) => r.is_starter);

  // 번호 중복은 저장할 때 DB 가 막지만, 입력 중에 미리 보여 주는 편이 낫다.
  const duplicateNumbers = useMemo(
    () => new Set(duplicateJerseyNumbers(chosen)),
    [chosen],
  );
  const problems = useMemo(() => lineupProblems(chosen, formation), [chosen, formation]);

  const payload = JSON.stringify(
    chosen.map((r) => ({
      player_id: r.player_id,
      jersey_number: Number(r.jersey_number),
      position: r.position || null,
      is_starter: r.is_starter,
    })),
  );

  return (
    <form action={formAction} className="space-y-4">
      <div aria-live="polite" className="empty:hidden">
        {state?.error ? <Alert kind="error">{state.error}</Alert> : null}
        {state?.success ? <Alert kind="success">{state.success}</Alert> : null}
      </div>

      {locked ? (
        <Alert kind="info">
          잠긴 명단입니다. 고치려면 관리자에게 잠금 해제를 요청하세요.
        </Alert>
      ) : null}

      <input type="hidden" name="match_id" value={matchId} />
      <input type="hidden" name="team_id" value={teamId} />
      <input type="hidden" name="entries" value={payload} />

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">포메이션</span>
          <input
            name="formation"
            value={formation}
            onChange={(e) => setFormation(e.target.value)}
            placeholder="2-3-1"
            className="input w-32"
            disabled={locked}
          />
        </label>
        <p className="text-muted pb-2 text-sm">
          골키퍼를 뺀 숫자로 적습니다. 7인제면 <code>2-3-1</code>, 11인제면 <code>4-4-2</code>.
          비워 두어도 됩니다.
        </p>
      </div>

      <div className="text-sm">
        출전 <strong>{chosen.length}</strong>명 · 선발 <strong>{starters.length}</strong>명 · 교체{' '}
        <strong>{chosen.length - starters.length}</strong>명
      </div>

      {problems.length > 0 ? (
        <Alert kind="error">
          <ul className="list-inside list-disc">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-16">출전</th>
              <th>선수</th>
              <th className="w-24">등번호</th>
              <th className="w-24">포지션</th>
              <th className="w-28">선발</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const row = rows[p.id];
              const dup = row.selected && duplicateNumbers.has(row.jersey_number);
              return (
                <tr key={p.id} className={row.selected ? '' : 'opacity-50'}>
                  <td>
                    <input
                      type="checkbox"
                      checked={row.selected}
                      disabled={locked}
                      onChange={(e) => update(p.id, { selected: e.target.checked })}
                      aria-label={`${p.name} 출전`}
                    />
                  </td>
                  <td className="font-medium">
                    {p.name}
                    {p.student_no ? <span className="text-muted ml-2 text-xs">{p.student_no}</span> : null}
                  </td>
                  <td>
                    <input
                      value={row.jersey_number}
                      disabled={locked || !row.selected}
                      onChange={(e) => update(p.id, { jersey_number: e.target.value.replace(/[^0-9]/g, '') })}
                      inputMode="numeric"
                      className={`input !py-1 w-16 ${dup ? '!border-red-500' : ''}`}
                      aria-label={`${p.name} 등번호`}
                      aria-invalid={dup}
                    />
                  </td>
                  <td>
                    <select
                      value={row.position}
                      disabled={locked || !row.selected}
                      onChange={(e) => update(p.id, { position: e.target.value })}
                      className="input !py-1 !text-xs"
                      aria-label={`${p.name} 포지션`}
                    >
                      <option value="">미지정</option>
                      {POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={row.is_starter}
                        disabled={locked || !row.selected}
                        onChange={(e) => update(p.id, { is_starter: e.target.checked })}
                      />
                      {row.is_starter ? '선발' : '교체'}
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SubmitButton pendingLabel="제출 중…">
        {locked ? '잠겨 있음' : '명단 제출'}
      </SubmitButton>
    </form>
  );
}
