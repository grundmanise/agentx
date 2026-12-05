# syntax=docker/dockerfile:1
#
# The container that runs the frontend in a browser against the real agentx serve, in two targets
# that compose.yaml builds and runs with no host folder:
#
#   app   (the default) on a home built from a machine preset, which agents drive with
#         agent-browser for screenshots and recordings
#   test  the serve suite of end-to-end tests in Chromium and WebKit, without agent-browser and
#         ffmpeg
#
# The build context is the repository root.

# A build behind a TLS-intercepting proxy passes the proxy's CA bundle as the secret `ca`, and each
# stage that downloads trusts it.
FROM golang:1.27-trixie AS cli
RUN --mount=type=secret,id=ca \
    if [ -s /run/secrets/ca ]; then \
      awk '/BEGIN CERTIFICATE/ { n++ } n { print > ("/usr/local/share/ca-certificates/build-" n ".crt") }' /run/secrets/ca \
      && update-ca-certificates; \
    fi
WORKDIR /src/apps/cli
COPY apps/cli/go.mod apps/cli/go.sum ./
RUN go mod download
COPY apps/cli ./
RUN CGO_ENABLED=0 go build -o /agentx .

FROM node:26-trixie AS browsers

RUN --mount=type=secret,id=ca \
    if [ -s /run/secrets/ca ]; then \
      awk '/BEGIN CERTIFICATE/ { n++ } n { print > ("/usr/local/share/ca-certificates/build-" n ".crt") }' /run/secrets/ca \
      && update-ca-certificates; \
    fi \
    && sed -i 's|http://|https://|g' /etc/apt/sources.list.d/debian.sources
ENV NODE_USE_SYSTEM_CA=1

# Fonts for the scripts and emoji the app's own fonts lack, at fixed versions so that screenshots
# stay the same from one build to the next.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      fonts-noto-cjk=1:20240730+repack1-1 \
      fonts-noto-color-emoji=2.051-0+deb13u1 \
      fonts-noto-core=20201225-2 \
    && rm -rf /var/lib/apt/lists/*

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    npm_config_cache=/tmp/npm-cache

# The app runs as a user other than root, so that a permission refusal is real.
RUN useradd --create-home --shell /bin/bash dev \
    && install -d -o dev -g dev /src /opt/pnpm-store /opt/ms-playwright /srv/remotes \
    && touch /.agentx-container

WORKDIR /src
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" \
    && rm -rf /tmp/npm-cache

USER dev
COPY --chown=dev:dev package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=dev:dev apps/desktop/package.json apps/desktop/
RUN pnpm install --frozen-lockfile --store-dir /opt/pnpm-store \
    && rm -rf /home/dev/.cache/pnpm

USER root
RUN apps/desktop/node_modules/.bin/playwright install --with-deps chromium webkit \
    && rm -rf /var/lib/apt/lists/*

ENV AGENTX_CLI=/usr/local/bin/agentx \
    AGENTX_REMOTES=/srv/remotes
COPY --from=cli /agentx /usr/local/bin/agentx

FROM browsers AS test
USER dev
COPY --chown=dev:dev . .

FROM browsers AS app

ARG AGENT_BROWSER_VERSION=0.44.0

# ffmpeg for recordings.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global "agent-browser@${AGENT_BROWSER_VERSION}" \
    && rm -rf /tmp/npm-cache \
    && ln -s "$(ls -d /opt/ms-playwright/chromium-*/chrome-linux*/chrome)" /usr/local/bin/chromium
ENV AGENT_BROWSER_EXECUTABLE_PATH=/usr/local/bin/chromium

USER dev
COPY --chown=dev:dev . .
CMD ["apps/desktop/container/start.sh"]
