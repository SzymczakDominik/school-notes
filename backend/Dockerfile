FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY *.py ./
# PROJECT_CONTEXT.md kopiuje tu deploy.sh (patrz backend/deploy.sh)
COPY PROJECT_CONTEXT.md ./PROJECT_CONTEXT.md
CMD exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080}
