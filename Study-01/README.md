# 손글씨 숫자 인식기 (Handwritten Digit Recognizer)

사용자가 숫자를 그리면, MNIST 데이터셋으로 학습된 합성곱 신경망(CNN)이 이를 인식합니다. 모델은 10개의 숫자 클래스에 대해 각각 예측한 확률값과 함께, 모델이 실제로 전달받은 28×28 크기의 이미지를 화면에 보여줍니다.

동일한 하나의 분류기(Classifier) 모델을 바탕으로 다음 두 가지 환경을 제공합니다.

| 환경 | 설명 |
| --- | --- |
| [`web_version/`](https://www.google.com/search?q=web_version) | `http.server`를 기반으로 한 로컬 HTTP 서버 위에서 구동되는 브라우저 캔버스입니다. 외부 프레임워크나 네트워크 요청 없이 단일 HTML 파일로 자체 구동됩니다.

 |
| [`desktop_version/`](https://www.google.com/search?q=desktop_version) | 모델을 내부 프로세스에서 직접 호출하는 tkinter 윈도우 앱입니다. 서버 구동이나 네트워크 연결이 필요 없으며 표준 라이브러리만 사용합니다.

 |

두 버전 모두 사용자의 로컬 환경(PC)에서만 완벽하게 동작하며, 외부로 데이터를 업로드하지 않습니다.

## 📊 성능 결과

* 10,000개의 검증용 MNIST 테스트 데이터에서 99.00%의 정확도 달성 (Apple Silicon 기준 5 에포크 학습, 약 2분 소요).


* 웹 버전의 HTTP 파이프라인을 거쳐 캔버스 스타일의 PNG로 변환된 테스트 데이터에서 **119/120** 정확도 달성.


* 마우스로 직접 그린 숫자에 대해서는 두 버전 모두 **10/10**의 정확도를 기록.



## 🚀 시작하기 (Quick Start)

PyTorch가 아직 파이썬 3.14 버전을 지원하지 않으므로 **Python 3.11**이 필요합니다.

```sh
python3.11 -m venv .venv
.venv/bin/pip install -r web_version/requirements.txt

```

MNIST 데이터는 4개의 원본 IDX 파일(`train-images.idx3-ubyte` 등)을 통해 읽어옵니다. 이 파일들이 저장된 경로를 `--data-dir` 인자로 지정해주세요.

```sh
cd web_version
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3   # mnist_cnn.pt 파일 생성
../.venv/bin/python server.py                                   # 127.0.0.1:8000으로 접속

```

데스크톱 버전에 대한 자세한 설명은 [`desktop_version/README.md`](https://www.google.com/search?q=desktop_version/README.md)를 참고하세요. Homebrew로 설치한 Python에는 `_tkinter`가 포함되어 있지 않기 때문에, macOS 환경에서는 `brew install python-tk@3.11`을 추가로 설치해야 합니다.

## 💡 핵심 포인트: 데이터 전처리 (The part that actually matters)

이 프로젝트에서 모델의 정확도를 좌우하는 핵심은 `preprocess.py` 파일에 있습니다. MNIST 테스트 셋에서 99%의 정확도를 내는 모델이라도 가공되지 않은 캔버스 이미지(Raw canvas images)를 그대로 입력하면 정확도가 70% 수준으로 떨어지는 것처럼 느껴집니다. 이는 모델의 성능이 부족해서가 아니라, 입력 데이터의 분포가 학습 데이터와 다르기 때문입니다.

원본 MNIST 숫자들은 비율을 유지한 채 20×20 크기의 박스 안에 맞춰진 후, 무게 중심(center of mass)을 기준으로 28×28 픽셀 공간의 정중앙에 배치되도록 정규화되었습니다. 이 프로젝트의 전처리 과정 역시 이를 완벽하게 재현합니다. 색상을 반전시키고, 그려진 선에 맞춰 여백을 자른 뒤 20×20 크기로 맞추고 무게 중심을 중앙으로 정렬합니다.

두 버전 모두 이 전처리 결과물을 *'모델이 실제로 보는 이미지(what the network sees)'*라는 제목으로 화면에 보여줍니다. 덕분에 모델이 오답을 내더라도 단순한 미스터리로 남는 것이 아니라, 틀린 원인을 시각적으로 바로 파악할 수 있습니다.

## 📂 프로젝트 구조 (Layout)

```text
├── CLAUDE.md          두 버전에 공통으로 적용되는 규칙
├── desktop_version/   app.py + 공통 코어 파일 + 데스크톱 전용 CLAUDE.md
└── web_version/       server.py, web/index.html + 공통 코어 파일 + 웹 전용 CLAUDE.md

```

각 버전이 완전히 독립적으로 실행될 수 있도록 `data.py`, `model.py`, `preprocess.py`, `train.py` 파일은 두 디렉토리 모두에서 바이트 단위까지 동일하게 유지됩니다. 이 파일들은 수동으로 동기화되며, `CLAUDE.md` 파일에 관련 규칙과 이를 검증하는 `diff` 명령어가 기록되어 있습니다.

## 🧪 테스트 (Tests)

```sh
cd web_version     && ../.venv/bin/python -m unittest discover tests   # 24개 테스트 실행
cd desktop_version && ../.venv/bin/python -m unittest discover tests   # 24개 테스트 실행

```

테스트 코드는 IDX 파서와 전처리 파이프라인을 검증하며, 디스플레이나 네트워크 연결, 사전 학습된 모델 체크포인트가 없어도 실행할 수 있습니다.