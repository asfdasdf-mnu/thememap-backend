# 이동식 AI 묶음

Ollama 실행 파일과 `qwen3-vl:4b` 모델을 함께 옮겨 ThemeMap에서 실행한다. 대상 Windows PC에 Ollama를 별도로 설치하거나 모델을 다시 내려받을 필요가 없다. ThemeMap의 Python 환경, 프론트 빌드, 반도체 DB는 대상 PC에서 한 번 준비한다.

## 모델을 받은 PC에서 묶음 만들기

1. `ollama pull qwen3-vl:4b`로 모델 다운로드를 완료한다. `ollama list`에서 해당 태그를 확인한다.
2. [Ollama 공식 릴리스](https://github.com/ollama/ollama/releases/latest)에서 대상 PC에 맞는 Windows용 ZIP을 받는다. 일반 Intel·AMD Windows PC에는 `ollama-windows-amd64.zip`을 사용한다. [Windows 독립 실행 배포 안내](https://docs.ollama.com/windows)
3. ThemeMap 프로젝트 폴더의 **명령 프롬프트**에서 다음 명령을 실행한다. ZIP 위치와 모델 폴더는 실제 경로에 맞춘다.

   ```bat
   python -m app.portable_ai pack --runtime-zip "%USERPROFILE%\Downloads\ollama-windows-amd64.zip" --models "%USERPROFILE%\.ollama\models"
   ```

   모델 경로를 `OLLAMA_MODELS`로 변경한 경우 그 폴더를 지정한다. 명령은 선택된 모델의 파일만 복사하고 해시를 검사한다. 출력은 프로젝트의 `.local\portable-ai` 폴더에 생긴다. 기존 묶음이 있으면 그 폴더를 다른 곳에 옮긴 후 새로 만든다.

## 대상 PC에서 실행

1. 최신 ThemeMap 프로젝트를 준비하고 `start-demo.cmd semiconductor`를 한 번 실행한다. 이 단계에서 Python 환경과 프론트 빌드, 반도체 DB를 준비한다. 끝나면 `Ctrl+C`로 서버를 종료한다.
2. 만든 `portable-ai` 폴더 전체를 대상 프로젝트의 `.local` 아래로 복사한다. 최종 위치는 `.local\portable-ai\runtime\ollama.exe`와 `.local\portable-ai\models`이다. 모델 묶음에는 API 키나 ThemeMap의 개인 설정 파일이 들어가지 않는다.
3. 프로젝트 폴더에서 실행한다.

   ```bat
   start-demo.cmd portable-ai
   ```

   같은 PC의 11435번 포트에서 묶음의 Ollama와 모델을 시작한 뒤 ThemeMap을 켠다. 예시 차트와 로컬 AI를 사용하며 인터넷이나 AI API 키는 필요 없다. 실행 창에서 `Ctrl+C`를 누르면 이 명령이 켠 Ollama도 정리한다. [ThemeMap 열기](http://127.0.0.1:8000/explore/)

`.local`은 Git에서 제외된다. 사업보고서 원문을 링크로 열려면 인터넷 연결이 필요하다.
