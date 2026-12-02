import { describe, expect, it } from 'vitest';
import { duplicateJerseyNumbers, formationStarters, lineupProblems, type LineupRow } from './lineup';

const row = (over: Partial<LineupRow> = {}): LineupRow => ({
  player_id: Math.random().toString(36).slice(2),
  jersey_number: '7',
  position: 'MF',
  is_starter: true,
  ...over,
});

/** 2-3-1 포메이션에 맞는 선발 7명(골키퍼 1명 포함). */
function sevenASide(): LineupRow[] {
  return [
    row({ jersey_number: '1', position: 'GK' }),
    row({ jersey_number: '2', position: 'DF' }),
    row({ jersey_number: '3', position: 'DF' }),
    row({ jersey_number: '4', position: 'MF' }),
    row({ jersey_number: '5', position: 'MF' }),
    row({ jersey_number: '6', position: 'MF' }),
    row({ jersey_number: '7', position: 'FW' }),
  ];
}

describe('포메이션 해석', () => {
  it('골키퍼를 더한 선발 인원을 센다', () => {
    expect(formationStarters('2-3-1')).toBe(7);
    expect(formationStarters('4-4-2')).toBe(11);
    expect(formationStarters('3-2-1')).toBe(7);
  });

  it('비어 있으면 검사하지 않는다', () => {
    expect(formationStarters('')).toBeNull();
    expect(formationStarters('   ')).toBeNull();
  });

  it('형식이 틀리면 bad', () => {
    expect(formationStarters('넷-넷-둘')).toBe('bad');
    expect(formationStarters('4-4-2-')).toBe('bad');
    expect(formationStarters('4 4 2')).toBe('bad');
  });
});

describe('등번호 중복', () => {
  it('겹치는 번호만 집어낸다', () => {
    const rows = [row({ jersey_number: '7' }), row({ jersey_number: '7' }), row({ jersey_number: '9' })];
    expect(duplicateJerseyNumbers(rows)).toEqual(['7']);
  });

  it('비어 있는 번호는 중복으로 세지 않는다', () => {
    const rows = [row({ jersey_number: '' }), row({ jersey_number: '' })];
    expect(duplicateJerseyNumbers(rows)).toEqual([]);
  });
});

describe('명단 검사', () => {
  it('7인제 정상 명단은 문제가 없다', () => {
    expect(lineupProblems(sevenASide(), '2-3-1')).toEqual([]);
  });

  it('포메이션을 비워 두면 인원을 따지지 않는다', () => {
    expect(lineupProblems(sevenASide(), '')).toEqual([]);
  });

  it('아무도 고르지 않으면 그것만 알려 준다', () => {
    expect(lineupProblems([], '2-3-1')).toEqual(['출전 선수를 한 명 이상 고르세요.']);
  });

  it('포메이션과 선발 수가 어긋나면 알려 준다', () => {
    const problems = lineupProblems(sevenASide(), '4-4-2');
    expect(problems.some((p) => p.includes('11명인데 7명'))).toBe(true);
  });

  it('교체 선수는 포메이션 인원에 넣지 않는다', () => {
    const rows = [...sevenASide(), row({ jersey_number: '8', is_starter: false })];
    expect(lineupProblems(rows, '2-3-1')).toEqual([]);
  });

  it('선발 골키퍼가 둘이면 알려 준다', () => {
    const rows = sevenASide();
    rows[1] = { ...rows[1], position: 'GK' };
    expect(lineupProblems(rows, '2-3-1').some((p) => p.includes('골키퍼가 2명'))).toBe(true);
  });

  it('골키퍼가 교체면 선발 골키퍼로 세지 않는다', () => {
    const rows = sevenASide();
    rows.push(row({ jersey_number: '12', position: 'GK', is_starter: false }));
    expect(lineupProblems(rows, '2-3-1').some((p) => p.includes('골키퍼'))).toBe(false);
  });

  it('번호가 범위를 벗어나면 알려 준다', () => {
    const rows = sevenASide();
    rows[0] = { ...rows[0], jersey_number: '0' };
    expect(lineupProblems(rows, '2-3-1').some((p) => p.includes('1~99'))).toBe(true);
    rows[0] = { ...rows[0], jersey_number: '100' };
    expect(lineupProblems(rows, '2-3-1').some((p) => p.includes('1~99'))).toBe(true);
  });

  it('선발이 한 명도 없으면 알려 준다', () => {
    const rows = sevenASide().map((r) => ({ ...r, is_starter: false }));
    expect(lineupProblems(rows, '').some((p) => p.includes('선발 선수가 없습니다'))).toBe(true);
  });
});
