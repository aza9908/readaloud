# Bookser speech service (ASR workers and Shyraq's voice) as an image. Infra-as-code only: the
# production VPS still runs it from systemd (speech/deploy/bookser-speech.service).
# Build from the repository root:
#   docker build -f deploy/docker/speech.Dockerfile -t bookser-speech .
#   docker build -f deploy/docker/speech.Dockerfile --build-arg BOOKSER_SKIP_MODEL=1 -t bookser-speech:slim .
# With BOOKSER_SKIP_MODEL=1 the 800 MB GigaAM model is not baked in; mount it at /models
# (BOOKSER_ASR_MODEL_DIR). Piper voices and the phone model are mounted the same way.
FROM node:22-bookworm-slim
ARG BOOKSER_SKIP_MODEL=0
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/bookser-speech
ENV NODE_ENV=production \
    BOOKSER_ASR_MODEL_DIR=/models \
    BOOKSER_PHONE_MODEL_DIR=/models/phones \
    BOOKSER_GUIDE_VOICES=/voices \
    BOOKSER_SPEECH_USAGE_FILE=/state/usage.sqlite \
    BOOKSER_VOICE_CACHE=/state/voice-cache \
    BOOKSER_SPEECH_HOST=0.0.0.0 \
    BOOKSER_SPEECH_PORT=8797
COPY speech/package.json speech/package-lock.json ./
# No install scripts: onnxruntime-node ships its CPU binaries in the package (its script only fetches
# the CUDA build), and the model is installed in its own layer below.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
# The model layer depends only on the files that name and verify the model, so a code change does
# not download it again.
COPY speech/install-model.js speech/model.js speech/phones.js speech/hotwords.js ./
RUN mkdir -p /models /state /voices && \
    if [ "$BOOKSER_SKIP_MODEL" != "1" ]; then node install-model.js; fi && \
    chown -R node:node /models /state /voices
COPY speech/*.js speech/*.mjs speech/*.d.mts ./
USER node
EXPOSE 8797
# Readiness is /readyz (model warm, not draining); the container is only killed when /healthz fails.
HEALTHCHECK --interval=15s --timeout=3s --start-period=120s CMD node -e "fetch('http://127.0.0.1:8797/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
STOPSIGNAL SIGTERM
CMD ["node", "kazakhstan.js"]
