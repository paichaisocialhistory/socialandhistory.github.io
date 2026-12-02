import { describe, expect, it } from 'vitest';
import {
  ROLES,
  ROLE_LABEL,
  ROLE_DESCRIPTION,
  assignableRoles,
  canAssign,
  canOpenAdmin,
  isRole,
  type Role,
} from './roles';

describe('역할', () => {
  it('모든 역할에 이름과 설명이 있다', () => {
    for (const role of ROLES) {
      expect(ROLE_LABEL[role]).toBeTruthy();
      expect(ROLE_DESCRIPTION[role]).toBeTruthy();
    }
  });

  it('알 수 없는 값은 역할이 아니다', () => {
    expect(isRole('student')).toBe(true);
    expect(isRole('owner')).toBe(true);
    expect(isRole('staff')).toBe(false);   // 옛 값. 마이그레이션에서 admin 으로 옮겼다
    expect(isRole('superuser')).toBe(false);
    expect(isRole(null)).toBe(false);
  });

  it('관리자는 관리자·최종관리자를 임명할 수 없다', () => {
    expect(canAssign('admin', 'scout')).toBe(true);
    expect(canAssign('admin', 'coach')).toBe(true);
    expect(canAssign('admin', 'student')).toBe(true);
    expect(canAssign('admin', 'admin')).toBe(false);
    expect(canAssign('admin', 'owner')).toBe(false);
  });

  it('최종관리자는 모든 역할을 임명할 수 있다', () => {
    for (const role of ROLES) expect(canAssign('owner', role)).toBe(true);
  });

  it('기록관·감독·학생은 누구에게도 역할을 줄 수 없다', () => {
    for (const me of ['student', 'scout', 'coach'] as Role[]) {
      expect(assignableRoles(me)).toEqual([]);
      for (const target of ROLES) expect(canAssign(me, target)).toBe(false);
    }
  });

  it('관리 화면은 관리자 이상만 연다', () => {
    expect(canOpenAdmin('owner')).toBe(true);
    expect(canOpenAdmin('admin')).toBe(true);
    expect(canOpenAdmin('coach')).toBe(false);
    expect(canOpenAdmin('scout')).toBe(false);
    expect(canOpenAdmin('student')).toBe(false);
  });

  it('임명 가능 목록과 canAssign 이 어긋나지 않는다', () => {
    for (const me of ROLES) {
      for (const target of ROLES) {
        expect(canAssign(me, target)).toBe(assignableRoles(me).includes(target));
      }
    }
  });
});
