# with-people docs

> 이 폴더는 **GitHub Pages로 바로 서비스되는 연도별 웹 앨범**입니다. 사진을 `year/<YYYY>/`에 올리면 `input.txt` 목록이 갱신되고, 랜딩 페이지와 연도 앨범이 그 목록을 읽어 사진을 보여 줍니다.

공개 주소: <https://leemgs.github.io/with-people/> · 빌드 단계 없음(순수 HTML/CSS/JS, `.nojekyll`로 Jekyll 비활성).

## 한눈에 보기

| 항목 | 값 | 근거 |
|---|---|---|
| 페이지 종류 | 2종 — 랜딩 페이지 1 + 연도 앨범 템플릿 1 | `index.html`, `year/template.html` |
| 연도 앨범 폴더 | **18개** (2009–2027, 2015 없음) | `year/` 하위 폴더 |
| 등록 사진 항목 | **93개** (2027-01-02 스냅샷: 비어 있지 않은 목록 행 합계) | `year/*/input.txt` |
| 연도 앨범 페이지 | 18개 모두 `template.html`과 동일한 Git blob | [year/](year/) HTML 18개와 템플릿의 blob SHA 비교 |
| JS 모듈 | 2개 — `index.js`(연도 목록·현황 막대), `admin.js`(관리 패널) | `index.html`의 `<script>` |
| 자동화 워크플로 | 1개 — PR 병합 시 `input.txt` 재생성 | `.github/workflows/merge_input_generate.yml` |
| 한 화면에 보이는 연도 | 10개씩 페이지 넘김, 2000년부터 탐색 | `index.js` `yearsPerPage = 10`, `startYear = 2000` |

```mermaid
xychart-beta
    title "연도별 등록 사진 항목 수 (input.txt 줄 수)"
    x-axis [ "2009", "2010", "2011", "2012", "2013", "2014", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026", "2027" ]
    y-axis "항목" 0 --> 25
    bar [2, 2, 1, 5, 1, 4, 5, 1, 1, 3, 1, 6, 3, 24, 15, 2, 16, 1]
```

