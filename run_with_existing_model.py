"""Run one local competition server using the previous project's model config.

Explicit opt-in launcher: reads only LLM_* entries from the previous project's
.env into this process. Does not copy the key to this project's files or log it.
"""

import os
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
SOURCE_ENV = ROOT.parents[2] / "research_agent_mvp" / ".env"
ALLOWED = {
    "LLM_CHAT_ENDPOINT", "LLM_MODEL", "LLM_API_KEY",
    "LLM_INPUT_USD_PER_MILLION", "LLM_OUTPUT_USD_PER_MILLION",
}


def load_previous_model():
    if not SOURCE_ENV.is_file():
        raise RuntimeError("上一项目的模型配置文件不存在；参赛版仍可用离线模式运行")
    variables = {}
    for raw in SOURCE_ENV.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if key in ALLOWED:
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            variables[key] = value
    if not all(variables.get(key) for key in (
            "LLM_CHAT_ENDPOINT", "LLM_MODEL", "LLM_API_KEY")):
        raise RuntimeError("上一项目缺少完整的 LLM 模型端点、模型名或密钥")
    endpoint = urlparse(variables["LLM_CHAT_ENDPOINT"])
    if endpoint.scheme != "https" or not endpoint.hostname:
        raise RuntimeError("已有模型端点不是有效 HTTPS 地址；拒绝转发密钥")
    for key, value in variables.items():
        os.environ[key] = value
    # Never print endpoint URL, the credential or environment variables.
    print("SourceLab Learn: reusing the previous project's model configuration "
          "in process memory only; model calls require explicit confirmation.", flush=True)


if __name__ == "__main__":
    load_previous_model()
    import app
    app.serve(host="127.0.0.1", port=8783)
