"""
Mock LLM Server (Python standard library http.server)
Zero external dependencies.

Supports multi-provider protocol emulation:
- Ollama (/api/tags, /api/chat, /api/generate)
- OpenAI / LMStudio / OpenRouter / Custom (/v1/models, /v1/chat/completions)
- Anthropic (/v1/models, /v1/messages)
- Gemini (/v1beta/models, /models/...:streamGenerateContent)

Features:
- Streaming SSE & NDJSON chunks with configurable delay
- Thinking tags & reasoning deltas (<think>...</think>, reasoning_content)
- Tool call streaming deltas
- Connection abort / cancellation tracking
- Health probes and provider discovery
- Dynamic configuration & error simulation via /mock/configure
"""

import argparse
import json
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse


class MockLlmState:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        with self.lock:
            self.total_requests = 0
            self.active_streams = 0
            self.completed_streams = 0
            self.aborted_streams = 0
            self.requests_by_endpoint = {}
            self.abort_log = []
            self.config = {
                "default_delay_ms": 15,
                "forced_error_code": None,
                "forced_error_message": None,
                "simulated_latency_ms": 0,
                "hang_forever": False,
                "drop_connection_after_chunks": 0,
            }

    def record_request(self, endpoint):
        with self.lock:
            self.total_requests += 1
            self.requests_by_endpoint[endpoint] = self.requests_by_endpoint.get(endpoint, 0) + 1

    def start_stream(self):
        with self.lock:
            self.active_streams += 1

    def end_stream(self, completed=True, stream_id=None, chunks_sent=0, provider="unknown"):
        with self.lock:
            if self.active_streams > 0:
                self.active_streams -= 1
            if completed:
                self.completed_streams += 1
            else:
                self.aborted_streams += 1
                self.abort_log.append({
                    "id": stream_id,
                    "timestamp": int(time.time() * 1000),
                    "chunksSent": chunks_sent,
                    "provider": provider,
                })

    def get_stats(self):
        with self.lock:
            return {
                "totalRequests": self.total_requests,
                "activeStreams": self.active_streams,
                "completedStreams": self.completed_streams,
                "abortedStreams": self.aborted_streams,
                "requestsByEndpoint": dict(self.requests_by_endpoint),
            }

    def get_aborts(self):
        with self.lock:
            return list(self.abort_log)


SERVER_STATE = MockLlmState()


class MockLlmRequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Suppress noisy standard logging during test runs
        pass

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS, PUT, DELETE")
        self.send_header("Access-Control-Allow-Headers", "*")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def send_json(self, status_code, data):
        payload = json.dumps(data).encode("utf-8")
        self.send_response(status_code)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def read_json_body(self):
        content_len = int(self.headers.get("Content-Length", 0))
        if content_len <= 0:
            return {}
        raw = self.rfile.read(content_len).decode("utf-8")
        try:
            return json.loads(raw)
        except Exception:
            return {"rawText": raw}

    def do_GET(self):
        parsed = urlparse(self.path)
        pathname = parsed.path
        SERVER_STATE.record_request(pathname)

        # Health & stats
        if pathname in ("/health", "/api/health"):
            return self.send_json(200, {"status": "ok", "stats": SERVER_STATE.get_stats()})

        if pathname == "/mock/stats":
            return self.send_json(200, SERVER_STATE.get_stats())

        if pathname == "/mock/aborts":
            return self.send_json(200, SERVER_STATE.get_aborts())

        # Ollama tags
        if pathname in ("/api/tags", "/tags"):
            return self.send_json(200, {
                "models": [
                    {"name": "llama3:latest", "details": {"parameter_size": "8B", "family": "llama"}},
                    {"name": "mistral:latest", "details": {"parameter_size": "7B", "family": "mistral"}},
                    {"name": "qwen2.5:latest", "details": {"parameter_size": "14B", "family": "qwen"}},
                    {"name": "deepseek-r1:latest", "details": {"parameter_size": "8B", "family": "deepseek"}},
                ]
            })

        # OpenAI / LMStudio / OpenRouter models
        if pathname in ("/v1/models", "/models", "/api/v1/models", "/api/models"):
            return self.send_json(200, {
                "object": "list",
                "data": [
                    {"id": "gpt-4o", "object": "model", "name": "GPT-4o", "owned_by": "openai"},
                    {"id": "gpt-4o-mini", "object": "model", "name": "GPT-4o Mini", "owned_by": "openai"},
                    {"id": "o1", "object": "model", "name": "o1", "owned_by": "openai"},
                    {"id": "deepseek-r1", "object": "model", "name": "DeepSeek R1", "owned_by": "deepseek"},
                    {"id": "claude-3-7-sonnet", "object": "model", "name": "Claude 3.7 Sonnet", "owned_by": "anthropic"},
                ]
            })

        # Gemini models
        if pathname in ("/v1beta/models", "/models"):
            return self.send_json(200, {
                "models": [
                    {"name": "models/gemini-2.0-flash", "displayName": "Gemini 2.0 Flash"},
                    {"name": "models/gemini-2.0-flash-lite", "displayName": "Gemini 2.0 Flash Lite"},
                    {"name": "models/gemini-1.5-pro", "displayName": "Gemini 1.5 Pro"},
                ]
            })

        return self.send_json(404, {"error": f"Not found: {pathname}"})

    def do_POST(self):
        parsed = urlparse(self.path)
        pathname = parsed.path
        SERVER_STATE.record_request(pathname)
        body = self.read_json_body()

        # Mock control
        if pathname == "/mock/reset":
            SERVER_STATE.reset()
            return self.send_json(200, {"success": True})

        if pathname == "/mock/configure":
            with SERVER_STATE.lock:
                SERVER_STATE.config.update(body)
            return self.send_json(200, {"success": True, "config": SERVER_STATE.config})

        # Simulated errors/latency
        cfg = SERVER_STATE.config
        if cfg.get("simulated_latency_ms", 0) > 0:
            time.sleep(cfg["simulated_latency_ms"] / 1000.0)

        if cfg.get("forced_error_code"):
            return self.send_json(
                cfg["forced_error_code"],
                {"error": cfg.get("forced_error_message") or "Simulated Server Error"}
            )

        if cfg.get("hang_forever"):
            while True:
                time.sleep(10)

        # Provider routing
        if pathname == "/api/chat":
            return self.handle_ollama_chat(body)

        if pathname == "/api/generate":
            return self.handle_ollama_generate(body)

        if pathname in ("/v1/chat/completions", "/chat/completions"):
            return self.handle_openai_chat(body)

        if pathname in ("/v1/messages", "/messages"):
            return self.handle_anthropic_messages(body)

        if ":streamGenerateContent" in pathname or ":generateContent" in pathname:
            return self.handle_gemini_generate(body, pathname)

        return self.send_json(404, {"error": f"Endpoint not found: {pathname}"})

    def handle_ollama_chat(self, body):
        is_stream = body.get("stream", True)
        model = body.get("model", "llama3:latest")
        messages = body.get("messages", [])
        last_msg = messages[-1].get("content", "") if messages else "Hello"
        prompt_text = last_msg if isinstance(last_msg, str) else json.dumps(last_msg)
        has_thinking = "think" in prompt_text.lower() or "reason" in prompt_text.lower()

        if not is_stream:
            return self.send_json(200, {
                "model": model,
                "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "message": {
                    "role": "assistant",
                    "content": "<think>Analyzing request...</think> Complete response from Ollama." if has_thinking else "Complete response from Ollama."
                },
                "done": True,
                "prompt_eval_count": 12,
                "eval_count": 24
            })

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()

        SERVER_STATE.start_stream()
        stream_id = f"ollama-{int(time.time()*1000)}"
        chunks_sent = 0
        aborted = False

        tokens = []
        if has_thinking:
            tokens.append("<think>Thinking in Ollama...")
            tokens.append(" Processing step-by-step...</think>")
        tokens.extend(["Hello! ", "Streaming ", "tokens ", "from Mock Ollama."])

        delay = SERVER_STATE.config.get("default_delay_ms", 15) / 1000.0

        for t in tokens:
            try:
                time.sleep(delay)
                line = json.dumps({
                    "model": model,
                    "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "message": {"role": "assistant", "content": t},
                    "done": False,
                }) + "\n"
                self.wfile.write(line.encode("utf-8"))
                self.wfile.flush()
                chunks_sent += 1
            except (BrokenPipeError, ConnectionResetError, socket.error):
                aborted = True
                break

        if not aborted:
            try:
                done_line = json.dumps({
                    "model": model,
                    "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "message": {"role": "assistant", "content": ""},
                    "done": True,
                    "prompt_eval_count": 14,
                    "eval_count": 30,
                }) + "\n"
                self.wfile.write(done_line.encode("utf-8"))
                self.wfile.flush()
            except Exception:
                aborted = True

        self.close_connection = True
        SERVER_STATE.end_stream(completed=not aborted, stream_id=stream_id, chunks_sent=chunks_sent, provider="ollama")

    def handle_ollama_generate(self, body):
        is_stream = body.get("stream", True)
        model = body.get("model", "llama3:latest")
        if not is_stream:
            return self.send_json(200, {
                "model": model,
                "response": "Generated Ollama response.",
                "done": True,
                "prompt_eval_count": 10,
                "eval_count": 20,
            })

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()

        SERVER_STATE.start_stream()
        aborted = False
        parts = ["Generate ", "token ", "stream ", "done."]
        delay = SERVER_STATE.config.get("default_delay_ms", 15) / 1000.0

        for p in parts:
            try:
                time.sleep(delay)
                line = json.dumps({"model": model, "response": p, "done": False}) + "\n"
                self.wfile.write(line.encode("utf-8"))
                self.wfile.flush()
            except Exception:
                aborted = True
                break

        if not aborted:
            try:
                done_line = json.dumps({"model": model, "response": "", "done": True, "prompt_eval_count": 10, "eval_count": 20}) + "\n"
                self.wfile.write(done_line.encode("utf-8"))
                self.wfile.flush()
            except Exception:
                aborted = True

        self.close_connection = True
        SERVER_STATE.end_stream(completed=not aborted, provider="ollama")

    def handle_openai_chat(self, body):
        is_stream = body.get("stream", False)
        model = body.get("model", "gpt-4o")
        messages = body.get("messages", [])
        last_msg = messages[-1].get("content", "") if messages else "Hello"
        prompt_text = last_msg if isinstance(last_msg, str) else json.dumps(last_msg)
        has_thinking = "think" in prompt_text.lower() or "reason" in prompt_text.lower() or "o1" in model or "r1" in model
        has_tool = "tool" in prompt_text.lower() or "search" in prompt_text.lower() or bool(body.get("tools"))

        if not is_stream:
            resp_msg = {"role": "assistant", "content": "Non-streaming OpenAI response."}
            if has_tool and body.get("tools"):
                resp_msg["tool_calls"] = [{
                    "id": "call_py_123",
                    "type": "function",
                    "function": {"name": body["tools"][0].get("function", {}).get("name", "search"), "arguments": '{"query":"slime"}'}
                }]
            return self.send_json(200, {
                "id": f"chatcmpl-{int(time.time()*1000)}",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": model,
                "choices": [{"index": 0, "message": resp_msg, "finish_reason": "tool_calls" if has_tool else "stop"}],
                "usage": {"prompt_tokens": 20, "completion_tokens": 30, "total_tokens": 50},
            })

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        SERVER_STATE.start_stream()
        stream_id = f"openai-{int(time.time()*1000)}"
        chunks_sent = 0
        aborted = False
        delay = SERVER_STATE.config.get("default_delay_ms", 15) / 1000.0

        def send_chunk(data_obj):
            nonlocal chunks_sent
            line = f"data: {json.dumps(data_obj)}\n\n"
            self.wfile.write(line.encode("utf-8"))
            self.wfile.flush()
            chunks_sent += 1

        try:
            # 1. Role chunk
            send_chunk({
                "id": stream_id,
                "object": "chat.completion.chunk",
                "created": int(time.time()),
                "model": model,
                "choices": [{"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}],
            })

            # 2. Thinking
            if has_thinking:
                for th in ["Synthesizing deep reasoning... ", "Analyzing context carefully."]:
                    time.sleep(delay)
                    send_chunk({
                        "id": stream_id,
                        "object": "chat.completion.chunk",
                        "created": int(time.time()),
                        "model": model,
                        "choices": [{"index": 0, "delta": {"reasoning_content": th}, "finish_reason": None}],
                    })

            # 3. Tool calls
            if has_tool and body.get("tools"):
                time.sleep(delay)
                send_chunk({
                    "id": stream_id,
                    "object": "chat.completion.chunk",
                    "created": int(time.time()),
                    "model": model,
                    "choices": [{
                        "index": 0,
                        "delta": {
                            "tool_calls": [{
                                "index": 0,
                                "id": "call_py_123",
                                "type": "function",
                                "function": {"name": body["tools"][0].get("function", {}).get("name", "search"), "arguments": '{"query": "slime"}'}
                            }]
                        },
                        "finish_reason": None
                    }]
                })

            # 4. Content
            for c in ["Hello ", "from ", "Mock ", "OpenAI ", "Python ", "stream!"]:
                time.sleep(delay)
                send_chunk({
                    "id": stream_id,
                    "object": "chat.completion.chunk",
                    "created": int(time.time()),
                    "model": model,
                    "choices": [{"index": 0, "delta": {"content": c}, "finish_reason": None}],
                })

            # 5. Done
            send_chunk({
                "id": stream_id,
                "object": "chat.completion.chunk",
                "created": int(time.time()),
                "model": model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls" if has_tool else "stop"}],
                "usage": {"prompt_tokens": 25, "completion_tokens": 40, "total_tokens": 65},
            })
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, socket.error):
            aborted = True

        self.close_connection = True
        SERVER_STATE.end_stream(completed=not aborted, stream_id=stream_id, chunks_sent=chunks_sent, provider="openai")

    def handle_anthropic_messages(self, body):
        is_stream = body.get("stream", False)
        model = body.get("model", "claude-3-7-sonnet-20250219")
        if not is_stream:
            return self.send_json(200, {
                "id": f"msg_{int(time.time()*1000)}",
                "type": "message",
                "role": "assistant",
                "model": model,
                "content": [{"type": "text", "text": "Non-streaming Anthropic response."}],
                "stop_reason": "end_turn",
                "usage": {"input_tokens": 25, "output_tokens": 15},
            })

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        SERVER_STATE.start_stream()
        aborted = False
        delay = SERVER_STATE.config.get("default_delay_ms", 15) / 1000.0

        def send_evt(event, data):
            line = f"event: {event}\ndata: {json.dumps(data)}\n\n"
            self.wfile.write(line.encode("utf-8"))
            self.wfile.flush()

        try:
            send_evt("message_start", {
                "type": "message_start",
                "message": {"id": f"msg_{int(time.time()*1000)}", "type": "message", "role": "assistant", "model": model, "usage": {"input_tokens": 30, "output_tokens": 1}}
            })
            send_evt("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}})

            for t in ["Hello ", "from ", "Mock ", "Anthropic!"]:
                time.sleep(delay)
                send_evt("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": t}})

            send_evt("content_block_stop", {"type": "content_block_stop", "index": 0})
            send_evt("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 20}})
            send_evt("message_stop", {"type": "message_stop", "usage": {"input_tokens": 30, "output_tokens": 21}})
        except Exception:
            aborted = True

        self.close_connection = True
        SERVER_STATE.end_stream(completed=not aborted, provider="anthropic")

    def handle_gemini_generate(self, body, pathname):
        is_stream = ":streamGenerateContent" in pathname
        if not is_stream:
            return self.send_json(200, {
                "candidates": [{"content": {"parts": [{"text": "Gemini non-streaming response."}], "role": "model"}, "finishReason": "STOP"}],
                "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 15, "totalTokenCount": 25},
            })

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        SERVER_STATE.start_stream()
        aborted = False
        delay = SERVER_STATE.config.get("default_delay_ms", 15) / 1000.0

        try:
            for p in ["Gemini ", "Python ", "stream ", "chunk."]:
                time.sleep(delay)
                chunk = f"data: {json.dumps({'candidates': [{'content': {'parts': [{'text': p}], 'role': 'model'}}]})}\n\n"
                self.wfile.write(chunk.encode("utf-8"))
                self.wfile.flush()
        except Exception:
            aborted = True

        self.close_connection = True
        SERVER_STATE.end_stream(completed=not aborted, provider="gemini")


def run_server(host="127.0.0.1", port=11434):
    server = ThreadingHTTPServer((host, port), MockLlmRequestHandler)
    print(f"[MockLLM:Python] Server running at http://{host}:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Mock LLM Server")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind")
    parser.add_argument("--port", type=int, default=11434, help="Port to listen on")
    args = parser.parse_args()
    run_server(host=args.host, port=args.port)
