// The files an app is run with where others use it: an image, and the checks of each change. They
// are the app's own. "vard-app new" writes them, and "vard-app production --files" those that an
// app from before lacks. gen never asks for them: an app can run without them.

const DOCKERFILE = `# The app as an image. This file is yours: vard-app wrote it once. How to run it, with the two
# volumes it needs, is in node_modules/vard-app/docs/production.md.
FROM node:24-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN mkdir -p dist migrations /data && if [ -f vite.config.ts ]; then npm run build; fi
RUN npm prune --omit=dev

FROM node:24-bookworm-slim
# BACKUP_DIR is not set here, and the server does not start without it: a folder in the image
# would be gone with the container.
ENV NODE_ENV=production PORT=3000 DATABASE=/data/app.db
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/gen ./gen
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/src ./src
COPY --from=build /app/dist ./dist
# The server can write here, and nowhere else.
COPY --from=build --chown=node:node /data /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "gen/ops.ts", "health"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/main.ts"]
`;

const DOCKERIGNORE = `node_modules
data
dist
.git
.github
.env*
*.db
*.db-*
*.db.*
test
`;

const CI = `# The checks of each change, and once a week of what the app is built on. This file is yours:
# vard-app wrote it once.
name: CI
on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: "17 4 * * 1"
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run check
      - run: if [ -f vite.config.ts ]; then npm run build; fi
      # From the first release on, every change must be fit for those who use the app.
      - if: hashFiles('migrations/released.json') != ''
        run: npm run production
  image:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - run: docker build --tag app .
      # Starts the app in the image, as it runs for real, on an empty database that is removed.
      - run: docker run --rm app node gen/ops.ts trial
  audit:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm audit --omit=dev --audit-level=high
`;

export const DEPLOY_FILES: Record<string, string> = {
  Dockerfile: DOCKERFILE,
  ".dockerignore": DOCKERIGNORE,
  ".github/workflows/ci.yml": CI,
};
