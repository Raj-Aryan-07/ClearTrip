"""TripSplit Optional AI Suggestion & Pre-Fill API Proxy.

All core TripSplit requirements (routes, splits, rounding, late-joiner logic,
balances, and debt settlement) run 100% deterministically in the frontend/engine
with zero external API dependency.

This optional FastAPI service supports OpenRouter (primary) or Gemini (fallback):
  - /api/ai/plan-trip     : Suggest intermediate stops, travel modes, cost cuts & fun spots
  - /api/ai/parse-expense : Natural-language expense form pre-fill (user confirms)
  - /api/ai/narrate       : Conversational phrasing over pre-computed ledger JSON
  - /api/ai/stop-tips     : Optional stop suggestions (travel time, sights, local food)
  - /api/health           : Service health & AI configuration check

Security controls: HTTP security headers, IP sliding-window rate limiting,
Pydantic field bounds, prompt-injection sanitization, and silent fallback.
"""

from __future__ import annotations

import json
import math
import os
import re
import tempfile
import threading
import time
import unicodedata
from collections import defaultdict
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

load_dotenv()
_backend_env = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
if os.path.exists(_backend_env):
    load_dotenv(_backend_env, override=True)

APP_DEBUG = os.getenv("APP_DEBUG", "false").strip().lower() in ("1", "true", "yes")

app = FastAPI(
    title="TripSplit Optional AI Helper API",
    version="1.1.0",
    debug=APP_DEBUG,
    docs_url="/docs" if APP_DEBUG else None,
    redoc_url="/redoc" if APP_DEBUG else None,
    openapi_url="/openapi.json" if APP_DEBUG else None,
)

RATE_LIMIT_BUCKET: Dict[str, List[float]] = defaultdict(list)
MAX_AI_REQUESTS_PER_MINUTE = 45
MAX_API_REQUESTS_PER_MINUTE = 120

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"system\s+prompt",
    r"developer\s+mode",
    r"jailbreak",
    r"<script",
    r"javascript:",
    r"vbscript:",
    r"data:text/html",
    r"\bon[a-z]{2,15}\s*=",
]

VALID_CATEGORIES = {"stay", "food", "transport", "activities", "shopping", "other"}
VALID_MODES = {"car", "bus", "train", "flight", "bike", "walk"}
VALID_STYLES = {"budget", "balanced", "experience"}


def _normalize_mode(raw_mode: Any) -> str:
    txt = str(raw_mode or "car").lower().strip()
    if txt in VALID_MODES:
        return txt
    if any(k in txt for k in ("flight", "air", "plane")):
        return "flight"
    if any(k in txt for k in ("train", "rail", "express", "shatabdi")):
        return "train"
    if any(k in txt for k in ("bus", "volvo", "coach", "astc")):
        return "bus"
    if any(k in txt for k in ("bike", "scooter", "two-wheeler", "motor", "cycle")):
        return "bike"
    if any(k in txt for k in ("walk", "trek", "foot")):
        return "walk"
    return "car"


def sanitize_prompt_text(value: str) -> str:
    """Normalize NFKC, strip HTML tags & control characters, and reject XSS/prompt-injection payloads."""
    normalized = unicodedata.normalize("NFKC", value)
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", normalized).strip()
    lower = cleaned.lower()
    for pat in INJECTION_PATTERNS:
        if re.search(pat, lower):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Input rejected by safety filter.",
            )
    cleaned = re.sub(r"</?[a-zA-Z!][^<>]*>", "", cleaned).strip()
    return cleaned


def _extract_json_object(raw: str) -> Optional[Dict[str, Any]]:
    """Strip optional markdown code fences and parse the outermost JSON object."""
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        decoder = json.JSONDecoder()
        for idx, ch in enumerate(text):
            if ch != "{":
                continue
            try:
                parsed, _ = decoder.raw_decode(text, idx)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                continue
        return None


_TWIN_CITY_GROUPS = (
    {"siliguri", "new jalpaiguri", "njp"},
    {"delhi", "new delhi"},
    {"kolkata", "howrah"},
    {"mumbai", "navi mumbai", "thane"},
    {"pune", "pimpri"},
    {"hyderabad", "secunderabad"},
)


