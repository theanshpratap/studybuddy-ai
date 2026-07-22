# StudyBuddy AI — single-container build (FastAPI backend serves the static frontend)
FROM python:3.11-slim

WORKDIR /app

# Install backend dependencies first (better layer caching)
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# Copy application code
COPY backend ./backend
COPY frontend ./frontend

# Secrets are injected at runtime via environment variables (-e / AWS console),
# never baked into the image or committed to version control.
ENV PYTHONUNBUFFERED=1
EXPOSE 8000

WORKDIR /app/backend
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
