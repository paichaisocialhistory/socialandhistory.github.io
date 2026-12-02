"""
전술판 변환: 카메라 화면 좌표 → 위에서 내려다본 경기장 좌표.

쓰는 기술은 호모그래피 하나다. 경기장은 평면이므로, 화면에서 경기장 네 모서리를
한 번만 찍어 주면 화면의 어떤 점이든 경기장 좌표(미터)로 바꿀 수 있다.
동작 인식도, 학습도 필요 없다.

입력: detections.json  (프레임별 선수 발 위치, 화면 픽셀 좌표)
출력: tactical.json    (프레임별 선수 위치, 경기장 미터 좌표)
      top_down.png     (전술판 그림)
      overlay.png      (원본 화면에 보정점을 표시한 그림)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

PITCH_L, PITCH_W = 105.0, 68.0

# 경기장 네 모서리를 화면에서 찍은 좌표.
# 운영에서는 교사가 화면을 네 번 클릭해 만든다. 카메라가 고정이면 한 번만 하면 된다.
DEFAULT_CALIBRATION = [
    [280.0, 180.0],   # 왼쪽 위  (자기 진영 왼쪽 코너)
    [1010.0, 180.0],  # 오른쪽 위
    [1255.0, 660.0],  # 오른쪽 아래
    [25.0, 660.0],    # 왼쪽 아래
]


def build_homography(image_corners: list[list[float]]) -> np.ndarray:
    """화면 네 점 → 경기장 네 모서리(미터)로 보내는 행렬."""
    src = np.float32(image_corners)
    dst = np.float32([[0, 0], [PITCH_L, 0], [PITCH_L, PITCH_W], [0, PITCH_W]])
    return cv2.getPerspectiveTransform(src, dst)


def to_pitch(points: np.ndarray, homography: np.ndarray) -> np.ndarray:
    pts = points.reshape(-1, 1, 2).astype(np.float32)
    return cv2.perspectiveTransform(pts, homography).reshape(-1, 2)


def draw_top_down(tracks: dict[str, list[list[float]]], path: Path,
                  length: float = PITCH_L, width: float = PITCH_W) -> None:
    """전술판 그림. 선은 배경으로 물러나고 선수 궤적만 눈에 들어오게."""
    scale = 9  # 1 m = 9 px
    margin = 30
    w, h = int(length * scale) + margin * 2, int(width * scale) + margin * 2
    img = np.full((h, w, 3), 251, np.uint8)

    line = (214, 216, 220)

    def m2px(x: float, y: float) -> tuple[int, int]:
        return int(margin + x * scale), int(margin + y * scale)

    cy = width / 2
    cv2.rectangle(img, m2px(0, 0), m2px(length, width), line, 2)
    cv2.line(img, m2px(length / 2, 0), m2px(length / 2, width), line, 2)
    cv2.circle(img, m2px(length / 2, cy), int(9.15 * scale), line, 2)
    cv2.rectangle(img, m2px(0, cy - 20.16), m2px(16.5, cy + 20.16), line, 2)
    cv2.rectangle(img, m2px(length - 16.5, cy - 20.16), m2px(length, cy + 20.16), line, 2)

    mark = (214, 120, 42)  # 데이터 색 (BGR) - 웹 전술판과 같은 파랑 계열
    for shirt, path_pts in tracks.items():
        pts = np.array([m2px(x, y) for x, y in path_pts], np.int32)
        cv2.polylines(img, [pts], False, mark, 2, cv2.LINE_AA)
        # 궤적 끝 = 마지막 위치
        cv2.circle(img, tuple(pts[-1]), 7, mark, -1, cv2.LINE_AA)
        cv2.circle(img, tuple(pts[-1]), 7, (251, 251, 251), 2, cv2.LINE_AA)
        cv2.putText(
            img, shirt, (pts[-1][0] + 11, pts[-1][1] + 5),
            cv2.FONT_HERSHEY_SIMPLEX, 0.6, (40, 40, 40), 2, cv2.LINE_AA,
        )

    cv2.imwrite(str(path), img)


def draw_overlay(video: Path, corners: list[list[float]], path: Path,
                 close: bool = True, frame_no: int = 0) -> None:
    """보정점이 의도한 지점에 제대로 찍혔는지 눈으로 확인하는 그림."""
    cap = cv2.VideoCapture(str(video))
    if frame_no:
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        return

    pts = np.int32(corners)
    if close and len(pts) == 4:
        # 네 코너를 찍은 경우에만 사각형으로 이어 준다. 페널티박스 모서리 등을
        # 섞어 찍으면 이어 봐야 의미가 없으므로 점만 표시한다.
        cv2.polylines(frame, [pts], True, (60, 200, 255), 2, cv2.LINE_AA)
    for i, (x, y) in enumerate(pts):
        cv2.circle(frame, (int(x), int(y)), 9, (60, 200, 255), -1, cv2.LINE_AA)
        cv2.putText(
            frame, str(i + 1), (int(x) + 12, int(y) - 8),
            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (60, 200, 255), 2, cv2.LINE_AA,
        )
    cv2.imwrite(str(path), frame)


def main() -> None:
    here = Path(__file__).parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--detections", type=Path, default=here / "out" / "detections.json")
    parser.add_argument("--video", type=Path, default=here / "out" / "sample_match.mp4")
    parser.add_argument("--out", type=Path, default=here / "out")
    parser.add_argument("--calibration", type=Path, default=None,
                        help="calibrate.py 가 만든 보정 파일. 없으면 예시 영상용 기본값을 쓴다")
    parser.add_argument("--length", type=float, default=None,
                        help="나중에 실측한 경기장 길이(m). 보정 파일의 값을 대신한다")
    parser.add_argument("--width", type=float, default=None,
                        help="나중에 실측한 경기장 폭(m)")
    parser.add_argument("--margin", type=float, default=5.0,
                        help="경기장 밖 이 거리(m)를 넘는 점은 버린다. 벤치·관중 오검출 제거용")
    args = parser.parse_args()

    data = json.loads(args.detections.read_text(encoding="utf-8"))

    length, width = PITCH_L, PITCH_W
    marks = DEFAULT_CALIBRATION
    close_shape = True
    frame_no = 0
    if args.calibration:
        calib = json.loads(args.calibration.read_text(encoding="utf-8"))
        homography = np.array(calib["homography"], dtype=np.float32)
        length = calib["pitch"]["length"]
        width = calib["pitch"]["width"]
        marks = [pt["image"] for pt in calib["points"]]
        close_shape = all("코너" in pt["name"] for pt in calib["points"])
        frame_no = calib.get("frame", 0)
        err = calib.get("reprojection_error", {})
        print(f"보정: {args.calibration} (점 {len(marks)}개, 경기장 {length} x {width} m)")

        # 보정할 때 몰랐던 실측 크기를 나중에 반영한다. 경기장 크기에 비례하는
        # 점만 썼다면 변환에 배율만 곱하면 되므로 다시 클릭할 필요가 없다.
        want_l = args.length if args.length else length
        want_w = args.width if args.width else width
        if (want_l, want_w) != (length, width):
            if not calib.get("proportional_only", False):
                raise SystemExit(
                    f"경기장 크기를 {length}x{width} 에서 {want_l}x{want_w} 로 바꿀 수 없습니다.\n"
                    "보정에 페널티박스처럼 절대 거리로 정해지는 점이 섞여 있어서,\n"
                    "배율만 곱해서는 맞지 않습니다. calibrate.py 를 실측값으로 다시 돌리세요.")
            scale = np.float32([[want_l / length, 0, 0], [0, want_w / width, 0], [0, 0, 1]])
            homography = scale @ homography
            print(f"      실측 반영: {length}x{width} -> {want_l}x{want_w} m")
            length, width = want_l, want_w
        if err.get("checkable"):
            print(f"      되돌림 오차 평균 {err.get('mean_m')} m, 최대 {err.get('max_m')} m")
    else:
        homography = build_homography(DEFAULT_CALIBRATION)
        print("보정 파일을 주지 않아 예시 영상용 기본값을 씁니다.")
        print("실제 경기 영상이라면 먼저 calibrate.py 를 돌리세요.")

    tracks: dict[str, list[list[float]]] = {}
    dropped = 0
    for frame in data["frames"]:
        for shirt, (px, py) in frame["players"].items():
            x, y = to_pitch(np.float32([[px, py]]), homography)[0]
            # 경기장 밖으로 멀리 나간 점은 벤치나 관중을 잡은 것이거나,
            # 보정이 틀린 것이다. 궤적에 섞이면 통계를 망친다.
            if not (-args.margin <= x <= length + args.margin
                    and -args.margin <= y <= width + args.margin):
                dropped += 1
                continue
            tracks.setdefault(shirt, []).append([round(float(x), 3), round(float(y), 3)])
    tracks = {k: v for k, v in tracks.items() if v}

    args.out.mkdir(exist_ok=True)
    (args.out / "tactical.json").write_text(
        json.dumps(
            {"units": "meters", "pitch": {"length": length, "width": width}, "tracks": tracks},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    draw_top_down(tracks, args.out / "top_down.png", length, width)
    draw_overlay(args.video, marks, args.out / "overlay.png", close_shape, frame_no)

    if dropped:
        total = dropped + sum(len(v) for v in tracks.values())
        print(f"경기장 밖으로 나가 버린 점: {dropped}개 ({dropped/total*100:.1f}%)")
        if dropped / total > 0.3:
            print("  [주의] 3할을 넘습니다. 보정이 틀렸을 가능성이 큽니다.")
            print("         overlay.png 에서 보정점이 제 위치에 찍혔는지 확인하세요.")
    print(f"선수 {len(tracks)}명, 프레임 {len(data['frames'])}개 변환 완료")
    print(f"  {args.out / 'tactical.json'}")
    print(f"  {args.out / 'top_down.png'}")
    print(f"  {args.out / 'overlay.png'}")


if __name__ == "__main__":
    main()
