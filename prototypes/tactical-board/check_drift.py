"""촬영 중에 카메라가 움직였는지 검사한다.

보정은 "카메라가 이 자리에 이 각도로 있다"를 전제로 한다. 경기 도중 삼각대가
밀리거나 누가 건드리면, 그 뒤의 모든 좌표가 틀어진다. 그런데 영상만 봐서는
알아채기 어렵다. 선수가 움직이는 영상에서 배경이 조금 밀린 것은 눈에 띄지
않기 때문이다.

영상 곳곳에서 장면을 뽑아 첫 장면과 맞춰 보고, 어긋난 정도를 픽셀로 잰다.
선수는 화면의 일부라서 배경이 정렬을 지배한다.

    python check_drift.py match1.mov

경기마다 카메라 위치가 달라지는 것은 괜찮다. 경기마다 보정을 새로 하면 된다.
문제가 되는 것은 한 번의 녹화 안에서 움직이는 경우다.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np


def corner_shift(warp: np.ndarray, w: int, h: int) -> float:
    """정렬 행렬이 화면 네 귀퉁이를 얼마나 옮기는지. 회전까지 반영된다.

    이동량만 보면 회전으로 생긴 어긋남을 놓친다. 귀퉁이가 움직인 거리의
    최댓값이 실제 영향에 가깝다.
    """
    corners = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    full = np.vstack([warp, [0, 0, 1]]).astype(np.float32)
    moved = cv2.perspectiveTransform(corners.reshape(-1, 1, 2), full).reshape(-1, 2)
    return float(np.linalg.norm(moved - corners, axis=1).max())


def align(reference: np.ndarray, frame: np.ndarray, iterations: int = 200):
    """두 장면을 맞추는 변환(이동 + 회전)을 구한다.

    (변환, 정확도표시) 를 돌려준다. 실패하면 (None, None).

    먼저 위상 상관으로 이동량을 대강 잡고, 그 값에서 출발해 ECC 로 회전까지
    다듬는다. ECC 만 쓰면 제자리에서 출발하므로 조금만 크게 밀려도 수렴하지
    못하고 포기한다. 삼각대가 밀리는 것은 대부분 큰 이동이므로, 정작 잡아야
    할 경우를 놓치게 된다.
    """
    win = cv2.createHanningWindow(reference.shape[::-1], cv2.CV_32F)
    try:
        (dx, dy), _ = cv2.phaseCorrelate(reference.astype(np.float64),
                                         frame.astype(np.float64),
                                         win.astype(np.float64))
    except cv2.error:
        dx = dy = 0.0

    # phaseCorrelate 는 frame 을 reference 에 맞추는 이동을 준다.
    warp = np.float32([[1, 0, -dx], [0, 1, -dy]])
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, iterations, 1e-6)
    try:
        cv2.findTransformECC(reference, frame, warp, cv2.MOTION_EUCLIDEAN, criteria, None, 5)
        return warp, "정밀"
    except cv2.error:
        # 다듬기는 실패했지만 이동량은 구했다. 회전은 못 보지만 모르는 것보다 낫다.
        if abs(dx) > 0.01 or abs(dy) > 0.01:
            return np.float32([[1, 0, -dx], [0, 1, -dy]]), "이동만"
        return None, None


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("video", type=Path)
    p.add_argument("--samples", type=int, default=12, help="뽑아 볼 장면 수")
    p.add_argument("--warn", type=float, default=10.0,
                   help="이 픽셀 이상 어긋나면 경고(원본 해상도 기준)")
    p.add_argument("--work-width", type=int, default=640, help="비교할 때 줄일 가로 크기")
    args = p.parse_args()

    cap = cv2.VideoCapture(str(args.video))
    if not cap.isOpened():
        raise SystemExit(f"영상을 열 수 없습니다: {args.video}")
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if total < 2:
        raise SystemExit("프레임이 너무 적습니다.")

    picks = np.linspace(0, total - 1, max(2, args.samples)).astype(int)

    def grab(n):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(n))
        ok, frame = cap.read()
        if not ok:
            return None, None
        full_w = frame.shape[1]
        scale = args.work_width / full_w
        small = cv2.resize(frame, None, fx=scale, fy=scale)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
        return gray, 1.0 / scale

    reference, back = grab(picks[0])
    if reference is None:
        raise SystemExit("첫 장면을 읽을 수 없습니다.")
    h, w = reference.shape

    print(f"영상 {total}프레임 / {fps:.1f}fps ({total/fps/60:.1f}분), {len(picks)}곳 검사\n")

    worst, worst_at, failed = 0.0, 0, 0
    rows = []
    for n in picks[1:]:
        frame, _ = grab(n)
        if frame is None:
            continue
        warp, quality = align(reference, frame)
        if warp is None:
            failed += 1
            rows.append((n, None, None))
            continue
        shift = corner_shift(warp, w, h) * back      # 원본 해상도 픽셀로 환산
        rows.append((n, shift, quality))
        if shift > worst:
            worst, worst_at = shift, int(n)
    cap.release()

    for n, shift, quality in rows:
        when = f"{n/fps/60:5.1f}분"
        if shift is None:
            print(f"  {when}  비교 실패")
        else:
            flag = "  <-- 움직임" if shift > args.warn else ""
            note = "" if quality == "정밀" else "  (이동만, 회전 미반영)"
            print(f"  {when}  어긋남 {shift:6.1f} 픽셀{note}{flag}")

    print()
    if failed == len(rows):
        raise SystemExit(
            "모든 비교가 실패했습니다. 흔들렸는지 판정할 수 없습니다.\n"
            "이상 없다는 뜻이 아닙니다. --work-width 를 키워 다시 해 보세요.")
    print(f"최대 어긋남: {worst:.1f} 픽셀 ({worst_at/fps/60:.1f}분 지점)")

    if failed:
        # 실패를 '이상 없음'으로 넘기면 안 된다. 못 본 구간은 못 본 것이다.
        print(f"[판정 불가] {len(rows)}곳 중 {failed}곳을 비교하지 못했습니다.")
        print("            그 구간은 흔들렸는지 알 수 없습니다. 아래 결과는")
        print("            비교에 성공한 구간에 대해서만 유효합니다.")

    if worst <= args.warn:
        if not failed:
            print("카메라가 고정돼 있었습니다. 영상 전체에 보정 하나를 쓰면 됩니다.")
        else:
            print("비교된 구간에서는 흔들림이 없었습니다.")
    else:
        print(f"[주의] {args.warn:.0f}픽셀 기준을 넘었습니다. 촬영 중 카메라가 움직였습니다.")
        print("       보정 하나로 영상 전체를 처리하면 뒷부분 좌표가 틀어집니다.")
        print("       움직인 시점 앞뒤로 영상을 나누고, 각각 보정하세요:")
        print(f"         python calibrate.py {args.video.name} --frame 0 --out calib_앞.json")
        print(f"         python calibrate.py {args.video.name} --frame {worst_at} --out calib_뒤.json")


if __name__ == "__main__":
    main()
