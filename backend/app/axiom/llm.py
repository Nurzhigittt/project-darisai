from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from app.config import Settings
from app.redis_client import RedisClient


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
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None,
        state: RedisClient | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._semaphore = asyncio.Semaphore(settings.axiom_llm_concurrency)
        self.usage = LLMUsage()
        self._state = state

    async def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        timeout_seconds: float = 8.0,
    ) -> dict[str, object]:
        local = self._settings.axiom_llm_provider == "ollama"
        input_size = len(system_prompt.encode()) + len(user_prompt.encode())
        if input_size > self._settings.axiom_llm_max_input_chars * 4:
            raise LLMError("LLM_INPUT_LIMIT", "The language model input is too large.")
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
        elif self._settings.axiom_llm_streaming:
            body["stream"] = True
            body["stream_options"] = {"include_usage": True}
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
                if self._state is not None:
                    # Reserve a conservative byte-based upper bound per attempt.
                    # No refund on cancellation/failure prevents budget bypass.
                    key = "daris:ai:tokens:" + datetime.now(UTC).strftime("%Y-%m-%d")
                    reserved = int(await self._state.client.incrby(
                        key, input_size + int(str(body["max_tokens"])) + 256
                    ))
                    await self._state.client.expire(key, 86_400)
                    if reserved > self._settings.axiom_daily_token_budget:
                        raise LLMError("AI_TOKEN_BUDGET", "The daily AI token budget is exhausted.")
                started = time.perf_counter()
                try:
                    async with httpx.AsyncClient(
                        timeout=timeout, transport=self._transport
                    ) as client:
                        if body.get("stream"):
                            payload = await self._stream_json(client, url, headers, body, timeout)
                            response = None
                        else:
                            response = await client.post(url, headers=headers, json=body)
                    self.usage.calls += 1
                    if response is not None and (response.status_code == 429 or response.status_code >= 500):
                        raise LLMError(
                            "LLM_UNAVAILABLE", "The language model is temporarily unavailable."
                        )
                    if response is not None and response.status_code >= 400:
                        raise LLMError(
                            "LLM_PROVIDER_ERROR", "The language model rejected the request."
                        )
                    if response is not None:
                        payload = response.json()
                    choice = payload["choices"][0]["message"]["content"]
                    usage = payload.get("usage") or {}
                    self.usage.input_tokens += int(usage.get("prompt_tokens") or 0)
                    self.usage.output_tokens += int(usage.get("completion_tokens") or 0)
                    if self._state is not None:
                        day = datetime.now(UTC).strftime("%Y-%m-%d")
                        for name in ("prompt_tokens", "completion_tokens"):
                            usage_key = f"daris:ai:usage:{day}:{name}"
                            await self._state.client.incrby(usage_key, int(usage.get(name) or 0))
                            await self._state.client.expire(usage_key, 86_400)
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
                if self.usage.calls and time.perf_counter() - started > timeout:
                    break
        if isinstance(last_error, LLMError):
            raise last_error
        if isinstance(last_error, (asyncio.TimeoutError, httpx.TimeoutException)):
            raise LLMError("LLM_TIMEOUT", "The language model timed out.")
        raise LLMError("LLM_PROVIDER_ERROR", "The language model failed to produce JSON.")

    @staticmethod
    async def _stream_json(
        client: httpx.AsyncClient, url: str, headers: dict[str, str],
        body: dict[str, object], timeout: float,
    ) -> dict[str, Any]:
        parts: list[str] = []
        usage: dict[str, Any] = {}
        size = 0
        completed = False
        async with asyncio.timeout(timeout), client.stream("POST", url, headers=headers, json=body) as response:
            if response.status_code >= 400:
                raise LLMError("LLM_PROVIDER_ERROR", "The language model rejected the request.")
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    completed = True
                    break
                chunk = json.loads(data)
                if chunk.get("usage"):
                    usage = chunk["usage"]
                for choice in chunk.get("choices", []):
                    delta = choice.get("delta", {}).get("content") or ""
                    size += len(delta.encode())
                    if size > 262_144:
                        raise LLMError("LLM_OUTPUT_LIMIT", "The language model output is too large.")
                    parts.append(delta)
        if not completed:
            raise LLMError("LLM_STREAM_TRUNCATED", "The language model stream was interrupted.")
        return {"choices": [{"message": {"content": "".join(parts)}}], "usage": usage}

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


class FakeLLMClient:
    """Test-only deterministic client. Never selected by production configuration."""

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

        match = re.search(
            r'<segment id="([^"]+)" start_ms="(\d+)" end_ms="(\d+)">\s*(.*?)\s*</segment>',
            user_prompt,
            re.DOTALL,
        )
        segment_id = match.group(1) if match else "00000000-0000-0000-0000-000000000000"
        start_ms = int(match.group(2)) if match else 0
        end_ms = int(match.group(3)) if match else 1000
        quote = html.unescape(match.group(4)).strip()[:180] if match else "Lecture excerpt."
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
                        "concept_title": "Key concept",
                        "front": "How does this lecture idea apply?",
                        "quote": quote,
                        "segment_id": segment_id,
                        "start_ms": start_ms,
                        "end_ms": end_ms,
                        "difficulty": 1,
                    }
                ]
            }
        if "brief" in lower_sys or "handoff" in lower_sys:
            return {
                "headline": "Lecture review",
                "read_time_sec": 45,
                "concepts": [
                    {
                        "title": "Key concept",
                        "detail": f"Based on the lecture excerpt: {quote}",
                        "citations": [citation],
                    }
                ],
                "task": {
                    "title": "Seminar discussion",
                    "instructions": f"Discuss the excerpt: {quote}",
                    "duration_minutes": 15,
                    "grounded_in": [citation],
                },
            }
        if "mcq_generation" in user_prompt or '"stage": "mcq"' in user_prompt:
            return {
                "kind": "mcq",
                "text": "Which statement best matches this lecture excerpt?",
                "citations": [citation],
                "options": [
                    {"id": "a", "text": "It follows directly from the example."},
                    {"id": "b", "text": "It contradicts the lecture."},
                ],
                "stage_complete": False,
            }
        self._socratic_calls += 1
        if self._socratic_calls >= 2:
            return {
                "kind": "reflection",
                "text": "What changed in your understanding after reviewing this excerpt?",
                "citations": [citation],
                "options": [],
                "stage_complete": True,
            }
        return {
            "kind": "question",
            "text": "How would you explain this in your own words?",
            "citations": [citation],
            "options": [],
            "stage_complete": False,
        }


def build_llm_client(settings: Settings, state: RedisClient | None = None) -> OpenAICompatibleLLMClient | FakeLLMClient | None:
    if settings.axiom_llm_provider == "disabled":
        return None
    if settings.axiom_llm_provider == "ollama":
        return OpenAICompatibleLLMClient(settings, state=state)
    if settings.axiom_llm_provider == "fake":
        if settings.environment == "production":
            raise RuntimeError("Fake LLM is forbidden in production.")
        return FakeLLMClient()
    if not settings.axiom_llm_api_key:
        return None
    return OpenAICompatibleLLMClient(settings, state=state)
