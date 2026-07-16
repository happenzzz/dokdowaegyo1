const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MAX_BODY_CHARS = 30_000;
const WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 40;
const rateBuckets = new Map();

export async function onRequestPost({ request, env }) {
  try {
    const sameOriginError = checkSameOrigin(request);
    if (sameOriginError) return jsonError(403, sameOriginError);

    if (!checkRateLimit(request, env)) {
      return jsonError(429, "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.", {
        "Retry-After": "60",
      });
    }

    const apiKey = env.GEMINI_API_KEY || "";
    if (!apiKey) {
      return jsonError(503, "Cloudflare Pages에 GEMINI_API_KEY Secret이 설정되지 않았습니다.");
    }

    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_CHARS) {
      return jsonError(413, "입력 내용이 비어 있거나 너무 깁니다.");
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonError(400, "요청 형식이 올바르지 않습니다.");
    }

    const validated = validatePayload(body);
    if (!validated.ok) return jsonError(400, validated.error);

    const result = await callGemini(validated.value, apiKey, env);
    return Response.json(result, {
      headers: responseHeaders({ "Cache-Control": "no-store" }),
    });
  } catch (error) {
    console.error("[diplomat-api]", safeLogMessage(error));
    return jsonError(500, "Gemini가 답변을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
}

export function onRequestGet() {
  return jsonError(405, "이 주소는 웹앱의 POST 요청에만 사용합니다.", { Allow: "POST" });
}

function checkSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return null;

  try {
    return new URL(origin).host === new URL(request.url).host
      ? null
      : "허용되지 않은 사이트에서 보낸 요청입니다.";
  } catch {
    return "요청 출처를 확인할 수 없습니다.";
  }
}

function clientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

function checkRateLimit(request, env) {
  const configured = Number.parseInt(env.MAX_REQUESTS_PER_10_MINUTES || "", 10);
  const maxRequests = Number.isFinite(configured) && configured > 0
    ? Math.min(configured, 200)
    : DEFAULT_MAX_REQUESTS;

  const ip = clientIp(request);
  const now = Date.now();
  const bucket = rateBuckets.get(ip);

  if (!bucket || now - bucket.startedAt > WINDOW_MS) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    return true;
  }

  bucket.count += 1;

  if (rateBuckets.size > 500) {
    for (const [key, value] of rateBuckets) {
      if (now - value.startedAt > WINDOW_MS) rateBuckets.delete(key);
    }
  }

  return bucket.count <= maxRequests;
}

function validatePayload(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "요청 형식이 올바르지 않습니다." };
  }

  const name = cleanText(input.name, 12);
  const userText = cleanText(input.userText, 900);

  if (!name) return { ok: false, error: "이름 또는 별명이 없습니다." };
  if (userText.length < 8) return { ok: false, error: "답변을 조금 더 길게 써 주세요." };

  const messages = Array.isArray(input.messages)
    ? input.messages
        .slice(-10)
        .map((item) => ({
          role: item?.role === "student" ? "student" : "diplomat",
          text: cleanText(item?.text, 1_000),
        }))
        .filter((item) => item.text)
    : [];

  const hintUsage = Array.isArray(input.hintUsage)
    ? input.hintUsage
        .filter((value) => ["geography", "history", "claims"].includes(value))
        .slice(0, 3)
    : [];

  return {
    ok: true,
    value: {
      name,
      userText,
      messages,
      evaluation: sanitizeEvaluation(input.evaluation),
      hintUsage,
    },
  };
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

function sanitizeEvaluation(input) {
  const safe = input && typeof input === "object" ? input : {};
  const criteria = safe.criteria && typeof safe.criteria === "object" ? safe.criteria : {};
  const evidence = Array.isArray(safe.evidence)
    ? safe.evidence
        .slice(0, 12)
        .map((item) => ({
          id: cleanText(item?.id, 40),
          label: cleanText(item?.label, 70),
          field: cleanText(item?.field, 40),
        }))
        .filter((item) => item.id && item.label)
    : [];

  return {
    ready: Boolean(safe.ready),
    criteria: {
      evidence: Boolean(criteria.evidence),
      fields: Boolean(criteria.fields),
      logic: Boolean(criteria.logic),
      sentences: Boolean(criteria.sentences),
      respect: Boolean(criteria.respect),
    },
    evidence,
    fields: Array.isArray(safe.fields)
      ? safe.fields.map((value) => cleanText(value, 30)).filter(Boolean).slice(0, 6)
      : [],
    logicHits: safeInteger(safe.logicHits, 0, 20),
    completeSentences: safeInteger(safe.completeSentences, 0, 30),
  };
}

function safeInteger(value, minimum, maximum) {
  return Number.isFinite(value)
    ? Math.max(minimum, Math.min(maximum, Math.trunc(value)))
    : minimum;
}

