from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass

import httpx

from app.config import Settings


class LLMError(RuntimeError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class LLMUsage:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    timeouts: int = 0
    failures: int = 0

    def as_dict(self) -> dict[str, int]:
        return {
            "calls": self.calls,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "timeouts": self.timeouts,
            "failures": self.failures,
        }


class OpenAICompatibleLLMClient:
    """Small, provider-independent JSON completion client.

    The API key is never included in errors or logs. This adapter supports an
    OpenAI-compatible chat-completions endpoint; it does not execute tools and
    has no web access.
    """

    def __init__(
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._semaphore = asyncio.Semaphore(settings.axiom_llm_concurrency)
        self.usage = LLMUsage()

    async def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        timeout_seconds: float = 8.0,
    ) -> dict[str, object]:
        local = self._settings.axiom_llm_provider == "ollama"
        if not local and not self._settings.axiom_llm_api_key:
            raise LLMError("LLM_NOT_CONFIGURED", "The language model is not configured.")
        base_url = (
            self._settings.axiom_local_llm_base_url
            if local
            else self._settings.axiom_llm_base_url
        )
        model = (
            self._settings.axiom_local_llm_model
            if local
            else self._settings.axiom_llm_model
        )
        url = base_url.rstrip("/") + "/chat/completions"
        body: dict[str, object] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
            "max_tokens": (
                self._settings.axiom_local_llm_max_tokens
                if local
                else self._settings.axiom_llm_max_output_tokens
            ),
            "response_format": {"type": "json_object"},
        }
        if local:
            body["keep_alive"] = self._settings.axiom_local_llm_keep_alive
        if (
            self._settings.axiom_llm_disable_thinking
            and "deepseek" in self._settings.axiom_llm_base_url.lower()
        ):
            # DeepSeek reasoning tokens otherwise consume max_tokens and can
            # return an empty JSON body. This flag is provider-specific.
            body["thinking"] = {"type": "disabled"}
        headers = {"Content-Type": "application/json"}
        if not local:
            headers["Authorization"] = f"Bearer {self._settings.axiom_llm_api_key}"
        timeout = min(timeout_seconds, self._settings.axiom_llm_timeout_seconds)
        last_error: Exception | None = None
        async with self._semaphore:
            for attempt in range(self._settings.axiom_llm_max_retries + 1):
                started = time.perf_counter()
                try:
                    async with httpx.AsyncClient(
                        timeout=timeout, transport=self._transport
                    ) as client:
                        response = await client.post(url, headers=headers, json=body)
                    self.usage.calls += 1
                    if response.status_code == 429 or response.status_code >= 500:
                        raise LLMError(
                            "LLM_UNAVAILABLE", "The language model is temporarily unavailable."
                        )
                    if response.status_code >= 400:
                        raise LLMError(
                            "LLM_PROVIDER_ERROR", "The language model rejected the request."
                        )
                    payload = response.json()
                    choice = payload["choices"][0]["message"]["content"]
                    usage = payload.get("usage") or {}
                    self.usage.input_tokens += int(usage.get("prompt_tokens") or 0)
                    self.usage.output_tokens += int(usage.get("completion_tokens") or 0)
                    return self._parse_json(choice)
                except TimeoutError as exc:
                    self.usage.timeouts += 1
                    last_error = exc
                except httpx.TimeoutException as exc:
                    self.usage.timeouts += 1
                    last_error = exc
                except LLMError as exc:
                    self.usage.failures += 1
                    last_error = exc
                    if exc.code == "LLM_PROVIDER_ERROR":
                        break
                except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
                    self.usage.failures += 1
                    last_error = exc
                if attempt < self._settings.axiom_llm_max_retries:
                    await asyncio.sleep(0.35 * (2**attempt))
                if time.perf_counter() - started > timeout:
                    break
        if isinstance(last_error, LLMError):
            raise last_error
        if isinstance(last_error, (asyncio.TimeoutError, httpx.TimeoutException)):
            raise LLMError("LLM_TIMEOUT", "The language model timed out.")
        raise LLMError("LLM_PROVIDER_ERROR", "The language model failed to produce JSON.")

    @staticmethod
    def _parse_json(content: object) -> dict[str, object]:
        if not isinstance(content, str):
            raise ValueError("LLM content is not text")
        cleaned = content.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.removeprefix("```json").removeprefix("```")
            cleaned = cleaned.rsplit("```", 1)[0].strip()
        # Some providers prepend a short explanation even when JSON mode is
        # requested. Extract the first object rather than accepting prose.
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("LLM response contains no JSON object")
        parsed = json.loads(cleaned[start : end + 1])
        if not isinstance(parsed, dict):
            raise ValueError("LLM response is not a JSON object")
        return parsed


