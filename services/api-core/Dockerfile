FROM python:3.12-slim

WORKDIR /app/services/api-core

RUN pip install --no-cache-dir uv

COPY services/api-core/pyproject.toml /app/services/api-core/pyproject.toml
COPY services/api-core/app /app/services/api-core/app
COPY config /app/config

RUN uv sync --no-dev && uv pip install --python .venv/bin/python psycopg[binary]

EXPOSE 8000

CMD ["uv", "run", "--no-dev", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