def _twin_group_key(stop_name: str) -> str:
    low = stop_name.strip().lower()
    for idx, group in enumerate(_TWIN_CITY_GROUPS):
        if any(re.search(rf"\b{re.escape(alias)}\b", low) for alias in group):
            return f"twin_{idx}"
    return f"city_{low}"


def _sanitize_unverified_schedule_claims(text: str) -> str:
    """Redact unverified 5-digit train codes, flight numbers, and exact clock times."""
    cleaned = str(text or "").strip()
    if not cleaned:
        return ""
    cleaned = re.sub(
        r"((?:₹|Rs\.?|INR|Rupees?|budget(?:\s+(?:is|was|of))?|allocated|total|worth|cost|spent|spend|fare|around|about)\s*)?\b(\d{5}(?:\s*/\s*\d{5})*)\b(\s*(?:INR|rupees?|budget|per|total)\b)?",
        lambda m: m.group(0) if (m.group(1) or m.group(3)) else "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\b(?:6E|AI|UK|SG|IX|QP|G8)[-\s]?\d{3,4}(?:\s*flights?)?\b",
        "flight",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\s*(?:AM|PM|hrs?)?\b",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned


def _extract_numeric_tokens(text: str) -> set[float]:
    nums: set[float] = set()
    for m in re.finditer(r"(\d[\d,]*(?:\.\d+)?)\s*(k)?\b", text, flags=re.IGNORECASE):
        try:
            val = float(m.group(1).replace(",", ""))
            if m.group(2):
                val *= 1000.0
            nums.add(round(val, 2))
        except ValueError:
            pass
    for m in re.finditer(r'"[a-zA-Z0-9_]*Minor"\s*:\s*(-?\d+)', text):
        try:
            minor_val = abs(float(m.group(1)))
            nums.add(round(minor_val / 100.0, 2))
        except ValueError:
            pass
    return nums


def _verify_narration_currency_numbers(
    ai_text: str,
    packet: Dict[str, Any],
    trip_overview: Optional[Dict[str, Any]],
    question: str,
    chat_history: List[Dict[str, str]],
) -> bool:
    """Reject LLM narration if it cites any currency figure absent from verified ledger/budget data."""
    source_blob = json.dumps(
        {
            "packet": packet,
            "overview": trip_overview or {},
            "question": question,
            "history": chat_history,
        }
    )
    allowed = _extract_numeric_tokens(source_blob)
    budget_sum = (trip_overview or {}).get("budgetSummary") if isinstance(trip_overview, dict) else None
    if isinstance(budget_sum, dict):
        ib = budget_sum.get("initialBudgetRupees") or 0
        sp = budget_sum.get("spentRupees") or 0
        ot = budget_sum.get("outboundTransportRupees") or 0
        rr = budget_sum.get("returnReserveRupees") or 0
        for candidate in (
            ib - sp,
            abs(ib - sp),
            ib - sp - rr,
            abs(ib - sp - rr),
            ib - sp - ot,
            max(0, ib - sp - ot),
        ):
            if isinstance(candidate, (int, float)):
                allowed.add(round(float(candidate), 2))

    currency_pattern = (
        r"(?:₹|Rs\.?|INR|Rupees?)\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?"
        r"|(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:rupees?|inr)\b"
    )
    for m in re.finditer(currency_pattern, ai_text, flags=re.IGNORECASE):
        raw_num = m.group(1) or m.group(3)
        raw_k = m.group(2) or m.group(4)
        if not raw_num:
            continue
        try:
            cited = float(raw_num.replace(",", ""))
            if raw_k:
                cited *= 1000.0
        except ValueError:
            continue
        if cited <= 10:
            continue
        if not any(abs(cited - ok_val) <= 2.0 for ok_val in allowed):
            return False
    return True


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        ip = request.client.host if request.client else "unknown"
        bucket_key = f"{'ai' if path.startswith('/api/ai/') else 'api'}:{ip}"
        limit_per_min = (
            MAX_AI_REQUESTS_PER_MINUTE
            if path.startswith("/api/ai/")
            else MAX_API_REQUESTS_PER_MINUTE
        )
        now = time.monotonic()
        cutoff = now - 60.0
        if len(RATE_LIMIT_BUCKET) > 1000:
            stale = [k for k, ts in RATE_LIMIT_BUCKET.items() if not ts or ts[-1] <= cutoff]
            for k in stale:
                del RATE_LIMIT_BUCKET[k]
        RATE_LIMIT_BUCKET[bucket_key] = [t for t in RATE_LIMIT_BUCKET[bucket_key] if t > cutoff]
        if len(RATE_LIMIT_BUCKET[bucket_key]) >= limit_per_min:
            return Response(
                content='{"error":"Rate limit exceeded. Try again in 60s."}',
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                media_type="application/json",
            )
        RATE_LIMIT_BUCKET[bucket_key].append(now)
    return await call_next(request)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    return response


@app.exception_handler(Exception)
async def safe_unhandled_exception_handler(request: Request, exc: Exception):
    if APP_DEBUG:
        return JSONResponse(status_code=500, content={"detail": str(exc)})
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


_origins_raw = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _origins_raw.split(",") if o.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class ParseExpenseRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=400)
    memberNames: List[str] = Field(default_factory=list, max_length=30)

    @field_validator("text")
    @classmethod
    def check_text(cls, v: str) -> str:
        return sanitize_prompt_text(v)

    @field_validator("memberNames")
    @classmethod
    def check_member_names(cls, items: List[str]) -> List[str]:
        return [sanitize_prompt_text(name)[:60] for name in items if isinstance(name, str)][:30]


class NarrateRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=400)
    verifiedPacket: Dict[str, Any]
    tripOverview: Optional[Dict[str, Any]] = None
    chatHistory: List[Dict[str, str]] = Field(default_factory=list)

    @field_validator("question")
    @classmethod
    def check_question(cls, v: str) -> str:
        return sanitize_prompt_text(v)

    @field_validator("chatHistory")
    @classmethod
    def check_history(cls, history: List[Dict[str, str]]) -> List[Dict[str, str]]:
        cleaned: List[Dict[str, str]] = []
        for item in history[-6:]:
            if not isinstance(item, dict):
                continue
            role = "assistant" if item.get("role") == "bot" else "user"
            text = sanitize_prompt_text(str(item.get("text", "")))[:350]
            if text:
                cleaned.append({"role": role, "text": text})
        return cleaned

    @field_validator("verifiedPacket", "tripOverview")
    @classmethod
    def check_payload_size(cls, v: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if v is None:
            return None
        if len(json.dumps(v)) > 40000:
            raise ValueError("Verified packet exceeds allowed payload size")
        return v


class StopTipsRequest(BaseModel):
    stopName: str = Field(..., min_length=1, max_length=120)
    previousStop: Optional[str] = Field(None, max_length=120)
    travelMode: Optional[str] = Field(None, max_length=40)

    @field_validator("stopName", "previousStop", "travelMode")
    @classmethod
    def check_stop(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return sanitize_prompt_text(v)


class PlanTripRequest(BaseModel):
    origin: str = Field(..., min_length=2, max_length=100)
    destination: str = Field(..., min_length=2, max_length=100)
    days: int = Field(4, ge=1, le=21)
    budgetStyle: str = Field("budget", max_length=24)
    budgetRupees: Optional[int] = Field(None, ge=0, le=50000000)

    @field_validator("origin", "destination")
    @classmethod
    def check_places(cls, v: str) -> str:
        cleaned = sanitize_prompt_text(v)
        if len(cleaned) < 2:
            raise ValueError("Location must be at least 2 characters")
        return cleaned


def _get_openrouter_config() -> tuple[str, str, str]:
    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    model = os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-super-vl:free").strip() or "nvidia/nemotron-3.5-super-vl:free"
    base_url = (
        os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1/chat/completions").strip()
        or "https://openrouter.ai/api/v1/chat/completions"
    )
    return api_key, model, base_url


def _get_gemini_config() -> tuple[str, str]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    return api_key, model


async def _call_openrouter(prompt: str, json_mode: bool = False) -> Optional[str]:
    api_key, model, base_url = _get_openrouter_config()
    if not api_key:
        return None
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:5173",
        "X-Title": "TripSplit",
    }
    messages: List[Dict[str, str]] = [
        {
            "role": "system",
            "content": (
                "You are a precise JSON-capable travel & ledger assistant. Output valid JSON only."
                if json_mode
                else "You are SplitBot, a helpful, concise trip expense assistant."
            ),
        },
        {"role": "user", "content": prompt},
    ]
    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.2 if json_mode else 0.35,
        "max_tokens": 1200,
        "reasoning": {"enabled": False},
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(base_url, headers=headers, json=payload)
            if res.status_code in (400, 404, 422) and (
                "response_format" in payload or "reasoning" in payload
            ):
                payload.pop("response_format", None)
                payload.pop("reasoning", None)
                res = await client.post(base_url, headers=headers, json=payload)
        if res.status_code != 200:
            return None
        data = res.json()
        choices = data.get("choices") or []
        if not choices:
            return None
        msg = choices[0].get("message", {})
        content = msg.get("content")
        return str(content).strip() or None if content else None
    except Exception:
        return None


async def _call_gemini(prompt: str, json_mode: bool = False) -> Optional[str]:
    api_key, model = _get_gemini_config()
    if not api_key:
        return None
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload: Dict[str, Any] = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2 if json_mode else 0.4, "maxOutputTokens": 500},
    }
    if json_mode:
        payload["generationConfig"]["responseMimeType"] = "application/json"

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.post(url, params={"key": api_key}, json=payload)
        if res.status_code != 200:
            return None
        data = res.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        return "".join(str(p.get("text", "")) for p in parts).strip() or None
    except Exception:
        return None


