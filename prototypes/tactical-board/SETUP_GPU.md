# GPU 컴퓨터 설치 및 실행

경기 영상에서 선수를 찾아 경기장 좌표로 바꾸는 과정을, GPU 가 있는 학교
컴퓨터에서 오프라인으로 돌린다. 인터넷에 아무것도 열지 않으므로 보안 위험이
없고, **원본 영상이 학교 밖으로 나가지 않는다.**

```
경기 영상 → [1. 검출·추적] → detections.json
                                   ↓
                            [2. 좌표 변환] → tactical.json + 전술판 그림
```

---

## 1. 설치 (한 번만)

### 준비물 확인

```bash
nvidia-smi
```

그래픽카드 이름과 CUDA 버전이 나오면 됩니다. `command not found` 면 NVIDIA
드라이버부터 설치해야 합니다.

```bash
python --version
```

**Python 3.10 ~ 3.12** 를 권장합니다.

`Python` 한 단어만 나오고 버전 숫자가 없으면, 윈도우가 기본으로 넣어두는 빈
껍데기(앱 실행 별칭)가 응답한 것입니다. 이때는 `py --version` 을 해 보세요.
숫자가 나오면 실제 파이썬은 설치돼 있는 것이니, **아래에서 `python` 대신 `py`
로 가상환경을 만들면 됩니다.** `py` 도 안 되면 python.org 에서 설치할 때
`Add python.exe to PATH` 를 체크하세요.

### 가상환경 만들기

작업할 폴더에서:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
```

성공하면 줄 앞에 `(.venv)` 가 붙습니다. **"이 시스템에서 스크립트를 실행할 수
없으므로" 라는 오류**가 나면 파워셸의 기본 차단 설정 때문입니다. 아래를 한 번
실행한 뒤 다시 하세요.

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

맥 / 리눅스라면:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### PyTorch 설치 (GPU 용)

**이 단계가 제일 중요합니다.** 그냥 `pip install torch` 하면 CPU 전용이 깔려
GPU 를 못 씁니다.

PyPI 는 윈도우용으로 CPU 휠만 올려두기 때문에, **`--index-url` 로 CUDA 전용
저장소를 직접 지정해야 합니다.**

#### 이 학교 컴퓨터용 명령어 (RTX 3080 / 드라이버 CUDA 13.2)

```powershell
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
```

`cu130` 은 CUDA 13.0 용 빌드입니다. 휠이 자체 CUDA 런타임을 포함하므로
**13.0 이상을 지원하는 드라이버면 그대로 동작합니다** — 13.2 드라이버에서
문제없습니다. CUDA 툴킷을 따로 설치할 필요도 없습니다.

`No matching distribution found` 가 나오면 그때만
[pytorch.org/get-started/locally](https://pytorch.org/get-started/locally/) 에서
현재 제공 중인 버전을 확인하세요.

### 반드시 확인 (건너뛰지 마세요)

```powershell
python -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

```
True NVIDIA GeForce RTX 3080
```

이렇게 나와야 합니다. **`False` 가 나오면 CPU 버전이 깔린 것입니다.** 그대로
진행하면 10분짜리 영상 분석에 몇 시간이 걸립니다. 아래로 지우고 위 설치 명령을
다시 하세요.

```powershell
pip uninstall -y torch torchvision
```

### 나머지 설치

먼저 **줄 앞에 `(.venv)` 가 붙어 있는지 확인하세요.** 없으면 가상환경이 꺼진
것이고, 설치가 컴퓨터 전체 파이썬으로 들어갑니다. 파워셸을 새로 열었다면
매번 다시 켜야 합니다.