# The fake client's canned wording, in the lecture's language: a Russian or Kazakh
# lecture should not show students English scaffolding even in local test mode.
_FAKE_TEXT: dict[str, dict[str, str]] = {
    "en": {
        "excerpt": "Lecture excerpt.",
        "concept": "Key concept",
        "card_front": "How does this lecture idea apply?",
        "headline": "Lecture review",
        "detail": "Based on the lecture excerpt: {quote}",
        "task_title": "Seminar discussion",
        "task_instructions": "Discuss the excerpt: {quote}",
        "mcq": "Which statement best matches this lecture excerpt?",
        "option_a": "It follows directly from the example.",
        "option_b": "It contradicts the lecture.",
        "reflection": "What changed in your understanding after reviewing this excerpt?",
        "question": "How would you explain this in your own words?",
    },
    "ru": {
        "excerpt": "Фрагмент лекции.",
        "concept": "Ключевая идея",
        "card_front": "Как применить эту идею из лекции?",
        "headline": "Разбор лекции",
        "detail": "По фрагменту лекции: {quote}",
        "task_title": "Обсуждение на семинаре",
        "task_instructions": "Обсудите фрагмент: {quote}",
        "mcq": "Какое утверждение лучше всего соответствует этому фрагменту лекции?",
        "option_a": "Оно прямо следует из примера.",
        "option_b": "Оно противоречит лекции.",
        "reflection": "Что изменилось в вашем понимании после разбора этого фрагмента?",
        "question": "Как бы вы объяснили это своими словами?",
    },
    "kk": {
        "excerpt": "Дәріс үзіндісі.",
        "concept": "Негізгі ұғым",
        "card_front": "Дәрістегі бұл идея қалай қолданылады?",
        "headline": "Дәріске шолу",
        "detail": "Дәріс үзіндісі бойынша: {quote}",
        "task_title": "Семинардағы талқылау",
        "task_instructions": "Үзіндіні талқылаңыз: {quote}",
        "mcq": "Дәріс үзіндісіне қай тұжырым ең жақсы сәйкес келеді?",
        "option_a": "Ол мысалдан тікелей шығады.",
        "option_b": "Ол дәріске қайшы келеді.",
        "reflection": "Осы үзіндіні талдағаннан кейін түсінігіңізде не өзгерді?",
        "question": "Мұны өз сөзіңізбен қалай түсіндірер едіңіз?",
    },
}


def _fake_text(user_prompt: str) -> dict[str, str]:
    """Pick the canned wording for the language the prompt's task input names."""
    import re

    match = re.search(r'"language"\s*:\s*"([a-z]{2})"', user_prompt)
    return _FAKE_TEXT.get(match.group(1) if match else "en", _FAKE_TEXT["en"])