async def _call_llm(prompt: str, json_mode: bool = False) -> Optional[str]:
    """Try OpenRouter first if configured, then Gemini fallback."""
    or_res = await _call_openrouter(prompt, json_mode=json_mode)
    if or_res:
        return or_res
    return await _call_gemini(prompt, json_mode=json_mode)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    or_key, or_model, _ = _get_openrouter_config()
    gem_key, gem_model = _get_gemini_config()
    provider = "openrouter" if or_key else ("gemini" if gem_key else "none")
    active_model = or_model if or_key else (gem_model if gem_key else "none")
    return {
        "status": "healthy",
        "service": "tripsplit-optional-ai",
        "aiConfigured": bool(or_key or gem_key),
        "openrouterConfigured": bool(or_key),
        "geminiConfigured": bool(gem_key),
        "provider": provider,
        "model": active_model,
    }


def _plan_style_instruction(style: str, days: int) -> str:
    """Guide intermediate stop richness by budget style and trip duration without inventing facts."""
    if days <= 2:
        if style == "experience":
            return "EXPERIENCE (SHORT TRIP): Suggest 1 to 2 scenic nearby halts or viewpoints with fitting travel modes."
        if style == "balanced":
            return "BALANCED (SHORT TRIP): Suggest 0 to 1 practical transit stop or scenic pitstop."
        return "COST SAVER (SHORT TRIP): Suggest a direct low-cost route (0 or 1 practical transit hub)."

    if style == "experience":
        return (
            f"EXPERIENCE ({days}-DAY TRIP): Suggest 3 to 4 real, geographically logical sightseeing towns, scenic hubs, "
            "or sub-regions along or around the corridor paired with varied travel modes (train, car, bike, bus, flight)."
        )
    if style == "balanced":
        return (
            f"BALANCED ({days}-DAY TRIP): Suggest 2 to 3 real, geographically logical transit hubs or scenic stops "
            "along the corridor or near the destination with varied travel modes (train, car, bus)."
        )
    return (
        f"COST SAVER ({days}-DAY TRIP): Because this trip spans {days} days, do NOT return an empty intermediateStops list. "
        "Suggest 2 to 3 real, low-cost rail/bus junction cities or destination sub-bases along the natural corridor "
        "(for example major rail transit hubs or local North/South/Old town bases near destination) using budget modes "
        "such as 'train', 'bus', 'car', 'bike', or 'walk' (avoid flights unless geography requires)."
    )


