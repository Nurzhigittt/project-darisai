from __future__ import annotations

import httpx
import pytest
from app.axiom.llm import FakeLLMClient, LLMError, OpenAICompatibleLLMClient

from tests.conftest import make_settings


def _settings(**overrides: object):
    values = {
        "axiom_llm_provider": "openai_compatible",
        "axiom_llm_api_key": "test-key",
        "axiom_llm_base_url": "https://llm.example/v1",
        "axiom_llm_model": "test-model",
        "axiom_llm_max_retries": 0,
    }
    values.update(overrides)
    return make_settings(**values)


async def test_completion_parses_json_and_records_usage() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/chat/completions")
        assert "test-key" in request.headers["authorization"]
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"text": "grounded"}'}}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 3},
            },
        )

    client = OpenAICompatibleLLMClient(
        _settings(), transport=httpx.MockTransport(handler)
    )
    result = await client.complete_json(system_prompt="system", user_prompt="user")
    assert result == {"text": "grounded"}
    assert client.usage.input_tokens == 12
    assert client.usage.output_tokens == 3


async def test_provider_error_is_sanitized() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "bad key"})

    client = OpenAICompatibleLLMClient(
        _settings(), transport=httpx.MockTransport(handler)
    )
    with pytest.raises(LLMError) as error:
        await client.complete_json(system_prompt="system", user_prompt="user")
    assert error.value.code == "LLM_PROVIDER_ERROR"
    assert "key" not in str(error.value).lower()


async def test_ollama_uses_local_endpoint_without_cloud_key() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "http://127.0.0.1:11434/v1/chat/completions"
        assert "authorization" not in request.headers
        payload = __import__("json").loads(request.read())
        assert payload["model"] == "qwen2.5:1.5b"
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"text": "local"}'}}]},
        )

    client = OpenAICompatibleLLMClient(
        _settings(
            axiom_llm_provider="ollama",
            axiom_llm_api_key="",
            axiom_local_llm_base_url="http://127.0.0.1:11434/v1",
            axiom_local_llm_model="qwen2.5:1.5b",
        ),
        transport=httpx.MockTransport(handler),
    )
    assert await client.complete_json(system_prompt="system", user_prompt="user") == {"text": "local"}


async def test_fake_drafts_speak_the_lecture_language() -> None:
    client = FakeLLMClient()
    segment = '<segment id="s1" start_ms="0" end_ms="9000">Давление падает там, где скорость растёт.</segment>'
    russian = await client.complete_json(
        system_prompt="BriefNext generation",
        user_prompt=segment + '\n<task_input>{"kind": "brief_next", "language": "ru"}</task_input>',
    )
    assert russian["headline"] == "Разбор лекции — Давление падает там, где скорость растёт."
    concepts = russian["concepts"]
    assert isinstance(concepts, list)
    assert concepts[0]["detail"] == "По фрагменту лекции: Давление падает там, где скорость растёт."

    kazakh = await client.complete_json(
        system_prompt="socratic tutor",
        user_prompt=segment + '\n<task_input>{"language": "kk", "stage": "question"}</task_input>',
    )
    assert kazakh["text"].startswith("Мұны өз сөзіңізбен қалай түсіндірер едіңіз:")
    assert "Давление падает там, где скорость растёт" in kazakh["text"]

    unnamed = await client.complete_json(system_prompt="handoff generation", user_prompt=segment)
    assert unnamed["headline"] == "Lecture review — Давление падает там, где скорость растёт."
