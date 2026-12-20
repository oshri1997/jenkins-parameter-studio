ARG NODE_IMAGE=node:22-alpine3.25
ARG PYTHON_IMAGE=python:3.12-alpine3.25
FROM ${NODE_IMAGE} AS frontend
WORKDIR /build
COPY web/ ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    apk upgrade --no-cache \
    && NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt npm ci \
    && npm run build
FROM ${PYTHON_IMAGE}
WORKDIR /app
COPY requirements.txt ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    export PIP_CERT=/etc/ssl/certs/ca-certificates.crt \
    && apk upgrade --no-cache \
    && python -m pip install --no-cache-dir --upgrade pip \
    && python -m pip install --no-cache-dir -r requirements.txt \
    && python -m pip check \
    && python -m pip uninstall --yes pip \
    && python -c 'import ensurepip, pathlib, shutil; shutil.rmtree(pathlib.Path(ensurepip.__file__).parent)'
COPY studio studio
COPY --from=frontend /build/dist /app/web/dist
ENV STUDIO_DB=/data/studio.db
EXPOSE 8085
CMD ["uvicorn", "studio.main:app", "--host", "0.0.0.0", "--port", "8085"]
