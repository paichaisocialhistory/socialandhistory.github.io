"""화면의 기준점을 클릭해서 경기장 좌표 변환(호모그래피)을 만든다.

영상 한 장면을 띄우고, 경기장에서 위치를 아는 지점을 눌러 준다.
누른 점과 실제 경기장 좌표(미터)를 짝지어 변환 행렬을 구한다.

경기장 네 코너가 화면에 다 안 들어와도 된다. 위치를 아는 점 4개 이상이면
되므로, 페널티박스 모서리나 하프라인 끝처럼 보이는 지점을 쓰면 된다.

    python calibrate.py match1.mov --length 100 --width 64

좌표계: 경기장 왼쪽 위 코너가 (0, 0), x 는 길이 방향, y 는 폭 방향, 단위는 미터.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def landmark_table(
    length: float,
    width: float,
    box_depth: float = 16.5,
    box_width: float = 40.32,
    goal_depth: float = 5.5,
    goal_width: float = 18.32,
    penalty_dist: float = 11.0,
    rotate180: bool = False,
) -> list[tuple[str, tuple[float, float]]]:
    """클릭할 수 있는 기준점 목록. 이름과 경기장 좌표(미터)의 짝.

    코너와 하프라인 끝은 경기장 길이·폭만 알면 되므로 가장 믿을 만하다.
    페널티박스 치수는 정규 규격을 기본값으로 두었다. 학교 운동장이 규격과
    다르면 인자로 바꿔야 한다.
    """
    cy = width / 2
    half_box, half_goal = box_width / 2, goal_width / 2
    table = [
        # 길이·폭만으로 정해지는 점 (가장 안전)
        ("왼쪽 위 코너", (0.0, 0.0)),
        ("오른쪽 위 코너", (length, 0.0)),
        ("오른쪽 아래 코너", (length, width)),
        ("왼쪽 아래 코너", (0.0, width)),
        ("하프라인 위쪽 끝", (length / 2, 0.0)),
        ("하프라인 아래쪽 끝", (length / 2, width)),
        ("센터 서클 중심", (length / 2, cy)),
        # 페널티박스 (왼쪽 골문)
        ("왼쪽 페널티박스 위-골라인", (0.0, cy - half_box)),
        ("왼쪽 페널티박스 위-바깥", (box_depth, cy - half_box)),
        ("왼쪽 페널티박스 아래-바깥", (box_depth, cy + half_box)),
        ("왼쪽 페널티박스 아래-골라인", (0.0, cy + half_box)),
        ("왼쪽 페널티 마크", (penalty_dist, cy)),
        # 골 에어리어 (왼쪽)
        ("왼쪽 골에어리어 위-바깥", (goal_depth, cy - half_goal)),
        ("왼쪽 골에어리어 아래-바깥", (goal_depth, cy + half_goal)),
        # 페널티박스 (오른쪽 골문)
        ("오른쪽 페널티박스 위-골라인", (length, cy - half_box)),
        ("오른쪽 페널티박스 위-바깥", (length - box_depth, cy - half_box)),
        ("오른쪽 페널티박스 아래-바깥", (length - box_depth, cy + half_box)),
        ("오른쪽 페널티박스 아래-골라인", (length, cy + half_box)),
        ("오른쪽 페널티 마크", (length - penalty_dist, cy)),
        ("오른쪽 골에어리어 위-바깥", (length - goal_depth, cy - half_goal)),
        ("오른쪽 골에어리어 아래-바깥", (length - goal_depth, cy + half_goal)),
    ]
    if rotate180:
        # 반대편에서 찍은 카메라용. 화면에서 "왼쪽 위"로 보이는 코너는 경기장
        # 좌표로는 반대쪽 코너다. 두 카메라가 같은 좌표계를 쓰게 하려면 여기서
        # 뒤집어 줘야 한다. 이름은 그대로 두어, 보이는 대로 찍으면 된다.
        table = [(name, (length - x, width - y)) for name, (x, y) in table]
    return table


# 경기장 길이·폭에만 비례하는 기준점. 이것만 쓰면 나중에 실측 크기를 알았을 때
# 다시 클릭하지 않고 숫자만 고쳐 쓸 수 있다. 페널티박스는 16.5 m 처럼 절대
# 거리로 정해지므로 크기를 바꾸면 위치가 비례해서 움직이지 않는다.
PROPORTIONAL = {
    "왼쪽 위 코너", "오른쪽 위 코너", "오른쪽 아래 코너", "왼쪽 아래 코너",
    "하프라인 위쪽 끝", "하프라인 아래쪽 끝", "센터 서클 중심",
}


def solve(picked: list[dict]) -> tuple[np.ndarray, dict]:
    """클릭한 점들로 호모그래피를 구하고, 되돌려 맞춰 오차를 센다.

    점이 5개 이상이면 최소제곱으로 맞추고 각 점의 오차를 알려 준다.
    오차는 보정이 얼마나 정확한지 보여주는 유일한 단서다. 4개만 쓰면
    수식이 딱 맞아떨어져 오차가 항상 0 으로 나오므로 검증이 안 된다.
    """
    src = np.float32([p["image"] for p in picked])
    dst = np.float32([p["pitch"] for p in picked])
    if len(picked) == 4:
        homography = cv2.getPerspectiveTransform(src, dst)
    else:
        homography, _ = cv2.findHomography(src, dst, method=0)
    if homography is None:
        raise ValueError("변환 행렬을 구하지 못했습니다. 점이 한 줄로 늘어섰거나 겹쳤습니다.")

    back = cv2.perspectiveTransform(src.reshape(-1, 1, 2), homography).reshape(-1, 2)
    errors = np.linalg.norm(back - dst, axis=1)
    report = {
        "per_point_m": [round(float(e), 3) for e in errors],
        "mean_m": round(float(errors.mean()), 3),
        "max_m": round(float(errors.max()), 3),
        "checkable": len(picked) >= 5,
    }
    return homography, report


def draw_panel(frame, picked, target_name, scale):
    """현재 상태를 화면에 겹쳐 그린다."""
    view = cv2.resize(frame, None, fx=scale, fy=scale) if scale != 1.0 else frame.copy()
    for i, p in enumerate(picked):
        x, y = int(p["image"][0] * scale), int(p["image"][1] * scale)
        cv2.drawMarker(view, (x, y), (0, 255, 0), cv2.MARKER_CROSS, 18, 2)
        cv2.putText(view, str(i + 1), (x + 8, y - 8),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
    bar = np.zeros((70, view.shape[1], 3), dtype=np.uint8)
    cv2.putText(bar, f"[{len(picked) + 1}] {target_name}", (10, 26),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    cv2.putText(bar, "click=set  s=skip  u=undo  f=finish(>=4)  q=quit",
                (10, 54), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (180, 180, 180), 1)
    return np.vstack([bar, view])


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("video", type=Path)
    p.add_argument("--out", type=Path, default=Path("calibration.json"))
    p.add_argument("--frame", type=int, default=0, help="사용할 프레임 번호")
    p.add_argument("--length", type=float, default=105.0, help="경기장 길이(m)")
    p.add_argument("--width", type=float, default=68.0, help="경기장 폭(m)")
    p.add_argument("--box-depth", type=float, default=16.5)
    p.add_argument("--box-width", type=float, default=40.32)
    p.add_argument("--scale", type=float, default=0.0,
                   help="표시 배율. 0 이면 화면에 맞게 자동")
    p.add_argument("--rotate180", action="store_true",
                   help="경기장 반대편에서 찍은 카메라. 두 카메라가 같은 좌표계를 쓰도록 뒤집는다")
    p.add_argument("--list", action="store_true", help="기준점 목록만 출력하고 끝")
    args = p.parse_args()

    table = landmark_table(args.length, args.width,
                           box_depth=args.box_depth, box_width=args.box_width,
                           rotate180=args.rotate180)
    if args.list:
        print(f"경기장 {args.length} x {args.width} m 기준 기준점 목록:")
        for name, (x, y) in table:
            print(f"  {name:28s} ({x:6.2f}, {y:6.2f})")
        return

    cap = cv2.VideoCapture(str(args.video))
    if not cap.isOpened():
        raise SystemExit(f"영상을 열 수 없습니다: {args.video}")
    if args.frame:
        cap.set(cv2.CAP_PROP_POS_FRAMES, args.frame)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise SystemExit(f"{args.frame}번 프레임을 읽을 수 없습니다.")

    h, w = frame.shape[:2]
    scale = args.scale if args.scale > 0 else min(1.0, 1500 / w)
    print(f"영상 {w}x{h}, 표시 배율 {scale:.2f}")
    print(f"경기장 {args.length} x {args.width} m 로 계산합니다."
          + ("  [반대편 카메라: 좌표를 뒤집습니다]" if args.rotate180 else ""))
    print("화면에 보이는 기준점만 클릭하고, 안 보이면 s 로 넘기세요. 4개 이상 필요합니다.\n")

    picked: list[dict] = []
    state = {"index": 0, "click": None}

    def on_mouse(event, x, y, flags, _):
        if event == cv2.EVENT_LBUTTONDOWN:
            state["click"] = (x / scale, (y - 70) / scale)   # 상단 안내바 높이만큼 뺀다

    window = "calibrate"
    cv2.namedWindow(window, cv2.WINDOW_AUTOSIZE)
    cv2.setMouseCallback(window, on_mouse)

    while state["index"] < len(table) and len(picked) < len(table):
        name, pitch_xy = table[state["index"]]
        cv2.imshow(window, draw_panel(frame, picked, name, scale))
        key = cv2.waitKey(30) & 0xFF

        if state["click"] is not None:
            x, y = state["click"]
            state["click"] = None
            if 0 <= y < h:
                picked.append({"name": name, "image": [round(x, 1), round(y, 1)],
                               "pitch": list(pitch_xy)})
                print(f"  {len(picked)}. {name} <- 화면 ({x:.0f}, {y:.0f})")
                state["index"] += 1
        elif key == ord("s"):
            state["index"] += 1
        elif key == ord("u") and picked:
            gone = picked.pop()
            state["index"] = max(0, state["index"] - 1)
            print(f"  취소: {gone['name']}")
        elif key == ord("f"):
            break
        elif key in (ord("q"), 27):
            cv2.destroyAllWindows()
            raise SystemExit("취소했습니다. 저장하지 않습니다.")

    cv2.destroyAllWindows()

    if len(picked) < 4:
        raise SystemExit(f"점이 {len(picked)}개뿐입니다. 4개 이상 필요합니다.")

    homography, report = solve(picked)

    print(f"\n점 {len(picked)}개로 변환을 만들었습니다.")
    if report["checkable"]:
        print(f"되돌림 오차: 평균 {report['mean_m']:.2f} m, 최대 {report['max_m']:.2f} m")
        if report["max_m"] > 2.0:
            print("  [주의] 2 m 를 넘는 점이 있습니다. 클릭이 빗나갔거나 경기장 치수가")
            print("         실제와 다를 수 있습니다. 어느 점인지 확인하세요:")
            for pt, err in zip(picked, report["per_point_m"]):
                flag = "  <-- 의심" if err > 2.0 else ""
                print(f"         {pt['name']:28s} {err:.2f} m{flag}")
        else:
            print("  쓸 만합니다.")
    else:
        print("점이 4개라서 오차를 확인할 수 없습니다. 수식이 항상 딱 맞아떨어지기")
        print("때문입니다. 한 점이라도 더 찍으면 보정이 맞는지 검증할 수 있습니다.")

    args.out.write_text(json.dumps({
        "video": str(args.video),
        "frame": args.frame,
        "image_size": [w, h],
        "pitch": {"length": args.length, "width": args.width},
        "rotate180": args.rotate180,
        "points": picked,
        "proportional_only": all(pt["name"] in PROPORTIONAL for pt in picked),
        "homography": homography.tolist(),
        "reprojection_error": report,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    if all(pt["name"] in PROPORTIONAL for pt in picked):
        print("\n모두 경기장 크기에 비례하는 점만 썼습니다. 나중에 운동장을 실측해")
        print("크기가 달랐더라도, 다시 클릭하지 않고 숫자만 고쳐 쓸 수 있습니다.")
    else:
        used = [pt["name"] for pt in picked if pt["name"] not in PROPORTIONAL]
        print(f"\n[참고] 페널티박스·골에어리어 점을 {len(used)}개 썼습니다.")
        print("       이 점들은 16.5 m 같은 절대 거리로 정해지므로, 경기장 크기를")
        print("       잘못 넣었다면 나중에 숫자만 고칠 수 없고 다시 찍어야 합니다.")

    print(f"\n저장: {args.out}")
    print(f"다음: python tactical_board.py --video {args.video} --calibration {args.out}")


if __name__ == "__main__":
    main()
