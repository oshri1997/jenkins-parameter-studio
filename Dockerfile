ARG NODE_IMAGE=node:22-bookworm-slim
ARG PYTHON_IMAGE=python:3.12-slim
FROM ${NODE_IMAGE} AS frontend
WORKDIR /build
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build
FROM ${PYTHON_IMAGE}
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY studio studio
COPY --from=frontend /build/dist /app/web/dist
ENV STUDIO_DB=/data/studio.db
EXPOSE 8085
CMD ["uvicorn", "studio.main:app", "--host", "0.0.0.0", "--port", "8085"]