> [!NOTE]
> 2027-01-02, 기준 [커밋 `4490701`](https://github.com/leemgs/with-people/tree/4490701801c99af4a5a8fb4eada870b39e948956/docs/year)의 연도별 `input.txt`에서 비어 있지 않은 행을 세었습니다. 전체 18개 연도 93개 항목, 최신 첫 페이지(2018~2027)는 72개 항목입니다. 실제 홈페이지는 접속 시 목록을 읽으므로 이후 값은 달라질 수 있습니다. 위 막대는 파일 이름 개수일 뿐입니다. 사진 내용이나 인물 정보는 이 문서에 옮기지 않았습니다.

## 페이지 맵

| 페이지 파일 | 무엇을 보여 주나 | `<title>` / 제목 | 읽는 데이터 |
|---|---|---|---|
| `index.html` | 연도 카드 목록, "연도별 앨범 현황" 막대, 이전/다음 페이지, 한/영 전환, 테마 전환, 🔒 Admin 메뉴 | `Photo Gallery with My Loved Ones` | `year/<YYYY>/input.txt` (연도마다 존재 여부·항목 수 확인) |
| `year/template.html` | 한 해의 사진 갤러리(연도 비의존 템플릿) | `Image Gallery` → 스크립트가 `Image Gallery (<YYYY>) · with-people`로 바꿈 | 같은 폴더의 `input.txt` |
| `year/<YYYY>/<YYYY>.html` | 해당 연도 앨범 — 템플릿 복사본 | 템플릿과 동일 | `year/<YYYY>/input.txt` + 같은 폴더 이미지 |

## 데이터 흐름

```mermaid
flowchart LR
    subgraph IN["📥 사진 넣기"]
        PR["Pull Request<br/>year/YYYY/ 에 이미지 추가"]
        ADM["🔒 Admin 패널<br/>admin.js"]
    end
    subgraph AUTO["⚙️ 목록 갱신"]
        WF["merge_input_generate.yml<br/>PR 병합 시 실행"]
        GEN["input_generate.py<br/>폴더 스캔 → 정렬"]
        API["GitHub API<br/>이미지 + input.txt 한 커밋"]
    end
    TXT[("year/YYYY/input.txt")]
    subgraph WEB["🌐 GitHub Pages /docs"]
        IDX["index.html + index.js<br/>연도 카드 · 현황 막대"]
        YR["year/YYYY/YYYY.html<br/>연도 갤러리"]
    end
    PR --> WF --> GEN --> TXT
    ADM --> API --> TXT
    TXT --> IDX
    TXT --> YR
    IDX -->|"연도 링크"| YR
```

- PR 경로: 워크플로가 병합된 PR에서 바뀐 `docs/year/<YYYY>/` 폴더를 찾아 연도마다 `input_generate.py`를 실행하고 커밋·푸시합니다.
- Admin 경로: 브라우저에서 이미지와 재생성한 `input.txt`를 GitHub API로 **한 번의 커밋**에 함께 올립니다.

## 기능 카드

| | 기능 | 하는 일 | 근거 |
|---|---|---|---|
| 🗓️ | 연도 카드 목록 | 2000년부터 탐색된 최신 연도까지 10개씩, 앨범이 있는 연도만 링크 | `index.js` `loadYears` |
| 📊 | 연도별 앨범 현황 | 현재 페이지의 연도별 `input.txt` 비어 있지 않은 행을 같은 척도로 비교(사진은 불러오지 않음). 밝은 녹색 통일, 길이만 수량 표시 | `index.js` `albumSource` 문구 |
| 🌐 | 한/영 전환 | 언어 선택을 브라우저 `localStorage`에 기억 | `index.js`, `index.html` `language-switch` |
| 🔒 | Admin 패널 | 연도 만들기(템플릿 복사 + 빈 `input.txt`), 사진 올리기·교체·삭제·이름 바꾸기 | `admin.js`, 루트 README "Admin panel" |
| 🕒 | 파일 이름 자동 지정 | JPG/JPEG/PNG 업로드를 파일 수정 시각으로 `YYYYMMDD-HHMMSS.ext` 이름 부여, 연도 일치 검사 | 루트 README "Admin panel" |
| 🖼️ | 지원 형식 | jpg, jpeg, png, gif, bmp, webp, svg, tif, tiff, heic, avif (대소문자 무시) | `input_generate.py` `IMAGE_EXTENSIONS` |

> [!WARNING]
> Admin 패널은 이 저장소 전용 **fine-grained 토큰**(Contents: Read and write)을 브라우저 `localStorage`에만 보관합니다. 토큰은 커밋되지 않으니, 공용 컴퓨터에서는 쓰지 마세요(루트 README).

## 사진을 추가·갱신하는 법

1. 사진 파일을 준비합니다(예: `20260918-140030.jpg`, 지원 형식 중 하나).
2. **PR 경로**: 파일을 `docs/year/2026/`에 올리고 Pull Request를 만듭니다.
3. 검토 후 PR을 병합하면 `merge_input_generate.yml`이 해당 연도의 `input.txt`를 다시 만들고 커밋합니다.
4. GitHub Pages 배포가 완료된 뒤 공개 주소에서 새로고침하여 사진이 보이는지 확인합니다. 배포 대기와 업로드 실패는 다릅니다.
5. **Admin 경로**(저장소 소유자): 메뉴의 🔒 Admin → 토큰 연결 → 연도 선택 → 업로드 큐에서 시각 확인 → **Upload selected**.
6. 손으로 다시 만들 때: `python3 input_generate.py docs/year/2026` — 이 스크립트는 `git pull`·커밋·`git push`까지 실행하니 주의하세요.

> [!TIP]
> 로컬 미리보기는 `cd docs && python3 -m http.server 8000`. 랜딩 페이지가 `input.txt`를 HTTP로 조회하므로 파일을 직접 여는 방식으로는 연도가 안 보입니다.

## 어디서부터 읽을까

1. **사이트만 보고 싶다** → 공개 주소 → 연도 카드 클릭.
2. **사진을 올리고 싶다** → 위 "사진을 추가·갱신하는 법" 1–4단계.
3. **페이지 동작을 고치고 싶다** → `index.js`(목록) → `year/template.html`(갤러리) 순서. 템플릿을 고치면 각 연도 복사본에도 반영해야 합니다.
4. **자동화를 확인하고 싶다** → `.github/workflows/merge_input_generate.yml` → `input_generate.py`.

## 폴더 구조

```text
docs/                      ← GitHub Pages 루트 (main 브랜치 /docs)
├── .nojekyll              ← Jekyll 비활성
├── README.md              ← 이 허브 문서
├── index.html             ← 랜딩 페이지
├── index.css              ← 랜딩 페이지 스타일
├── index.js               ← 연도 목록 · 현황 막대 · 언어 전환
├── admin.js               ← 🔒 브라우저 관리 패널 (GitHub API)
├── styles.css             ← 스타일 시트 (index.html은 index.css를 씀)
└── year/
    ├── template.html      ← 연도 비의존 앨범 템플릿
    └── 2009/ … 2027/      ← 연도마다 <YYYY>.html + input.txt + 이미지 (2015 없음)
```
