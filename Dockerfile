FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --chown=node:node package.json *.mjs report-index.json ./
COPY --chown=node:node public/ ./public/
RUN mkdir -p .data/cache && chown -R node:node .data

ENV HOST=0.0.0.0
ENV PORT=4173
EXPOSE 4173
USER node
CMD ["node", "server.mjs"]