class FakeLLMClient:
    """Test-only deterministic client. Never selected by production configuration.

    It cites the first `<document_page>` block when the prompt has one, otherwise
    the first `<segment>` block.
    """

    def __init__(self, response: dict[str, object] | None = None) -> None:
        self.response = response
        self.calls = 0
        self._socratic_calls = 0

    async def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        timeout_seconds: float = 4.0,
    ) -> dict[str, object]:
        import html
        import re

        self.calls += 1
        if self.response is not None:
            return dict(self.response)
        if "groundedness judge" in system_prompt:
            return {"score": 1.0, "supported": [], "unsupported": []}
        if "answer-leakage judge" in system_prompt:
            return {"leak": False, "reasons": []}
        text = _fake_text(user_prompt)

        document = re.search(
            r'<document_page id="([^"]+)" material_id="([^"]+)" page="(\d+)">'
            r"\s*(.*?)\s*</document_page>",
            user_prompt,
            re.DOTALL,
        )
        citation: dict[str, object]
        if document:
            quote = html.unescape(document.group(4)).strip()[:180]
            citation = {
                "kind": "document",
                "segment_id": document.group(1),
                "material_id": document.group(2),
                "page": int(document.group(3)),
                "quote": quote,
            }
        else:
            match = re.search(
                r'<segment id="([^"]+)" start_ms="(\d+)" end_ms="(\d+)">\s*(.*?)\s*</segment>',
                user_prompt,
                re.DOTALL,
            )
            segment_id = match.group(1) if match else "00000000-0000-0000-0000-000000000000"
            start_ms = int(match.group(2)) if match else 0
            end_ms = int(match.group(3)) if match else 1000
            quote = html.unescape(match.group(4)).strip()[:180] if match else text["excerpt"]
            citation = {
                "segment_id": segment_id,
                "start_ms": start_ms,
                "end_ms": end_ms,
                "quote": quote,
            }
        lower_sys = system_prompt.lower()
        if (
            '"cards"' in system_prompt
            or "flashcard" in lower_sys
            or '"student_note"' in user_prompt
        ):
            moment_match = re.search(r'"moment_id"\s*:\s*"([^"]+)"', user_prompt)
            moment_id = moment_match.group(1) if moment_match else "moment"
            return {
                "cards": [
                    {
                        "moment_id": moment_id,
                        "concept_title": quote[:150],
                        "front": f"«{quote}»?",
                        **citation,
                        "difficulty": 1,
                    }
                ]
            }
        if "brief" in lower_sys or "handoff" in lower_sys:
            return {
                "headline": f"{text['headline']} — {quote[:150]}",
                "read_time_sec": 45,
                "concepts": [
                    {
                        "title": quote[:150],
                        "detail": text["detail"].format(quote=quote),
                        "citations": [citation],
                    }
                ],
                "task": {
                    "title": quote[:150],
                    "instructions": text["task_instructions"].format(quote=quote),
                    "duration_minutes": 15,
                    "grounded_in": [citation],
                },
            }
        if "mcq_generation" in user_prompt or '"stage": "mcq"' in user_prompt:
            return {
                "kind": "mcq",
                "text": f"{text['mcq'].rstrip('?')}: {quote.rstrip('?!.')}?"[:1_200],
                "citations": [citation],
                "options": [
                    {"id": "a", "text": text["option_a"]},
                    {"id": "b", "text": text["option_b"]},
                ],
                "stage_complete": False,
            }
        self._socratic_calls += 1
        if self._socratic_calls >= 2:
            return {
                "kind": "reflection",
                "text": f"{text['reflection'].rstrip('?')}: {quote.rstrip('?!.')}?"[:1_200],
                "citations": [citation],
                "options": [],
                "stage_complete": True,
            }
        return {
            "kind": "question",
            "text": f"{text['question'].rstrip('?')}: {quote.rstrip('?!.')}?"[:1_200],
            "citations": [citation],
            "options": [],
            "stage_complete": False,
        }


def build_llm_client(settings: Settings) -> OpenAICompatibleLLMClient | FakeLLMClient | None:
    if settings.axiom_llm_provider == "disabled":
        return None
    if settings.axiom_llm_provider == "ollama":
        return OpenAICompatibleLLMClient(settings)
    if settings.axiom_llm_provider == "fake":
        if settings.environment == "production":
            raise RuntimeError("Fake LLM is forbidden in production.")
        return FakeLLMClient()
    if not settings.axiom_llm_api_key:
        return None
    return OpenAICompatibleLLMClient(settings)
