# The checks CI runs: .github/workflows/ci.yml and docs.yml call these targets. Run `make check`
# before pushing.
#
# Naming: `<action>-<app>`. `check-cli`, `check-desktop` and `check-docs` run every check for one
# part, and `check` runs all three. The CLI's single steps follow the same scheme: fmt-cli,
# fmt-check-cli, lint-cli, tidy-check-cli, build-cli and test-cli. The desktop app's are lint-desktop,
# e2e-desktop, build-desktop and check-tauri, and `test-desktop` runs its serve suite in Docker.

CLI = apps/cli
DESKTOP = apps/desktop
DOCS = docs/help-center
# Pinned in one place.
GOLANGCI_LINT_VERSION = $(shell cat $(CLI)/.golangci-lint-version)
MINT_VERSION = 4.3.88
# `go run pkg@version` resolves its toolchain from that package's own go.mod and
# ignores ours, so a machine whose `go` predates the linter's minimum switches
# down to that minimum, and the binary it builds then refuses this module's
# newer `go` directive. Build the linter with the Go version the module targets;
# `+auto` still upgrades if the linter ever asks for more.
GO_TOOLCHAIN = go$(shell awk '$$1 == "go" { print $$2; exit }' $(CLI)/go.mod)+auto
# Static on Linux; cgo on macOS, where the serve watcher uses FSEvents.
CGO_ENABLED ?= $(if $(filter Darwin,$(shell uname -s)),1,0)

.PHONY: check check-cli check-desktop check-docs fmt-cli fmt-check-cli lint-cli tidy-check-cli build-cli test-cli install-desktop lint-desktop e2e-desktop build-desktop check-tauri test-desktop

check: check-cli check-desktop check-docs

# The CLI in apps/cli. Needs Go.
check-cli: fmt-check-cli lint-cli tidy-check-cli build-cli test-cli

fmt-cli:
	cd $(CLI) && gofmt -w .

fmt-check-cli:
	@cd $(CLI) && files=$$(gofmt -l .) && if [ -n "$$files" ]; then echo "$$files"; echo "gofmt: the files above are not formatted, run 'make fmt-cli'"; exit 1; fi

lint-cli:
	cd $(CLI) && GOTOOLCHAIN=$(GO_TOOLCHAIN) go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v$(GOLANGCI_LINT_VERSION) run ./...

tidy-check-cli:
	cd $(CLI) && go mod tidy && git diff --exit-code go.mod go.sum

build-cli:
	cd $(CLI) && CGO_ENABLED=$(CGO_ENABLED) go build ./...

# `make test-cli RACE=` runs the tests without the race detector. CI does that on
# macOS, where the race detector makes the tests take too long; the Linux job
# still finds data races.
RACE ?= -race

# `make test-cli SHARD=2/3` runs one third of the tests of internal/cli, which take most of the
# time: every third test by name, from the second. Shard 1 also runs the other packages.
SHARD ?=
CLI_SHARD_TESTS = printf '%s\n' "$$tests" | grep -v '^ok' | awk -v shard=$(SHARD) 'BEGIN { split(shard, s, "/") } NR % s[2] == s[1] % s[2]' | paste -sd '|' -

test-cli:
ifeq ($(SHARD),)
	cd $(CLI) && go test $(RACE) -count=1 ./...
else
	cd $(CLI) && tests=$$(go test $(RACE) -list . ./internal/cli) && go test $(RACE) -count=1 -run "^($$($(CLI_SHARD_TESTS)))$$" ./internal/cli
	$(if $(filter 1/%,$(SHARD)),cd $(CLI) && go test $(RACE) -count=1 $$(go list ./... | grep -v '/internal/cli$$'))
endif

# The desktop app in apps/desktop: the pnpm install at the root, the frontend's formatting, lint
# (which also checks the types), end-to-end tests on the mocked CLI and build, then the Tauri
# shell's formatting, Clippy and tests. Needs Node 26.14 or later, pnpm 12, Playwright's Chromium
# and Rust; on Linux also the WebKitGTK development packages.
check-desktop: lint-desktop e2e-desktop build-desktop check-tauri

install-desktop:
	pnpm install --frozen-lockfile

lint-desktop: install-desktop
	cd $(DESKTOP) && pnpm check

# `make e2e-desktop SHARD=2/4` runs the second quarter of the end-to-end tests.
e2e-desktop: install-desktop
	cd $(DESKTOP) && pnpm test $(if $(SHARD),--shard $(SHARD))

build-desktop: install-desktop
	cd $(DESKTOP) && pnpm build

# The Tauri shell embeds the frontend build.
check-tauri: build-desktop
	cd $(DESKTOP)/src-tauri && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked

# The desktop app's serve suite (apps/desktop/e2e/serve): the frontend in Chromium and WebKit against
# the real agentx serve and git, so it checks the app and the CLI together. It builds the image of
# apps/desktop/container from this worktree and runs the suite in it, so it needs only Docker. Then
# it copies the results to apps/desktop/test-results and the screenshots, new ones included, to
# apps/desktop/e2e/serve/__screenshots__. ARGS goes to Playwright, such as
# `make test-desktop ARGS=--update-snapshots` to take the screenshots again.
# `make test-desktop SHARD=2/3` runs one of three shards (scripts/serve-shard.ts), shared by the
# times of apps/desktop/serve-durations.json when it is there.
DESKTOP_CONTAINER = agentx-$(notdir $(CURDIR))-test
# The network the run makes, removed after it.
DESKTOP_NETWORK = agentx-$(notdir $(CURDIR))_default
DESKTOP_COMPOSE = docker compose --file $(DESKTOP)/container/compose.yaml --project-name agentx-$(notdir $(CURDIR))

# CI builds the image beforehand with its layer cache, and passes an empty DESKTOP_BUILD.
DESKTOP_BUILD = $(DESKTOP_COMPOSE) build test

test-desktop:
	$(DESKTOP_BUILD)
	-docker rm --force $(DESKTOP_CONTAINER) > /dev/null 2>&1
	status=0; $(DESKTOP_COMPOSE) run --name $(DESKTOP_CONTAINER) $(if $(wildcard $(DESKTOP)/serve-durations.json),--volume $(CURDIR)/$(DESKTOP)/serve-durations.json:/src/$(DESKTOP)/serve-durations.json:ro) test $(if $(SHARD),node scripts/serve-shard.ts $(SHARD),pnpm test:serve) $(ARGS) || status=$$?; \
	rm -rf $(DESKTOP)/test-results; \
	docker cp $(DESKTOP_CONTAINER):/src/$(DESKTOP)/test-results $(DESKTOP)/ > /dev/null 2>&1; \
	docker cp $(DESKTOP_CONTAINER):/src/$(DESKTOP)/e2e/serve/__screenshots__ $(DESKTOP)/e2e/serve/ > /dev/null 2>&1; \
	docker rm $(DESKTOP_CONTAINER) > /dev/null; \
	docker network rm $(DESKTOP_NETWORK) > /dev/null 2>&1; \
	exit $$status

# The Help Center in docs/help-center: docs.json and the pages build, and every internal link and
# anchor points to a page or heading that exists. Needs Node 20.17 or later.
check-docs:
	cd $(DOCS) && npx --yes mint@$(MINT_VERSION) validate
	cd $(DOCS) && npx --yes mint@$(MINT_VERSION) broken-links --check-anchors
