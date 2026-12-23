# Bookser data server (accounts, library, sessions) as an image. Infra-as-code only: production
# runs it from systemd (server/deploy/bookser-data.service). SQLite lives on the /state volume,
# so run ONE data container per database until the Postgres move (docs/SCALING.md); scale it
# with BOOKSER_DATA_WORKERS (processes in the container) instead of replicas.
#   docker build -f deploy/docker/data.Dockerfile -t bookser-data .
FROM node:22-bookworm-slim
WORKDIR /opt/bookser-data
ENV NODE_ENV=production \
    BOOKSER_DATA_FILE=/state/library.sqlite \
    BOOKSER_DATA_HOST=0.0.0.0 \
    BOOKSER_DATA_PORT=8798 \
    BOOKSER_DATA_METRICS_PORT=9798
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund firebase-admin@13.10.0 @apple/app-store-server-library@4.0.0 && \
    mkdir -p /state && chown node:node /state
COPY server/ ./
RUN rm -rf test && printf '{"type":"module","private":true}\n' > package.json
USER node
EXPOSE 8798 9798
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8798/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
STOPSIGNAL SIGTERM
CMD ["node", "main.mjs"]