async function callGemini(payload, apiKey, env) {
  const model = env.GEMINI_MODEL || "gemini-3.5-flash";

  const systemInstruction = `
당신은 대한민국 초등학교 4~5학년 독도교육 웹앱 속 '일본 외교관 사토'라는 가상 인물입니다.
학생이 독도가 대한민국 영토라는 근거를 찾고, 논리적인 완전한 문장으로 설명하도록 돕습니다.

반드시 지킬 원칙:
1. 한국어로, 초등학교 4~5학년이 이해할 수 있는 쉬운 말과 2~4개의 짧은 문장으로 답합니다.
2. 일본 측 내용은 '일본 정부는 ~라고 주장합니다'처럼 주장임을 분명히 표시합니다.
3. 날짜, 문헌, 조약, 지리 정보 등 확인되지 않은 사실을 새로 만들지 않습니다.
4. 학생이 제시한 근거 하나를 구체적으로 인정한 뒤, 앱 평가에서 아직 부족한 한 가지에만 초점을 맞춰 질문합니다.
5. 이름 또는 별명 외의 개인정보를 묻지 않습니다. 주소, 전화번호, 계정, 사진을 요구하지 않습니다.
6. 국적이나 사람을 낮추는 표현이 있으면, 그런 표현 대신 사실과 자료로 다시 말하도록 차분히 안내합니다.
7. app_evaluation.ready가 false이면 절대로 임무 성공을 선언하지 않습니다.
8. app_evaluation.ready가 true이면 더 논쟁하지 않고 다음 뜻을 자연스럽게 포함합니다. '이제 일본에 돌아가 독도가 대한민국 영토라는 근거를 설명하고, 평화로운 대화를 이어 가겠습니다.'
9. 합격 여부는 app_evaluation을 그대로 따릅니다. 학생 글을 별도로 합격 또는 불합격 판정하지 않습니다.
10. 정치적 선동, 혐오, 위협 표현을 만들지 않습니다.
`.trim();

  const classroomInput = JSON.stringify({
    classroom_context: {
      subject: "독도가 대한민국 영토임을 근거로 설명하기",
      grade: "초등 4~5학년",
      roleplay_notice: "실제 외교관의 발언이 아닌 학습용 가상 역할극",
    },
    student_name_or_nickname: payload.name,
    latest_student_message: payload.userText,
    recent_messages: payload.messages,
    app_evaluation: payload.evaluation,
    hints_opened: payload.hintUsage,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(GEMINI_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: classroomInput,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              reply: { type: "string" },
              acknowledgedEvidence: {
                type: "array",
                items: { type: "string" },
              },
              nextFocus: { type: "string" },
            },
            required: ["reply", "acknowledgedEvidence", "nextFocus"],
          },
        },
        generation_config: {
          temperature: 0.35,
          thinking_level: "low",
          max_output_tokens: 320,
        },
      }),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const providerMessage = cleanText(data?.error?.message, 300);
      const error = new Error(providerMessage || `Gemini API 오류 (${response.status})`);
      error.statusCode = response.status;
      throw error;
    }

    const outputText = extractOutputText(data);
    if (!outputText) throw new Error("Gemini 응답에 텍스트가 없습니다.");

    const parsed = parseStructuredReply(outputText);
    const reply = cleanText(parsed.reply, 700);
    if (!reply) throw new Error("Gemini 응답 형식이 올바르지 않습니다.");

    return {
      reply,
      acknowledgedEvidence: Array.isArray(parsed.acknowledgedEvidence)
        ? parsed.acknowledgedEvidence.map((item) => cleanText(item, 80)).filter(Boolean).slice(0, 5)
        : [],
      nextFocus: cleanText(parsed.nextFocus, 180),
      model,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function extractOutputText(data) {
  if (!data || !Array.isArray(data.steps)) return "";

  return data.steps
    .filter((step) => step?.type === "model_output" && Array.isArray(step.content))
    .flatMap((step) => step.content)
    .filter((content) => content?.type === "text" && typeof content.text === "string")
    .map((content) => content.text)
    .join("")
    .trim();
}

function parseStructuredReply(text) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    return {
      reply: cleaned,
      acknowledgedEvidence: [],
      nextFocus: "",
    };
  }
}

function responseHeaders(extra = {}) {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...extra,
  };
}

function jsonError(status, message, extraHeaders = {}) {
  return Response.json(
    { error: message },
    {
      status,
      headers: responseHeaders({ "Cache-Control": "no-store", ...extraHeaders }),
    },
  );
}

function safeLogMessage(error) {
  if (error?.name === "AbortError") return "Gemini 요청 시간 초과";
  return cleanText(error?.message || "알 수 없는 오류", 300);
}
