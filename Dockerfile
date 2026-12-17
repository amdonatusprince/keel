# Melo web app + API in one container (Railway, Render, Fly.io, any Docker host).
#
#   docker build -t melo . && docker run -p 8787:8787 --env-file agent/.env \
#     -e MELO_OPERATOR_SECRET=S... -e GH_TOKEN=... -v melo-data:/app/agent/data melo
#
# Mount a volume at /app/agent/data (on Railway: a Railway volume) to keep data.
#
# The container never proves: Groth16 proofs are made on GitHub's x86 runners
# (MELO_PROVER=github, needs GH_TOKEN). The risk checks run here in keel-engine.

# 1. Risk engine (Rust, no RISC Zero toolchain needed)
FROM rust:1.88-slim AS engine
WORKDIR /src/prover
COPY prover/ ./
RUN cargo build --release --locked -p keel-engine \
 && cp target/release/keel-engine /keel-engine

# 2. Web app
FROM node:24-slim AS web
RUN corepack enable && corepack prepare pnpm@10.10.0 --activate
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

# 3. Server
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && rm -rf /var/lib/apt/lists/* && corepack enable && corepack prepare pnpm@10.10.0 --activate
WORKDIR /app
COPY agent/package.json agent/pnpm-lock.yaml agent/
RUN cd agent && pnpm install --frozen-lockfile --prod
COPY agent/src agent/src
COPY deployments/testnet.json deployments/
COPY --from=web /src/web/dist web/dist
COPY --from=engine /keel-engine prover/target/release/keel-engine

ENV NODE_ENV=production \
    PORT=8787 \
    MELO_PROVER=github \
    MELO_LOCAL_KEYS=0 \
    MELO_GITHUB_REPO=amdonatusprince/melo-ai-treasury-on-stellar \
    MELO_GITHUB_REF=main
EXPOSE 8787
CMD ["node", "agent/src/server.ts"]
