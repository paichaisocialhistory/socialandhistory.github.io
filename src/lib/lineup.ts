/**
 * 선발 명단 검사.
 *
 * DB 의 submit_lineup 과 같은 규칙을 화면에서도 쓴다. 저장을 눌러야 알게
 * 되는 대신, 입력하는 동안 알려 주기 위한 것이다. 실제 차단은 DB 가 한다.
 */

export type LineupRow = {
  player_id: string;
  jersey_number: string;
  position: string;
  is_starter: boolean;
};

/**
 * 포메이션 문자열이 뜻하는 선발 인원. 골키퍼를 더한 수다.
 * 비어 있으면 null, 형식이 틀리면 'bad'.
 */
export function formationStarters(formation: string): number | null | 'bad' {
  const trimmed = formation.trim();
  if (!trimmed) return null;
  if (!/^[0-9]+(-[0-9]+)*$/.test(trimmed)) return 'bad';
  return trimmed.split('-').reduce((sum, part) => sum + Number(part), 0) + 1;
}

export function duplicateJerseyNumbers(rows: LineupRow[]): string[] {
  const count = new Map<string, number>();
  for (const row of rows) {
    if (!row.jersey_number) continue;
    count.set(row.jersey_number, (count.get(row.jersey_number) ?? 0) + 1);
  }
  return [...count.entries()].filter(([, n]) => n > 1).map(([value]) => value);
}

function validNumber(value: string): boolean {
  if (!/^[0-9]+$/.test(value)) return false;
  const n = Number(value);
  return n >= 1 && n <= 99;
}

/** 사람이 읽을 문제 목록. 비어 있으면 제출할 수 있다. */
export function lineupProblems(rows: LineupRow[], formation: string): string[] {
  const problems: string[] = [];

  if (rows.length === 0) {
    problems.push('출전 선수를 한 명 이상 고르세요.');
    return problems;
  }

  const starters = rows.filter((r) => r.is_starter);
  if (starters.length === 0) problems.push('선발 선수가 없습니다.');

  const duplicates = duplicateJerseyNumbers(rows);
  if (duplicates.length > 0) {
    problems.push(`등번호가 겹칩니다: ${duplicates.join(', ')}번`);
  }

  if (rows.some((r) => !validNumber(r.jersey_number))) {
    problems.push('등번호는 1~99 사이 숫자여야 합니다.');
  }

  const want = formationStarters(formation);
  if (want === 'bad') {
    problems.push('포메이션은 2-3-1 처럼 숫자와 붙임표로만 적습니다.');
  } else if (want !== null && want !== starters.length) {
    problems.push(
      `포메이션 ${formation.trim()}은 선발 ${want}명인데 ${starters.length}명을 골랐습니다.`,
    );
  }

  const keepers = starters.filter((r) => r.position === 'GK');
  if (keepers.length > 1) problems.push(`선발 골키퍼가 ${keepers.length}명입니다. 한 명이어야 합니다.`);

  return problems;
}
