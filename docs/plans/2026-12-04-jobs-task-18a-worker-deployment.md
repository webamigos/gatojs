# Jobs Task 18a: the worker in the Helm chart, the published worker image, the Railway runbook

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 18 (split: 18a here, 18b = `gato doctor`
warnings, egress `jobs` leg, `invoices` fixture and `assemble` combos in a second PR). Spec:
[2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §6.6, §12.2 (exposure rules), §13. Read the parent plan
with the rename applied (ADR-80). Strict mode (ADR-81). All text in code and tests is English.

**Branch:** `feat/jobs-operations` · **Depends on:** T9 (worker image), T17 (dashboard, merged) ·
**Versions:** `core` minor (chart and workflows; bump like `347b18f9`: `gato/modules/core.json`, `kit/modules/core.json`,
`.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`; update version literals in locked
tests afterwards). `jobs` is untouched unless a module file changes.

## Scope

1. **Helm chart** `deploy/helm/gatojs/`: values `worker.*`, `templates/worker-deployment.yaml`, an optional
   `templates/worker-service.yaml`, `NOTES.txt` additions, helm-unittest tests under `deploy/helm/gatojs/tests/`
   (`worker-deployment_test.yaml`, `worker-service_test.yaml`; extend `ingress_test.yaml` for the no-worker-ingress rule).
2. **Image publishing**: `.github/workflows/docker-publish.yml` also builds and publishes `ghcr.io/<repo>-worker`
   (multi-arch, same tags and digest handling as the app image) **only when `docker/worker.Dockerfile` exists** in the
   checked-out ref. Read the workflow and ADR-67 first and keep the existing app image behaviour byte-for-byte.
3. **Railway runbook**: a worker section in `docs/self-hosting.md` Railway chapter (second service from
   `docker/worker.Dockerfile`, same variables as the web service plus `REDIS_URL`, no public domain, private-network
   reach for the dashboard, volume-less).
4. **ADR-66 amendment** (`docs/adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md`):
   append an "Amendment: jobs" section: the worker calls only the configured Redis and database; the dashboard exposes no
   outbound calls; the egress `jobs` leg (18b) enforces it.

## Chart design (fixed so tests can be written first)

`values.yaml` gains (all documented with comments in YAML are allowed there; YAML is not a code file):

```yaml
worker:
  enabled: false
  replicaCount: 1
  image:
    repository: ""        # empty: "<image.repository>-worker"
    tag: ""               # empty: image.tag, then Chart appVersion
  port: 3100
  terminationGracePeriodSeconds: 35
  resources: { requests: { cpu: 100m, memory: 256Mi }, limits: { memory: 512Mi } }
  dashboard:
    enabled: false        # creates a ClusterIP Service for the worker port; never an Ingress
  nodeSelector: {}
  tolerations: []
  affinity: {}
```

Rules:
- `worker.enabled=false` (default): no worker object is rendered at all (no Deployment, no Service).
- `worker.enabled=true`: one `Deployment` named `<fullname>-worker`, labels with an extra
  `app.kubernetes.io/component: worker` (selector labels include the component so the web Service never selects worker
  pods and the worker Service never selects web pods), image `<worker repo>:<tag>`, `replicas: worker.replicaCount`,
  `terminationGracePeriodSeconds: 35`, container `worker` with port `http` = `worker.port`, env
  `JOBS_WORKER_PORT=<worker.port>` plus the same `envFrom` secret and non-secret `env` map as the web Deployment
  (`REDIS_URL` and the `JOBS_*` variables come from the Secret or `env`), the same pod and container security contexts,
  `readinessProbe` and `livenessProbe` `httpGet` `/health` on port `http`, no volume mounts, no PVC.
- Dashboard variables (`JOBS_DASHBOARD_USER`, `JOBS_DASHBOARD_PASSWORD`, `JOBS_DASHBOARD_READ_ONLY`) are read from the
  existing Secret and `env`; the chart never defines credentials itself.
- `worker.dashboard.enabled=true` renders `Service` `<fullname>-worker` (type `ClusterIP`, port `worker.port`,
  `targetPort: http`, selector = the worker's selector labels). Without it no worker Service exists.
- The chart never renders an `Ingress` for the worker, whatever the values (`ingress.*` applies to the web Service only;
  assert that with `worker.enabled=true, worker.dashboard.enabled=true, ingress.enabled=true` there is exactly one
  `Ingress` and its backend is the web Service).
- `worker.enabled=true` with `replicaCount` of the worker greater than 1 is allowed (BullMQ scales), nothing special.
- `NOTES.txt`: when `worker.enabled`, print how to read worker logs and (only when `worker.dashboard.enabled`) the
  `kubectl port-forward svc/<fullname>-worker 3100:<port>` command and a line that the dashboard is never exposed by an
  Ingress; when `worker.enabled` is false print nothing about workers.

## Behaviors (helm-unittest, workflow YAML checks)

1. `worker.enabled=false` → `worker-deployment.yaml` renders 0 documents; `worker-service.yaml` renders 0 documents.
2. `worker.enabled=true, existingSecret=app-env` → one `Deployment`, `metadata.name` = `RELEASE-NAME-gatojs-worker`
   (use the release name and chart name helm-unittest gives; follow `deployment_test.yaml` conventions),
   `spec.replicas: 1`, `spec.template.spec.terminationGracePeriodSeconds: 35`, container `worker` image
   `wa-app-worker:0.1.0` (default repository `wa-app` + `-worker`, tag from appVersion), port named `http` = 3100.
3. Probes: readiness and liveness `httpGet.path: /health`, `port: http`.
4. Env: container env contains `JOBS_WORKER_PORT` = `"3100"`, the `envFrom` secretRef is `app-env`, and non-secret
   `env.TARGET_ENV` is also present; with `worker.port=3200` → `JOBS_WORKER_PORT` `"3200"` and containerPort 3200.
5. Security: `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]` (same as the web pod);
   `automountServiceAccountToken: false`.
6. No volumes: `spec.template.spec.volumes` is absent even with `storage.provider=local`; no worker PVC is rendered.
7. Image overrides: `worker.image.repository=ghcr.io/acme/app-worker`, `worker.image.tag=1.2.3` → image
   `ghcr.io/acme/app-worker:1.2.3`; `image.tag=9.9.9` with no worker tag → `wa-app-worker:9.9.9`.
8. Labels: Deployment pod template labels include `app.kubernetes.io/component: worker`; the web Deployment's selector
   does not include the worker component and the web Service selector matches only the web pods (add assertions to the
   existing web tests: the web Service selector has no `component` key, the worker Service selector has `component: worker`).
9. `worker.dashboard.enabled=false` → no worker Service; `true` → one Service `ClusterIP`, port 3100, `targetPort: http`.
10. Never an Ingress for the worker: with `worker.enabled`, `worker.dashboard.enabled` and `ingress.enabled=true` plus a host,
    `ingress.yaml` renders exactly one Ingress whose backend service name is the web Service.
11. `NOTES.txt` (render with helm-unittest `notes` asserts or `helm template --show-only`): contains the port-forward
    command only when both worker flags are true; contains no "worker" text when `worker.enabled=false`.
12. `existingSecret` missing with the worker enabled → render fails with the existing `required` message.
13. Workflow: `docker-publish.yml` has a worker build job (or matrix leg) whose condition is
    `hashFiles('docker/worker.Dockerfile') != ''`, publishing `ghcr.io/${GITHUB_REPOSITORY,,}-worker`; the app image jobs
    are unchanged. Cover with a vitest test that parses the workflow YAML (find the existing workflow tests for the
    parsing helper; the test lives under `src/__tests__/` and must work in generated projects: skip when
    `.github/workflows/docker-publish.yml` does not exist) asserting the condition literal and the image name literal.
14. Docs: a vitest/doc test is NOT required; `docs/self-hosting.md` gets the Railway worker section and the existing
    doc tests (links, headings, doc budget tests if any) must still pass.

## Mutations to kill

Templates and workflows are proved by helm-unittest and the YAML test (no Stryker for them): a worker object rendered
when disabled; a worker Service without `dashboard.enabled`; an Ingress pointing at the worker; web Service selecting
worker pods; `terminationGracePeriodSeconds` other than 35; probe path other than `/health`; port not taken from
`worker.port`; worker image not suffixed `-worker`; app image jobs changed. If a vitest test is added for the workflow,
make each literal assertion fail when the workflow literal is changed.

## Gates

`npm run verify`, `helm lint deploy/helm/gatojs --strict` with the values used by `.github/workflows/helm.yml`, `helm unittest
deploy/helm/gatojs`, `helm template` with the workflow's kubeconform step if available locally (otherwise rely on CI),
`gato-code-review`. No Stryker unless production TypeScript changes.