@app.post("/api/ai/plan-trip")
async def plan_trip(req: PlanTripRequest) -> Dict[str, Any]:
    """Suggest intermediate stops, modes, budget cuts & fun spots for Page 1."""
    style = req.budgetStyle.lower().strip()
    if style not in VALID_STYLES:
        style = "budget"

    style_instruction = _plan_style_instruction(style, req.days)
    min_stops = 2 if req.days >= 3 else 0
    budget_ctx = (
        f"Entered group budget context: ₹{req.budgetRupees} INR across {req.days} days (reserve funds for return travel). "
        if req.budgetRupees and req.budgetRupees > 0
        else ""
    )
    prompt = (
        f"Suggest realistic stopping cities/hubs and travel modes for a {req.days}-day group trip from {req.origin} to {req.destination} "
        f"(style: '{style}'). {budget_ctx}{style_instruction} "
        "STRICT SCOPE RULE (REAL CORRIDOR STOPS & TIPS ONLY — NO UNNECESSARY OR FABRICATED INFO):\n"
        "- ONLY suggest real, geographically sensible cities, rail junctions, or sub-areas along/near the route from origin to destination.\n"
        "- NEVER include unnecessary backward detours, twin-city duplicates (e.g. Siliguri and NJP, Delhi and New Delhi, Kolkata and Howrah), or the origin/destination itself as an intermediate stop.\n"
        "- NEVER mention or invent train numbers, train names, flight codes, airlines, exact departure/arrival times, duration estimates in hours, or ticket prices.\n"
        "- Return strict JSON with keys:\n"
        '- "title" (short crisp trip name string),\n'
        '- "practicalAdvice" (1 brief practical sentence about the multi-stop corridor & return reserve — zero train numbers, times, or fares),\n'
        f'- "intermediateStops" (array of {min_stops} to 4 objects each with "name" [real city/hub], "mode" strictly one of ["car","bus","train","flight","bike","walk"], "note" [1 crisp factual reason why this stop fits]),\n'
        '- "destinationMode" (strictly one of ["car","bus","train","flight","bike","walk"]),\n'
        '- "costSaverTips" (array of 3 concise money-saving group tips),\n'
        '- "enjoymentBoosters" (array of 3 genuine local sightseeing or food ideas at these stops/destination).'
    )
    raw = await _call_llm(prompt, json_mode=True)
    if not raw:
        return {"ok": False, "fallback": True, "reason": "ai_unavailable"}

    parsed = _extract_json_object(raw)
    if not parsed:
        return {"ok": False, "fallback": True, "reason": "parse_error"}

    origin_group = _twin_group_key(req.origin)
    dest_group = _twin_group_key(req.destination)
    seen_groups = {origin_group, dest_group}

    raw_stops = parsed.get("intermediateStops")
    raw_stops_list = raw_stops if isinstance(raw_stops, list) else []
    raw_costs = parsed.get("costSaverTips")
    raw_costs_list = raw_costs if isinstance(raw_costs, list) else []
    raw_boosters = parsed.get("enjoymentBoosters")
    raw_boosters_list = raw_boosters if isinstance(raw_boosters, list) else []

    stops_out: List[Dict[str, str]] = []
    for item in raw_stops_list[:4]:
        if isinstance(item, dict):
            raw_name = str(item.get("name") or item.get("city") or "").strip()
            if not raw_name:
                continue
            stop_group = _twin_group_key(raw_name)
            if stop_group in seen_groups:
                continue
            seen_groups.add(stop_group)
            stops_out.append(
                {
                    "name": raw_name[:80],
                    "mode": _normalize_mode(item.get("mode")),
                    "note": _sanitize_unverified_schedule_claims(str(item.get("note", "")))[:140],
                }
            )

    dest_mode = _normalize_mode(parsed.get("destinationMode"))

    return {
        "ok": True,
        "fallback": False,
        "plan": {
            "title": str(parsed.get("title") or f"{req.origin} to {req.destination}").strip()[:90],
            "practicalAdvice": _sanitize_unverified_schedule_claims(
                str(parsed.get("practicalAdvice") or "")
            )[:420],
            "intermediateStops": stops_out,
            "destinationMode": dest_mode,
            "costSaverTips": [
                _sanitize_unverified_schedule_claims(str(x))[:140]
                for x in raw_costs_list[:3]
            ],
            "enjoymentBoosters": [
                _sanitize_unverified_schedule_claims(str(x))[:140]
                for x in raw_boosters_list[:3]
            ],
        },
    }


