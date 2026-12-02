"""
영상에서 선수를 찾아 프레임별 발 위치를 뽑는다.

이 단계가 tactical_board.py 앞에 붙는다:

    영상 → [detect_players.py] → detections.json → [tactical_board.py] → 전술판

쓰는 모델은 YOLO 사람 검출이다. 사람만 찾고 '누구인지'는 모른다. 추적기가
프레임을 이어 붙여 임시 번호(track id)를 주지만, 선수끼리 겹치면 번호가
뒤바뀐다(ID 전환). 개인 식별이 필요하면 등번호를 달거나 사람이 지정해야 한다.

발 위치를 쓰는 이유: 경기장은 평면이고 호모그래피는 그 평면 위의 점만 바르게
옮긴다. 머리나 몸 중심을 쓰면 키만큼 앞으로 밀려 나간다.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2


def parse_args() -> argparse.Namespace:
    here = Path(__file__).parent
    p = argparse.ArgumentParser(description="영상에서 선수 위치를 검출한다")
    p.add_argument("video", type=Path, help="분석할 영상 파일")
    p.add_argument("--out", type=Path, default=here / "out" / "detections.json")
    p.add_argument("--model", default="yolo11n.pt",
                   help="YOLO 모델. n(빠름) < s < m < l < x(정확). 기본 yolo11n.pt")
    p.add_argument("--crops", type=Path, default=None,
                   help="선수를 잘라낸 모음판 이미지를 이 경로에 저장한다. "
                        "등번호나 조끼 색이 구분되는지 눈으로 확인하는 용도")
    p.add_argument("--every", type=int, default=1,
                   help="N 프레임마다 분석(기본 1=모두). 긴 경기는 2~5 로 줄여도 충분하다")
    p.add_argument("--conf", type=float, default=0.25, help="검출 신뢰도 하한")
    p.add_argument("--imgsz", type=int, default=1280,
                   help="모델 입력 크기. 선수가 작게 찍혔으면 키운다(1280~1920)")
    p.add_argument("--device", default=None,
                   help="'0' 이면 첫 번째 GPU, 'cpu' 면 CPU. 생략하면 자동")
    p.add_argument("--preview", type=Path, default=None,
                   help="검출 결과를 그린 확인용 영상 경로(선택)")
    p.add_argument("--max-frames", type=int, default=None, help="앞에서 N 프레임만")
    return p.parse_args()



def build_contact_sheet(crops: list, cell_h: int = 180, cols: int = 10):
    """잘라낸 선수 이미지를 한 장에 모아 붙인다.

    개인 식별이 가능한지는 수치로 따질 게 아니라 눈으로 봐야 한다. 등번호가
    읽히는지, 조끼 색이 구분되는지, 머리색이나 체형으로 알아볼 수 있는지를
    사람이 보고 판단할 수 있게 원본 비율 그대로 키워서 붙인다.
    """
    import numpy as np
    import cv2

    if not crops:
        return None
    tiles = []
    for c in crops:
        h, w = c.shape[:2]
        if h < 2 or w < 2:
            continue
        scale = cell_h / h
        tile = cv2.resize(c, (max(1, int(w * scale)), cell_h),
                          interpolation=cv2.INTER_NEAREST)
        tiles.append(tile)
    if not tiles:
        return None

    cell_w = max(t.shape[1] for t in tiles) + 8
    rows = (len(tiles) + cols - 1) // cols
    sheet = np.full((rows * (cell_h + 8) + 8, cols * cell_w + 8, 3), 32, np.uint8)
    for i, tile in enumerate(tiles):
        r, c = divmod(i, cols)
        y, x = 8 + r * (cell_h + 8), 8 + c * cell_w
        sheet[y:y + cell_h, x:x + tile.shape[1]] = tile
    return sheet

def main() -> None:
    args = parse_args()
    # 무거운 import 는 인자 검사 뒤에 한다(오타 났을 때 기다리지 않도록).
    from ultralytics import YOLO

    if not args.video.exists():
        raise SystemExit(f"영상을 찾을 수 없습니다: {args.video}")

    cap = cv2.VideoCapture(str(args.video))
    if not cap.isOpened():
        raise SystemExit(f"영상을 열 수 없습니다: {args.video}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()

    print(f"영상: {width}x{height}, {fps:.1f}fps, {total}프레임")
    print(f"모델: {args.model} (imgsz={args.imgsz}, conf={args.conf}, every={args.every})")

    model = YOLO(args.model)

    writer = None
    if args.preview:
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        writer = cv2.VideoWriter(
            str(args.preview), cv2.VideoWriter_fourcc(*"mp4v"),
            fps / args.every, (width, height),
        )

    frames: list[dict] = []
    sizes: list[float] = []
    seen_ids: set[int] = set()
    crops: list = []
    crop_seen: set[int] = set()

    # persist=True 로 프레임 사이 추적을 잇는다. classes=[0] 은 사람만.
    stream = model.track(
        source=str(args.video), stream=True, persist=True,
        classes=[0], conf=args.conf, imgsz=args.imgsz,
        device=args.device, vid_stride=args.every, verbose=False,
        tracker="bytetrack.yaml",
    )

    for index, result in enumerate(stream):
        if args.max_frames and index >= args.max_frames:
            break

        players: dict[str, list[float]] = {}
        boxes = result.boxes

        if boxes is not None and boxes.id is not None:
            xyxy = boxes.xyxy.cpu().numpy()
            ids = boxes.id.int().cpu().tolist()
            for (x1, y1, x2, y2), tid in zip(xyxy, ids):
                # 상자 아래 가운데 = 발이 땅에 닿는 지점
                players[str(tid)] = [float((x1 + x2) / 2), float(y2)]
                sizes.append(float(y2 - y1))
                seen_ids.add(int(tid))

                # 추적 번호마다 한 번씩만 잘라 둔다. 같은 사람 여러 장보다
                # 서로 다른 사람 여러 명이 비교에 쓸모 있다.
                if args.crops is not None and int(tid) not in crop_seen and len(crops) < 60:
                    a, b = max(0, int(y1)), max(0, int(x1))
                    piece = result.orig_img[a:int(y2), b:int(x2)]
                    if piece.size:
                        crops.append(piece.copy())
                        crop_seen.add(int(tid))

        frames.append({"frame": index * args.every, "players": players})

        if writer is not None:
            writer.write(result.plot())

        if index % 50 == 0:
            print(f"  {index * args.every}프레임 · 검출 {len(players)}명", flush=True)

    if writer is not None:
        writer.release()

    if args.crops is not None:
        sheet = build_contact_sheet(crops)
        if sheet is not None:
            args.crops.parent.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(args.crops), sheet)
            print(f"\n선수 조각 모음판: {args.crops} ({len(crops)}명분)")
            print("  이 그림을 열어서 등번호가 읽히는지, 조끼 색이 구분되는지 보세요.")
            print("  읽히지 않으면 개인 식별은 촬영 방식을 바꿔야 가능합니다.")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps({"fps": fps / args.every, "frames": frames}, ensure_ascii=False),
        encoding="utf-8",
    )

    counts = [len(f["players"]) for f in frames]
    print()
    print(f"분석 프레임 {len(frames)}개")
    print(f"프레임당 검출 인원: 평균 {sum(counts)/max(1,len(counts)):.1f}명, 최대 {max(counts, default=0)}명")
    print(f"서로 다른 추적 번호: {len(seen_ids)}개")
    if sizes:
        sizes.sort()
        mid = sizes[len(sizes)//2]
        print(f"선수 높이(중앙값): {mid:.0f}픽셀", end="  ")
        print("← 60픽셀 미만이면 검출이 불안정합니다" if mid < 60 else "← 충분합니다")
    print(f"\n저장: {args.out}")
    if args.preview:
        print(f"확인용 영상: {args.preview}")

    # 추적 번호가 얼마나 빨리 늘어나는지를 본다. 총 개수만 보면 짧게 분석했을 때
    # 문제를 놓친다. 화면에 있는 사람 수를 넘어 새로 생긴 번호를 초당 비율로 센다.
    if counts and frames:
        seconds = len(frames) * args.every / fps if fps else 0
        extra = len(seen_ids) - max(counts)
        print()
        if seconds > 0 and extra > 0:
            rate = extra / seconds
            print(f"번호 교체율: {rate:.1f}개/초 "
                  f"(동시 최대 {max(counts)}명인데 번호는 {len(seen_ids)}개, {seconds:.1f}초 분석)")
            if rate >= 0.2:
                print("  → 선수가 겹칠 때 번호가 자주 갈립니다. **개인 단위 기록은 쓸 수 없습니다.**")
                print("     (누가 몇 m 뛰었는지 등) 팀 전체의 밀집도·점유 영역 같은 집단 지표만")
                print("     의미가 있습니다. 등번호가 없으면 피할 수 없는 한계입니다.")
            else:
                print("  → 번호가 비교적 안정적입니다. 짧은 구간이라면 개인 단위도 참고할 수 있습니다.")
        else:
            print(f"번호 교체 없음 (동시 최대 {max(counts)}명, 번호 {len(seen_ids)}개)")

    # 초당 프레임이 과하면 처리 시간만 길어진다. 축구 전술 분석에는 10fps 면 넉넉하다.
    effective = fps / args.every if fps else 0
    if effective > 15:
        suggest = max(2, round(fps / 10))
        print(f"\n[속도] 지금 초당 {effective:.0f}프레임을 처리합니다. 전술 분석에는 과합니다.")
        print(f"       --every {suggest} 를 주면 초당 약 {fps/suggest:.0f}프레임으로 줄어"
              f" 처리 시간이 {suggest/args.every:.0f}분의 1이 됩니다.")


if __name__ == "__main__":
    main()
