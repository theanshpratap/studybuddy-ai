"""
StudyBuddy AI — Backend
FastAPI server that powers an AI tutor + quiz generator.
Connects securely to the Google Gemini API (key stays server-side only).
"""
from pathlib import Path
import json
import os
from typing import List, Optional


import google.generativeai as genai
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

load_dotenv()

API_KEY = os.environ.get("GEMINI_API_KEY")
MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash")

if not API_KEY:
    # Fail loudly at startup rather than silently 500-ing on first request.
    print("WARNING: GEMINI_API_KEY is not set. Set it as an environment variable.")
else:
    genai.configure(api_key=API_KEY)

app = FastAPI(title="StudyBuddy AI")

# CORS is permissive here because the frontend is served by this same
# container in production; kept open to make local dev against a
# separately-hosted frontend easy too.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

TUTOR_SYSTEM_PROMPT = """You are StudyBuddy, a warm and encouraging AI tutor.
You explain concepts clearly, at the level appropriate to the student, using
short paragraphs, concrete examples, and analogies where useful. When a
student seems confused, break the idea into smaller steps rather than
repeating the same explanation. Keep responses focused — you are having a
conversation, not writing a textbook chapter. If the student asks something
outside the current subject, gently redirect them back or help anyway if it's
a reasonable follow-up."""

QUIZ_SYSTEM_PROMPT = """You are a quiz-generation engine. Given a subject,
topic, difficulty, and number of questions, you produce a multiple-choice
quiz. You MUST respond with ONLY valid JSON — no markdown fences, no
commentary, no preamble. The JSON schema is:

{
  "questions": [
    {
      "question": "string",
      "options": ["string", "string", "string", "string"],
      "correct_index": 0,
      "explanation": "string, 1-2 sentences explaining the correct answer"
    }
  ]
}

Generate exactly the number of questions requested. Vary question phrasing
and make distractors plausible, not obviously wrong."""


class ChatMessage(BaseModel):
    role: str  # "user" | "assistant"
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    subject: Optional[str] = "General Knowledge"


class QuizRequest(BaseModel):
    subject: str
    topic: str
    difficulty: str = "medium"
    num_questions: int = 5


def require_configured():
    if not API_KEY:
        raise HTTPException(
            status_code=500,
            detail="Server is missing GEMINI_API_KEY. Set it as an environment variable.",
        )


def to_gemini_history(messages: List[ChatMessage]):
    """Gemini uses role 'user' / 'model' (not 'assistant'), and content as
    a list of parts rather than a plain string."""
    history = []
    for m in messages:
        role = "model" if m.role == "assistant" else "user"
        history.append({"role": role, "parts": [m.content]})
    return history


@app.get("/api/health")
def health():
    return {"status": "ok", "model": MODEL, "configured": bool(API_KEY)}


@app.post("/api/chat")
async def chat(req: ChatRequest):
    """Streams the tutor's reply back to the client as Server-Sent Events."""
    require_configured()

    system_prompt = f"{TUTOR_SYSTEM_PROMPT}\n\nCurrent subject focus: {req.subject}."
    model = genai.GenerativeModel(model_name=MODEL, system_instruction=system_prompt)

    # Everything except the last message is prior turns; the last message is
    # the new user question sent via send_message().
    history = to_gemini_history(req.messages[:-1])
    last_message = req.messages[-1].content if req.messages else ""

    def event_stream():
        try:
            chat_session = model.start_chat(history=history)
            response = chat_session.send_message(last_message, stream=True)
            for chunk in response:
                if chunk.text:
                    payload = json.dumps({"delta": chunk.text})
                    yield f"data: {payload}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as e:  # noqa: BLE001
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/quiz")
def generate_quiz(req: QuizRequest):
    require_configured()

    if req.num_questions < 1 or req.num_questions > 15:
        raise HTTPException(status_code=400, detail="num_questions must be between 1 and 15")

    user_prompt = (
        f"Subject: {req.subject}\n"
        f"Topic: {req.topic}\n"
        f"Difficulty: {req.difficulty}\n"
        f"Number of questions: {req.num_questions}"
    )

    try:
        model = genai.GenerativeModel(
            model_name=MODEL,
            system_instruction=QUIZ_SYSTEM_PROMPT,
        )
        response = model.generate_content(
            user_prompt,
            generation_config={"response_mime_type": "application/json"},
        )
        raw_text = response.text.strip()
        # Defensive: strip markdown fences if the model adds them anyway.
        if raw_text.startswith("```"):
            raw_text = raw_text.strip("`")
            if raw_text.lower().startswith("json"):
                raw_text = raw_text[4:].strip()
        quiz_data = json.loads(raw_text)
        return quiz_data
    except json.JSONDecodeError:
        raise HTTPException(status_code=502, detail="Model returned malformed quiz data. Please try again.")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(e))


# Serve the frontend (must be mounted last so /api routes above take priority)
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")




