/**
 * 역할 다섯 단계.
 *
 * DB 쪽 규칙(set_profile_role)과 같은 내용을 화면에서도 쓴다. 화면은 줄 수
 * 없는 역할을 아예 보여주지 않기 위한 것이고, 실제 차단은 DB 가 한다.
 * 둘이 어긋나면 화면에는 뜨는데 저장이 거부되는 혼란이 생기므로, 이 파일의
 * 규칙은 마이그레이션의 규칙과 같아야 한다.
 */

export const ROLES = ['student', 'scout', 'coach', 'admin', 'owner'] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  student: '일반 학생',
  scout: '학생 기록관',
  coach: '반별 감독',
  admin: '관리자',
  owner: '최종관리자',
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  student: '명단·일정·순위를 보고, 내 정보에서 내 능력치와 기록을 봅니다.',
  scout: '근거 영상을 붙여 능력치 수정을 제안하고, 경기 영상 등록과 MVP 제안을 합니다.',
  coach: '맡은 팀의 선발 명단과 포메이션, 등번호를 제출합니다.',
  admin: '제안을 승인하고 경기 결과를 확정하며 계정을 발급합니다.',
  owner: '관리자를 임명하고, 되돌릴 수 없는 작업을 합니다.',
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * 내가 남에게 줄 수 있는 역할.
 *
 * 관리자는 학생·기록관·감독까지. 관리자와 최종관리자를 세우는 것은
 * 최종관리자만 할 수 있다. 막지 않으면 관리자가 스스로를 최종관리자로
 * 올려 권한 체계가 무의미해진다.
 */
export function assignableRoles(myRole: Role): Role[] {
  if (myRole === 'owner') return [...ROLES];
  if (myRole === 'admin') return ['student', 'scout', 'coach'];
  return [];
}

export function canAssign(myRole: Role, target: Role): boolean {
  return assignableRoles(myRole).includes(target);
}

/** 그 역할을 가진 사람이 관리 화면에 들어올 수 있는가. */
export function canOpenAdmin(myRole: Role): boolean {
  return myRole === 'admin' || myRole === 'owner';
}
