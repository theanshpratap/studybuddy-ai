# StudyBuddy AI

An AI tutor and quiz generator. Pick a subject, chat with a streaming AI
tutor, or generate a multiple-choice quiz and get graded instantly.

- **Live app:** https://d5ro5qmcfttm9.cloudfront.net
- **Frontend:** HTML/CSS/JavaScript (no framework)
- **Backend:** Python, FastAPI
- **LLM:** Google Gemini API (streaming for the tutor, JSON mode for quizzes)
- **Packaging:** Docker, single container serving both frontend and API
- **Deployed on:** AWS Elastic Beanstalk (Docker platform), with an Amazon
  CloudFront distribution in front for HTTPS

## Project structure

```
studybuddy-ai/
├── backend/
│   ├── main.py            # FastAPI app: /api/chat, /api/quiz, static file serving
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── script.js
├── Dockerfile
├── .dockerignore
├── .env.example
└── README.md
```

## Run locally (no Docker)

```bash
cd backend
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt

cp ../.env.example ../.env        # then edit ../.env with your real Gemini key
export $(grep -v '^#' ../.env | xargs)   # Windows: set env vars manually

uvicorn main:app --reload --port 8000
```
Visit `http://localhost:8000`.

## Run with Docker

```bash
cp .env.example .env              # fill in GEMINI_API_KEY
docker build -t studybuddy-ai .
docker run --rm -p 8000:8000 --env-file .env studybuddy-ai
```
Visit `http://localhost:8000`.

## Deploy to AWS (Elastic Beanstalk)

```bash
aws ecr create-repository --repository-name studybuddy-ai --region <region>
aws ecr get-login-password --region <region> \
  | docker login --username AWS --password-stdin <account-id>.dkr.ecr.<region>.amazonaws.com
docker build -t studybuddy-ai .
docker tag studybuddy-ai:latest <account-id>.dkr.ecr.<region>.amazonaws.com/studybuddy-ai:latest
docker push <account-id>.dkr.ecr.<region>.amazonaws.com/studybuddy-ai:latest

eb init -p docker studybuddy-ai --region <region>
eb create studybuddy-ai-env
eb setenv GEMINI_API_KEY=<your-key> GEMINI_MODEL=gemini-3.1-flash-lite
```

This gives a public `http://` URL. Elastic Beanstalk's default domain
doesn't serve HTTPS on its own — put an **Amazon CloudFront** distribution
in front of it for a browser-trusted `https://` URL:

1. CloudFront → Create distribution → Origin: your Elastic Beanstalk domain
2. Origin protocol: **HTTP only** (matches what Elastic Beanstalk serves)
3. Viewer protocol policy: **Redirect HTTP to HTTPS**
4. Security protections: not needed for this project (avoids WAF cost)
5. Create, wait for status "Enabled", then use the `*.cloudfront.net` URL

Set an AWS Budget alert before deploying to avoid unexpected charges.

## Security

- `GEMINI_API_KEY` is read from `os.environ`, never hardcoded
- `.env` is excluded via `.gitignore` and `.dockerignore`
- All model calls happen server-side — the browser never sees the key

## API reference

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health` | GET | Health check, confirms the API key is configured |
| `/api/chat` | POST | Streams a tutor reply (SSE) |
| `/api/quiz` | POST | Returns a JSON quiz |