@app.post("/api/ai/parse-expense")
async def parse_expense(req: ParseExpenseRequest) -> Dict[str, Any]:
    """Extract expense form suggestions only. Deterministic client computes splits."""
    prompt = (
        "Extract trip expense fields from this note as strict JSON with keys: "
        'title (string), amountRupees (number or null), category (one of "stay","food","transport","activities","shopping","other"), '
        "payerName (string or null), splitAll (boolean). "
        f"Known members: {', '.join(req.memberNames[:20]) or 'unknown'}. "
        f"Note: {req.text}"
    )
    raw = await _call_llm(prompt, json_mode=True)
    if not raw:
        return {"ok": False, "fallback": True, "reason": "ai_unavailable"}
    parsed = _extract_json_object(raw)
    if not parsed:
        return {"ok": False, "fallback": True, "reason": "parse_error"}
    category = str(parsed.get("category", "other")).lower()
    if category not in VALID_CATEGORIES:
        category = "other"
    amount = parsed.get("amountRupees")
    amount_num = (
        round(float(amount), 2)
        if not isinstance(amount, bool)
        and isinstance(amount, (int, float))
        and math.isfinite(float(amount))
        and 0 < float(amount) <= 1_000_000
        else None
    )
    raw_payer = parsed.get("payerName")
    clean_payer: Optional[str] = None
    if isinstance(raw_payer, str) and raw_payer.strip():
        stripped_payer = re.sub(r"</?[a-zA-Z!][^<>]*>", "", unicodedata.normalize("NFKC", raw_payer))
        stripped_payer = re.sub(r"[\x00-\x1f\x7f]", "", stripped_payer).strip()[:60]
        clean_payer = stripped_payer or None
    return {
        "ok": True,
        "fallback": False,
        "suggestion": {
            "title": str(parsed.get("title") or "").strip()[:100],
            "amountRupees": amount_num,
            "category": category,
            "payerName": clean_payer,
            "splitAll": bool(parsed.get("splitAll", True)),
        },
    }


@app.post("/api/ai/narrate")
async def narrate_packet(req: NarrateRequest) -> Dict[str, Any]:
    """Narrate strictly from pre-computed verified ledger JSON without math changes."""
    overview_block = (
        f"\nFULL_TRIP_OVERVIEW: {json.dumps(req.tripOverview)[:6000]}"
        if req.tripOverview
        else ""
    )
    history_lines = [
        f"{m.get('role', 'user').upper()}: {str(m.get('text', ''))[:240]}"
        for m in (req.chatHistory or [])[-6:]
        if isinstance(m, dict) and m.get("text")
    ]
    history_block = (
        "\nRECENT_CHAT_HISTORY:\n" + "\n".join(history_lines)
        if history_lines
        else ""
    )
    prompt = (
        "You are SplitBot, a sharp, clear, friendly group-expense and travel-budget explainer. "
        "Answer the user's LATEST question accurately in 2-4 crisp sentences using ONLY the exact numbers, dates, "
        "members, expenses, budget figures, and simplified settlement transfers from VERIFIED_DATA and FULL_TRIP_OVERVIEW. "
        "Read RECENT_CHAT_HISTORY carefully so conversational follow-ups (like 'no like 3000 was one way and see other expenses to reach') "
        "continue the same budget/return-fare question rather than switching topics to pairwise debts! "
        "When the question or RECENT_CHAT_HISTORY is about budget, one-way travel fare, expenses to reach a city, or money left to spend safely to return home: "
        "1) Sum ALL logged expenses spent so far (outbound transport + stay + food/bus/etc.), "
        "2) Subtract total spent from the Initial Budget (either from budgetSummary.initialBudgetRupees or mentioned in chat like 12k), "
        "3) Reserve the one-way return travel cost back home (outboundTransportRupees or user-stated one-way fare), "
        "4) State the exact safe discretionary money left to spend at the destination. "
        "Never invent or alter any rupee number.\n\n"
        f"{history_block}\n"
        f"LATEST_QUESTION: {req.question}\n"
        f"VERIFIED_DATA: {json.dumps(req.verifiedPacket)[:4000]}"
        f"{overview_block}"
    )
    text = await _call_llm(prompt, json_mode=False)
    if not text:
        return {"ok": False, "fallback": True}
    if not _verify_narration_currency_numbers(
        text, req.verifiedPacket, req.tripOverview, req.question, req.chatHistory
    ):
        return {"ok": False, "fallback": True, "reason": "unverified_number_rejected"}
    return {"ok": True, "fallback": False, "text": text}


