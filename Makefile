# TypeScript protobuf stubs for src/api/gen — generated from the public
# workspace-api protos, pinned to WORKSPACE_API_VERSION. Regenerate with
# `make proto` (or `proto-workspace`); CI drift-checks that the committed
# stubs match the pinned tag.
#
# The input is passed as a module root, not a proto/ subdirectory, so buf
# reads the repo's own buf.yaml — the protos import each other by bare
# filename and only resolve against their declared module.
#
# The same pinned checkout also gives src/api/gen/pipeline.schema.json, the
# published schema of a pipeline file: unit tests run the guided forms' output
# through it, and the drift check holds it to the pin with the stubs.
#
# protoc-gen-es is pinned in buf.gen.yaml; keep it in step with
# @bufbuild/protobuf in package.json — an unpinned plugin rewrites every
# stub's header and fails the drift check spuriously.

# A tag, or a full 40-character commit sha while a paired workspace-api change is unreleased
# (fetched by ref, so either works). Move it to the tag at release.
WORKSPACE_API_VERSION := f8a7b60e71d0b5f4d0d37f9d73d6119abe4fe363
WORKSPACE_API_REPO := https://github.com/fairtier/workspace-api

# Local development only: point at an existing workspace-api checkout to
# generate from its working tree instead of cloning the pinned tag, e.g.
#   make proto WORKSPACE_API_SRC=../workspace-api
# Stubs generated this way are ahead of the pin, so CI's drift check fails
# until the protos are tagged upstream and WORKSPACE_API_VERSION is bumped.
WORKSPACE_API_SRC ?=

.PHONY: default proto proto-workspace

default: proto

proto: proto-workspace

ifeq ($(strip $(WORKSPACE_API_SRC)),)
proto-workspace:
	rm -rf .workspace-api-src
	git init --quiet .workspace-api-src
	git -C .workspace-api-src fetch --quiet --depth 1 $(WORKSPACE_API_REPO) $(WORKSPACE_API_VERSION)
	git -C .workspace-api-src -c advice.detachedHead=false checkout --quiet FETCH_HEAD
	rm -f src/api/gen/*_pb.ts
	buf generate --template buf.gen.yaml .workspace-api-src
	cp .workspace-api-src/schemas/pipeline.schema.json src/api/gen/pipeline.schema.json
	rm -rf .workspace-api-src
else
proto-workspace:
	rm -f src/api/gen/*_pb.ts
	buf generate --template buf.gen.yaml $(WORKSPACE_API_SRC)
	cp $(WORKSPACE_API_SRC)/schemas/pipeline.schema.json src/api/gen/pipeline.schema.json
endif