```powershell
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

오류 메시지가 어느 경로의 파이썬을 가리키는지 보면 지금 어디에 설치 중인지
알 수 있습니다. `.venv\Lib\site-packages` 면 가상환경 안, `AppData\Local\
Programs\Python` 이면 가상환경 밖입니다.

---

## 2. 검출 돌리기

```bash
python detect_players.py 경기영상.mp4 --preview out/검출확인.mp4
```

처음 실행하면 모델 파일(`yolo11n.pt`, 약 6MB)을 자동으로 내려받습니다.

### 끝나면 나오는 수치를 꼭 보세요

```
프레임당 검출 인원: 평균 18.3명, 최대 22명
서로 다른 추적 번호: 47개
선수 높이(중앙값): 84픽셀  ← 충분합니다
```

- **선수 높이** — 60픽셀 미만이면 검출이 불안정합니다. 카메라를 더 가까이
  두거나 `--imgsz 1920` 으로 키워 보세요
- **추적 번호 개수** — 동시 인원의 2배를 넘으면 ID 가 자주 갈린 것입니다.
  개인 단위 통계는 믿지 마세요(팀 단위는 괜찮습니다)

`out/검출확인.mp4` 를 열어 **상자가 선수에 제대로 붙었는지** 눈으로 보세요.
이게 틀리면 뒤 단계는 전부 틀립니다.

### 자주 쓰는 선택지

| 상황 | 옵션 |
|---|---|
| 너무 느리다 | `--every 3` (3프레임마다). 전술 분석엔 충분합니다 |
| 선수가 작게 찍혔다 | `--imgsz 1920` |
| 더 정확하게 | `--model yolo11s.pt` 또는 `yolo11m.pt` (느려짐) |
| 짧게 시험만 | `--max-frames 100` |
| GPU 지정 | `--device 0` |

**처음엔 `--max-frames 300` 으로 짧게 돌려 보세요.** 90분 전체는 설정이
맞는지 확인한 뒤에 돌리는 게 좋습니다.

---

## 3. 경기장 좌표로 바꾸기

`tactical_board.py` 안의 `DEFAULT_CALIBRATION` 을 **이 영상의 경기장 네 모서리
픽셀 좌표**로 고칩니다. 순서는 왼쪽 위 → 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래.

좌표를 읽는 법: 영상에서 한 장면을 캡처해 그림판으로 열면 마우스 위치에
픽셀 좌표가 표시됩니다.

```python
DEFAULT_CALIBRATION = [
    [280.0, 180.0],   # 왼쪽 위
    [1010.0, 180.0],  # 오른쪽 위
    [1255.0, 660.0],  # 오른쪽 아래
    [25.0, 660.0],    # 왼쪽 아래
]
```

그 다음:

```bash
python tactical_board.py --video 경기영상.mp4
```

`out/overlay.png` 를 열어 **노란 선이 경기장 선과 겹치는지** 확인하세요.
어긋나면 좌표를 다시 찍어야 합니다. 클릭 오차 5픽셀이면 위치 오차가 약 0.8m,
20픽셀이면 2.3m 로 커집니다.

`out/top_down.png` 에 전술판이, `out/tactical.json` 에 프레임별 경기장
좌표(미터)가 나옵니다.

---

## 4. 카메라가 고정이어야 합니다

보정은 "경기장 모서리가 화면의 이 위치에 있다"는 전제로 돕니다.
**촬영 중 카메라를 건드리거나 줌을 바꾸면 그 뒤로는 전부 틀립니다.**

삼각대에 고정하고, 녹화가 끝날 때까지 손대지 마세요. 공을 따라 움직이는
카메라(XbotGo 등)는 이 방식에 쓸 수 없습니다.

---

## 알아둘 한계

- **개인 식별은 안 됩니다.** 선수가 겹치면 추적 번호가 뒤바뀝니다. 등번호를
  크게 달거나, 사이트에서 선생님이 직접 태그해야 개인 기록이 됩니다
- **팀 구분이 자동으로 되지 않습니다.** 지금은 사람만 찾습니다
- 심판과 관중도 사람으로 잡힙니다. 경기장 밖 좌표를 걸러내면 줄어듭니다