# ---------------------------------------------------------------------------
# Lightweight Local Multi-Browser / Incognito Trip Sync Relay (non-Firebase)
# ---------------------------------------------------------------------------
_SYNC_CACHE_PATH = os.path.join(tempfile.gettempdir(), "tripsplit_local_sync_v1.json")
_SYNC_STORE: Dict[str, Dict[str, Any]] = {}
_SYNC_STORE_MTIME: float = -1.0
_SYNC_LOCK = threading.Lock()


def _load_sync_store_locked() -> Dict[str, Dict[str, Any]]:
    global _SYNC_STORE_MTIME
    try:
        if os.path.exists(_SYNC_CACHE_PATH):
            mtime = os.path.getmtime(_SYNC_CACHE_PATH)
            if _SYNC_STORE and mtime == _SYNC_STORE_MTIME:
                return _SYNC_STORE
            with open(_SYNC_CACHE_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    _SYNC_STORE.clear()
                    _SYNC_STORE.update(data)
                    _SYNC_STORE_MTIME = mtime
                    return _SYNC_STORE
    except Exception:
        pass
    return _SYNC_STORE


def _save_sync_store_locked() -> None:
    global _SYNC_STORE_MTIME
    try:
        target_dir = os.path.dirname(_SYNC_CACHE_PATH) or tempfile.gettempdir()
        os.makedirs(target_dir, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(dir=target_dir, prefix="sync_", suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(_SYNC_STORE, f)
        os.replace(tmp_path, _SYNC_CACHE_PATH)
        _SYNC_STORE_MTIME = os.path.getmtime(_SYNC_CACHE_PATH)
    except Exception:
        pass


_ALLOW_REMOTE_SYNC_RELAY = os.getenv("ALLOW_REMOTE_SYNC_RELAY", "false").strip().lower() in ("1", "true", "yes")
_LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}


def _assert_local_sync_allowed(request: Request) -> None:
    if _ALLOW_REMOTE_SYNC_RELAY:
        return
    client_host = (request.client.host if request.client else "").strip().lower()
    if client_host not in _LOOPBACK_HOSTS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Local sync relay is restricted to loopback hosts.",
        )


def _sanitize_sync_value(val: Any, depth: int = 0) -> Any:
    if depth > 8:
        return None
    if isinstance(val, str):
        cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", unicodedata.normalize("NFKC", val))
        return re.sub(r"</?[a-zA-Z!][^<>]*>", "", cleaned)[:4000]
    if isinstance(val, list):
        return [_sanitize_sync_value(item, depth + 1) for item in val[:500]]
    if isinstance(val, dict):
        return {
            str(k)[:80]: _sanitize_sync_value(v, depth + 1)
            for k, v in list(val.items())[:100]
            if str(k) not in ("__proto__", "constructor", "prototype")
        }
    return val


class TripSyncPayload(BaseModel):
    trip: Dict[str, Any]
    members: List[Dict[str, Any]] = Field(default_factory=list)
    stops: List[Dict[str, Any]] = Field(default_factory=list)
    expenses: List[Dict[str, Any]] = Field(default_factory=list)
    settlements: List[Dict[str, Any]] = Field(default_factory=list)
    audit: List[Dict[str, Any]] = Field(default_factory=list)


@app.post("/api/sync/trip")
def push_trip_sync(payload: TripSyncPayload, request: Request) -> Dict[str, Any]:
    _assert_local_sync_allowed(request)
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > 300_000:
        raise HTTPException(status_code=413, detail="Trip sync payload too large")
    trip_id = str(payload.trip.get("id") or "").strip()
    if not re.match(r"^[A-Za-z0-9_-]{3,80}$", trip_id):
        raise HTTPException(status_code=400, detail="Invalid trip id")
    sanitized_dump = _sanitize_sync_value(payload.model_dump())
    if not isinstance(sanitized_dump, dict):
        raise HTTPException(status_code=400, detail="Invalid sync payload")
    if len(json.dumps(sanitized_dump)) > 262_144:
        raise HTTPException(status_code=413, detail="Trip sync payload too large")
    with _SYNC_LOCK:
        store = _load_sync_store_locked()
        existing = store.get(trip_id)
        if existing and isinstance(existing, dict):
            existing_creator = str(existing.get("trip", {}).get("createdBy") or "")
            incoming_creator = str(sanitized_dump.get("trip", {}).get("createdBy") or "")
            if existing_creator and incoming_creator and existing_creator != incoming_creator:
                raise HTTPException(status_code=403, detail="Trip creator mismatch on sync push")
            # Refresh insertion order for LRU eviction
            del store[trip_id]
        elif len(store) >= 200:
            oldest_key = next(iter(store))
            del store[oldest_key]
        store[trip_id] = sanitized_dump
        _save_sync_store_locked()
    return {"ok": True, "tripId": trip_id}


@app.get("/api/sync/trip/{trip_id}")
def get_trip_sync(trip_id: str, request: Request) -> Dict[str, Any]:
    _assert_local_sync_allowed(request)
    if not re.match(r"^[A-Za-z0-9_-]{3,80}$", trip_id):
        raise HTTPException(status_code=400, detail="Invalid trip id")
    with _SYNC_LOCK:
        store = _load_sync_store_locked()
        state = store.get(trip_id)
    if not state:
        return {"ok": False, "state": None}
    return {"ok": True, "state": state}


@app.get("/api/sync/by-code/{join_code}")
def get_trip_by_code_sync(join_code: str, request: Request) -> Dict[str, Any]:
    _assert_local_sync_allowed(request)
    code = join_code.strip().upper()
    if not re.match(r"^[A-Z0-9]{4,12}$", code):
        raise HTTPException(status_code=400, detail="Invalid join code")
    with _SYNC_LOCK:
        store = _load_sync_store_locked()
        matched = next(
            (
                state
                for state in store.values()
                if str(state.get("trip", {}).get("joinCode", "")).upper() == code
            ),
            None,
        )
    if not matched:
        return {"ok": False, "state": None}
    return {"ok": True, "state": matched}


@app.post("/api/ai/stop-tips")
async def stop_tips(req: StopTipsRequest) -> Dict[str, Any]:
    """Optional travel-time, sights, and local-food suggestions for a route stop."""
    prompt = (
        "Return strict JSON with keys: estimatedTravelNote (string), placesToVisit (array of 3 short strings), "
        "localFood (array of 3 short strings). "
        "ANTI-HALLUCINATION: Do NOT guess exact ticket prices, bus/train numbers, or opening hours if unsure; state 'verify locally' instead. "
        f"Destination: {req.stopName}. Previous stop: {req.previousStop or 'N/A'}. Mode: {req.travelMode or 'any'}."
    )
    raw = await _call_llm(prompt, json_mode=True)
    if not raw:
        return {"ok": False, "fallback": True}
    parsed = _extract_json_object(raw)
    if not parsed:
        return {"ok": False, "fallback": True}
    raw_places = parsed.get("placesToVisit")
    raw_places_list = raw_places if isinstance(raw_places, list) else []
    raw_food = parsed.get("localFood")
    raw_food_list = raw_food if isinstance(raw_food, list) else []
    return {
        "ok": True,
        "fallback": False,
        "tips": {
            "estimatedTravelNote": str(parsed.get("estimatedTravelNote", "")).strip()[:160],
            "placesToVisit": [str(x)[:80] for x in raw_places_list[:3]],
            "localFood": [str(x)[:80] for x in raw_food_list[:3]],
        },
    }
