# 독도 외교 미션 — Gemini + GitHub + Cloudflare Pages

이 프로젝트는 초등학교 4~5학년용 독도교육 대화형 웹앱입니다.

- 학생 화면: `public/index.html`
- Gemini 중계 API: `functions/api/diplomat.js`
- 연결 확인 API: `functions/api/health.js`
- Gemini API 키: Cloudflare Pages의 `GEMINI_API_KEY` Secret에 저장

## 폴더 구조

```text
.
├─ public/
│  ├─ index.html
│  └─ _headers
├─ functions/
│  └─ api/
│     ├─ diplomat.js
│     └─ health.js
├─ .dev.vars.example
├─ .gitignore
├─ package.json
└─ README.md
```

`functions/api/diplomat.js`는 자동으로 `/api/diplomat` 주소가 되고,
`functions/api/health.js`는 자동으로 `/api/health` 주소가 됩니다.

---

## 1. GitHub에 올리기

1. GitHub에서 새 저장소를 만듭니다. 예: `dokdo-diplomacy-gemini`.
2. 이 폴더 안의 파일과 폴더를 모두 저장소 최상단에 올립니다.
3. GitHub 화면에서 `public`, `functions`, `package.json`이 바로 보여야 합니다.
4. `GEMINI_API_KEY`는 어떤 파일에도 쓰지 않습니다.

---

## 2. Cloudflare Pages 프로젝트 만들기

1. Cloudflare 대시보드에서 **Workers & Pages**로 이동합니다.
2. **Create application**을 누릅니다.
3. **Pages** 탭을 선택합니다.
4. **Import an existing Git repository**를 선택합니다.
5. GitHub를 연결하고 방금 만든 저장소를 고릅니다.
6. 빌드 설정을 다음처럼 입력합니다.

```text
Production branch: main
Framework preset: None
Build command: exit 0
Build output directory: public
Root directory: 비워 두기
```

7. **Save and Deploy**를 누릅니다.

중요: 이 프로젝트는 Pages Functions를 사용하므로 Cloudflare 대시보드의 단순 ZIP 드래그앤드롭보다 GitHub 연결 배포를 사용해야 합니다.

---

## 3. Gemini API 키를 Secret으로 넣기

첫 배포가 끝난 뒤 다음 위치로 이동합니다.

```text
Workers & Pages
→ 내 Pages 프로젝트
→ Settings
→ Variables and Secrets
→ Add
```

다음 값을 등록합니다.

### 비밀 변수

```text
이름: GEMINI_API_KEY
형식: Secret
값: Google AI Studio에서 발급한 실제 API 키
```

### 일반 변수

```text
이름: GEMINI_MODEL
값: gemini-3.5-flash
```

```text
이름: MAX_REQUESTS_PER_10_MINUTES
값: 40
```

Production과 Preview 환경을 모두 사용할 경우 두 환경에 같은 값을 등록합니다.
API 키를 저장한 뒤 새 배포를 한 번 실행합니다.

---

## 4. 연결 확인

배포 주소가 다음과 같다고 가정합니다.

```text
https://dokdo-diplomacy-gemini.pages.dev
```

먼저 다음 주소를 엽니다.

```text
https://dokdo-diplomacy-gemini.pages.dev/api/health
```

정상이면 다음과 비슷하게 표시됩니다.

```json
{
  "ok": true,
  "aiReady": true,
  "provider": "Google Gemini",
  "model": "gemini-3.5-flash",
  "platform": "Cloudflare Pages Functions"
}
```

`aiReady`가 `false`이면 `GEMINI_API_KEY` Secret이 없거나 새 배포가 적용되지 않은 상태입니다.

그다음 기본 주소를 열어 학생 이름 또는 별명을 입력하고 대화를 시험합니다.

---

## 5. 나중에 수정하기

GitHub에서 `public/index.html`을 수정하고 Commit하면 Cloudflare Pages가 자동으로 다시 배포합니다.

API 동작을 수정하려면 다음 파일을 편집합니다.

```text
functions/api/diplomat.js
```

---

## 보안 및 수업 운영 주의

- API 키를 HTML, JavaScript 화면 코드, GitHub 저장소에 넣지 않습니다.
- 학생에게는 실명 대신 별명 또는 번호 사용을 권장합니다.
- 전화번호, 집 주소, 이메일, 계정 정보, 사진 등을 입력하지 않도록 안내합니다.
- `MAX_REQUESTS_PER_10_MINUTES`는 간단한 보조 제한입니다. 공개 주소를 널리 배포할 경우 Cloudflare Rate Limiting 또는 Turnstile 같은 추가 보호를 검토하세요.
- Gemini 사용료와 할당량은 Google 계정의 설정을 따릅니다.

## 로컬 선택 테스트

Node.js가 설치되어 있으면 구문을 확인할 수 있습니다.

```bash
npm run check
```

Wrangler로 실제 로컬 실행을 하려면 `.dev.vars.example`을 `.dev.vars`로 복사하고 실제 키를 입력한 뒤 다음을 실행합니다.

```bash
npx wrangler pages dev public
```

`.dev.vars`는 `.gitignore`에 포함되어 있으므로 GitHub에 올리지 않습니다.
