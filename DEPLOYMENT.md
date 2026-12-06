# Delivery and recovery

[Español](DEPLOYMENT.es.md)

Foundation and application are separate CDK stacks. Synth needs Node from `.nvmrc` and local ZIPs; it never reads secret values or performs lookups. The original API and Mongo/R2 data remain independent of infrastructure delivery.

## Local preparation

```sh
npm run check
npm run prepare:access
```

`check` includes isolated application/foundation synth and assembly review. `prepare:access` generates ignored `dist/delivery-access.json` for review of the external ceiling, foundation identities and the parameter sync identity; it does not install policies. Use `npm run prepare:access -- API_ID DISTRIBUTION_ID OAC_ID` (or explicit `--regional-bootstrap --cloudfront-bootstrap` for initial preparation) to constrain the actual API, distribution and OAC after initial creation. Initial bootstrap permissions are temporary and require separate review. The foundation executor cannot edit its ceiling, OIDC provider or foundation identities.

For a delivery assembly, supply `DEPLOYMENT_BUCKET`, exact `HEALTH_ROLE_ARN`, `IDENTITY_ROLE_ARN`, `CATALOG_ROLE_ARN`, `MANAGEMENT_ROLE_ARN`, `MEDIA_ROLE_ARN` and public settings described in [DEVELOPMENT](DEVELOPMENT.md), then run `npm run build` and `npm run synth`. `scripts/review-package.mjs` checks routing, origins, references and assets. `review_bundle.py` preserves the manifest, referenced metadata, templates, ZIPs, lockfile and reviewed revision with checksums; private files, symlinks, escapes and modified/missing bytes are rejected.

## Workflows

`ci.yml` (`Validate`, check `verify`) validates PRs into `dev` and `main` and every push to `dev`, without credentials.

On merge into `main`, `build-and-deploy.yml` validates that commit, packages without OIDC, prepares the application change set, executes it with a separate role without rebuilding, checks `GET https://$PUBLIC_DOMAIN_NAME/api/health` and only then `release.yml` publishes the tag and GitHub Release. When the application has no changes nothing is executed and verification still runs. The change set reviewer rejects removals and unproven replacements, so those are never delivered unattended.

AWS jobs require repository variable `DELIVERY_ENABLED=true` and, in environment `candidate`, `NETWORK_REVIEWED=true` and `RECOVERY_REVIEWED=true`. Without `DELIVERY_ENABLED` the run only validates and packages, and nothing is released; the next release PR stays blocked until delivery is enabled and rerun from `main`. Environment `candidate` has to allow branch `main`. Set `PREPARE_ROLE_ARN`, `CLOUDFORMATION_ROLE_ARN` and all non-sensitive synth references as repository variables.

A manual run from `main` retries delivery and release; `deploy=false` only packages and `recover_empty_stack` enables the recovery described below.

Foundation and parameters remain manual operations from `dev`:

- `foundation.yml`: default `apply=false`; AWS job additionally requires repository variable `FOUNDATION_ENABLED=true` and matching `FOUNDATION_APPROVED_SHA` in environment `foundation`. Its package job synthesizes without OIDC and passes the same template by artifact ID and checksum. The executor validates target, template and non-destructive changes before executing. Inputs carry observed API/distribution/OAC IDs and explicit temporary bootstrap flags.

Job-level gates must use repository variables because environment variables are available only after a job starts ([GitHub variable scope](https://docs.github.com/en/actions/reference/workflows-and-actions/variables#configuration-variable-precedence)).

Remote environments, OIDC provider, foundation identities, ceilings, secret values and variables must be installed through an explicitly authorized administration step. Workflow publication alone does not authorize any of those actions.

`DISTRIBUTION_ENABLED=false` is the default. A candidate can be enabled only with `CANDIDATE_IPS`, a comma-separated list of exact viewer IPs checked by a CloudFront Function using `event.viewer.ip`. Public mode also requires explicit `PUBLIC_ACCESS_ENABLED=true`, `PUBLIC_DOMAIN_NAME` and a compatible existing us-east-1 `PUBLIC_CERTIFICATE_ARN`; no certificate request or DNS change is part of this stack. Prod secret names do not enable traffic or effects.

## Runtime parameters

GitHub Actions Secrets in the `parameters` environment are the only source: `APP_MONGO_URI` (write), `JWT_SECRET_KEY`, `CATALOG_MONGO_URI` (intended as read-only; it may currently match the write URI), `RESEND_API_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `ORIGIN_VERIFY_TOKEN` (at least 32 characters). Parameters are not edited in the console.

[sync-parameters.yml](.github/workflows/sync-parameters.yml) runs only through `workflow_dispatch` from `dev`, with `PARAMETERS_SYNC_ENABLED=true` as a repository variable. The `domain` input selects `app-properties`, `database`, `email`, `object-storage`, `ingress` or `all`; other parameters are untouched. It validates and builds every JSON payload before authenticating, verifies account, region, branch and role, and publishes with `--overwrite` without reading values. The summary shows only names and versions. The `modo-playa-candidate-parameters` role is an external identity generated by `prepare:access` with its own boundary: only `ssm:PutParameter` on the five parameters and `kms:Encrypt`/`GenerateDataKey` through SSM with their context.

To load or rotate a value from VS Code: in the GitHub Actions extension open **Settings → Environments → parameters → Secrets** and create or replace the secret, or run `gh secret set NAME --env parameters` in the integrated terminal (it reads the value from standard input). Then run **Sync runtime parameters** on `dev` from the Workflows view or with `gh workflow run sync-parameters.yml --ref dev -f domain=email`, approve the environment and check the versions in the summary. If `MONGO_URI` changed, increment `CONFIGURATION_GENERATION` and deliver a revision before revoking the previous credential. If ingress changed, the runtime picks it up within 5 minutes and CloudFront on the next delivery: requests get 403 in between, so sync and deliver back to back.

When preparing the change set, `build-and-deploy.yml` reads `/modo-playa/prod/ingress` with the preparation role, masks the token and passes it as `OriginVerifyToken`; the reviewer accepts only that parameter with its value hidden.

## Recovery

Read actual CloudFormation status/events before another attempt. `CREATE_COMPLETE`, `UPDATE_COMPLETE` and `UPDATE_ROLLBACK_COMPLETE` allow a reviewed update; `REVIEW_IN_PROGRESS` is accepted only with no effective resources. `ROLLBACK_COMPLETE` recreation requires explicit `recover_empty_stack` and confirmation that every resource was deleted. In-progress or failed rollback states require a specific recovery decision; never retry blindly or widen IAM after AccessDenied.

Web revisions are immutable and retained. Code/config changes create a digest-named revision and move the same endpoint at weight 100. The change-set reviewer permits only the known retained revision cycle; replacements of function, endpoint, roles or distribution, unrelated removals and unproven Conditional replacements are rejected. Retained revisions remain available in Lambda after CloudFormation stops tracking them; recovery selects a known revision through a newly reviewed ingress/revision delivery. Record its ID and configuration before enabling traffic.

Recover cloud revision and ingress together. Keep Mongo, hashes, drafts, keys and confirmed R2 objects; do not restore over the active database or replay uncertain writes. Disable new mutations while diagnosing persistent failures. EC2 shutdown and traffic cutover require their own authorization.

`GET /docs` (also `/docs/`) serves Swagger UI and `GET /openapi.json` serves the generated contract through the protected health/JSON origin. Both live outside `/api`, with HEAD and OPTIONS routes; no separate documentation hosting resource is required. Managed validation must establish OAC/Bearer forwarding, direct-origin rejection, multipart limits, native binaries, timeout quotas and real connectivity before public access.
