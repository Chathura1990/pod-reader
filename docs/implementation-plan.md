# Pod Reader — Implementation Plan for Remaining Features

This plan turns [`docs/feature-ideas.md`](feature-ideas.md) into concrete, buildable work. Everything here stays **read-only** and reuses the existing architecture: session-scoped AWS credentials → `getClients(env, creds)` → `@kubernetes/client-node` → domain models → REST under `/api/environments/:envId/...`, with RBAC and audit on every read.

Conventions used throughout:

- **Backend:** add a service function in `backend/src/services/` (new files per area), a route under `backend/src/routes/api.ts` (or split into per-area routers), and a domain type in `backend/src/types.ts`. Reuse the short-TTL `cached()` helper and `Promise.allSettled` tolerance already established.
- **Frontend:** add a typed method to `frontend/src/api.ts`, a page under `frontend/src/pages/`, a route in `App.tsx`, and a nav entry. Reuse existing components (`StatusPill`, tables, `.panel`, KPI tiles).
- **RBAC:** every new resource type must be added to the read `ClusterRole` in `backend/deploy/rbac.yaml`. A running list is maintained in the "RBAC additions" section at the end.
- **Isolation & caching:** all cache keys already include the caller identity (`idKey(creds)`); keep that for every new cached read.

---

## Phase 0 — Cross-cutting foundations (build first)

These unblock several features and should land before the feature pages.

**Namespace service + global namespace filter.** Add `listNamespaces(env, creds)` (`core.listNamespace()`) returning name + status + age. On the frontend, add a `NamespaceContext` (React context) holding the selected namespace, persisted in `localStorage` per env, and a namespace `<select>` in the cluster sub-header. All list pages read from this context and pass `?namespace=` to the API. Empty selection = all namespaces (uses the `*ForAllNamespaces` calls we already added).

**Generic list scaffolding.** Extract the repeated "toolbar + filter + table + loading/error/empty" pattern from `EnvironmentView` into a reusable `<ResourceTable>` component (columns config, row link, text filter, auto-refresh interval). Every new list page uses it, cutting each page to ~40 lines.

**WebSocket channel (for live features).** Add a WS endpoint `/api/stream` in the backend (using `ws`), authenticated by the same session cookie. It multiplexes: log-follow (Phase 3) and optional list watches later. Establish the pattern once here: verify session → look up env + creds → open the upstream Kubernetes watch/log stream → pipe to the client → clean up on close. If we prefer to defer WS, Server-Sent Events (SSE) over the existing Express app is a lighter alternative for one-way streams (logs, events).

**Per-area routers.** `api.ts` is getting large; split into `routes/{pods,config,workloads,events,network,nodes,storage,metrics,rbac,helm,crd}.ts`, each mounted under `/api/environments/:envId`. Move `resolveEnv`/RBAC helpers into a shared `routes/_env.ts`.

---

## Phase 1 — Events feed + cluster issues

**Why first:** highest triage value and it lights up the "Recent activity across environments" panel from the overview mockup.

**Backend.** New `services/eventsService.ts`:

- `listEvents(env, namespace, creds)` → `core.listEventForAllNamespaces()` or `core.listNamespacedEvent(ns)`. Map to `{ type, reason, message, involvedObject: {kind,name,namespace}, count, firstSeen, lastSeen, source }`, sorted by `lastSeen` desc.
- `clusterIssues(env, creds)` → filter events to `type === 'Warning'` within a recent window (e.g. last hour) and also derive issues from unstable pods (reuse `listPods`). Return a compact list for the summary card.
- Estate-wide feed: a new top-level route `GET /api/events/recent` that fans out `clusterIssues` across all session environments (bounded concurrency), merges, sorts, and returns the newest N — this powers the dashboard panel.

**Routes.** `GET /environments/:envId/events?namespace=`, `GET /environments/:envId/issues`, `GET /events/recent`. Audit action `view_events`.

**Frontend.** `pages/Events.tsx` (per-cluster table: severity icon, reason, object, message, count, age; filter by type/namespace/text). On the dashboard, add the **Recent activity across environments** panel consuming `/events/recent`, with env tag, component/object, message, level, and relative time — matching the mockup.

**RBAC:** `events` (already present).

---

## Phase 2 — Workloads view

**Backend.** New `services/workloadsService.ts` generalising the existing `workloadSpecs`:

- `listWorkloads(env, namespace, creds)` querying, in parallel with `allSettled`: `apps.listDeployment*`, `apps.listStatefulSet*`, `apps.listDaemonSet*`, `apps.listReplicaSet*`, `batch.listJob*`, `batch.listCronJob*` (add `BatchV1Api` to `getClients`). Normalise each to `{ kind, name, namespace, desired, ready, updated, available, images[], age, health }`, where `health` is derived (ready===desired → healthy; 0 ready → down; else degraded).
- `workloadDetail(env, ns, kind, name, creds)` → the specific read + owned pods (match by `spec.selector` labels via `listPods` label filtering).

**Routes.** `GET /environments/:envId/workloads?namespace=`, `GET /environments/:envId/workloads/:kind/:namespace/:name`.

**Frontend.** `pages/Workloads.tsx` (grouped by kind, health pill, ready/desired, images) and `pages/WorkloadDetail.tsx` (spec summary + the pods it owns, linking to existing pod detail). Add "Workloads" to cluster nav alongside "Pods".

**RBAC:** add `daemonsets`, `replicasets`, `jobs`, `cronjobs` (deployments/statefulsets already present).

---

## Phase 3 — Live log tailing

**Backend.** Extend the WS channel: message `{type:'logs', env, namespace, pod, container, sinceSeconds}` opens `core.readNamespacedPodLog(..., follow=true)` as a stream (the client-node lib supports `Log.log()` with a follow flag and a writable stream). Pipe chunks to the socket; stop on client close or pod termination. Keep the existing REST `logs` endpoint for download/snapshot. Audit `stream_logs` on open.

**Frontend.** Enhance the log panel in `PodDetail.tsx`: a "Follow" toggle that opens the WS, appends lines to a virtualized viewer (cap buffer, e.g. 5k lines), with pause/resume and the existing container/tail controls. Download continues to use the REST route.

**RBAC:** `pods/log` (already present).

---

## Phase 4 — Nodes, Network, and richer navigation

**Nodes.** `services/nodesService.ts`: `listNodes(env, creds)` (`core.listNode()`) → `{ name, ready, roles, kubeletVersion, conditions[], taints[], capacity, allocatable, age }`; `nodeDetail` adds pods scheduled on the node (`listPods` filtered by `spec.nodeName`). Route `GET /environments/:envId/nodes`, `.../nodes/:name`. Page `pages/Nodes.tsx` (Ready/NotReady pill, roles, pressure conditions). RBAC: `nodes` (present).

**Network.** `services/networkService.ts` (all `allSettled`): Services (`core.listService*`), Endpoints/EndpointSlices (`core.listEndpoints*`, `discovery.listEndpointSlice*` — add `DiscoveryV1Api`), Ingresses (`networking.listIngress*` — add `NetworkingV1Api`). Normalise to compact rows (type, clusterIP, ports, selector; ingress hosts/paths/TLS). Route `GET /environments/:envId/network?namespace=`. Page `pages/Network.tsx` with sections. RBAC: add `services`, `endpoints`, `endpointslices`, `ingresses`.

**Namespaces page + quick search.** `pages/Namespaces.tsx` (name, status, age) reusing the Phase-0 namespace service. Add a **command palette** (`Cmd/Ctrl-K`) that fuzzy-searches across the current cluster's pods/workloads/namespaces (client-side over already-fetched lists first; optional server search later) and jumps to the matching detail page.

---

## Phase 5 — Metrics dashboards (needs Prometheus)

**Prereq/config.** Metrics require a Prometheus endpoint reachable per environment. Add optional config `PROMETHEUS_URL` per env (or a discovery convention, e.g. an in-cluster service the assumed role can query via the API server proxy). Gate the whole feature behind "metrics available" so clusters without Prometheus simply don't show charts.

**Backend.** `services/metricsService.ts`: query range vectors (CPU, memory, network RX/TX, disk) for cluster/node/namespace/workload/pod scopes, returning time-series arrays. Route `GET /environments/:envId/metrics?scope=&target=&range=`. Cache with a short TTL keyed by scope+target+range+identity.

**Frontend.** A small charts library (Recharts is already permitted in the artifact stack; for the app, add `recharts` to the frontend deps). Add metrics widgets to the cluster overview, node detail, and pod detail (CPU/memory sparklines + a range selector: 1h/6h/24h). Empty/absent Prometheus → a tidy "metrics not configured" note.

**RBAC:** none extra if proxying Prometheus through the API server requires `services/proxy` — add `services/proxy` only if that access path is used; otherwise network egress to Prometheus is a deployment concern.

---

## Phase 6 — Remaining read-only resources

Each of these is a thin list/detail page following the Phase-0 scaffolding; group them under a "More" section in cluster nav.

**Storage.** `core.listPersistentVolumeClaim*`, `core.listPersistentVolume()`, `storage.listStorageClass()` (add `StorageV1Api`). RBAC: `persistentvolumeclaims`, `persistentvolumes`, `storageclasses`.

**Config extras.** HorizontalPodAutoscalers (`autoscaling.listHorizontalPodAutoscaler*` — add `AutoscalingV2Api`), ResourceQuotas, LimitRanges (`core.*`), PodDisruptionBudgets (`policy.listPodDisruptionBudget*` — add `PolicyV1Api`). RBAC: `horizontalpodautoscalers`, `resourcequotas`, `limitranges`, `poddisruptionbudgets`.

**Custom Resources.** `apiextensions.listCustomResourceDefinition()` (add `ApiextensionsV1Api`) for the CRD browser; generic CR instances via `CustomObjectsApi.listNamespacedCustomObject/listClusterCustomObject`. Page: pick a CRD → list its instances → generic detail (rendered YAML). RBAC: `customresourcedefinitions` + `get/list/watch` on the specific CR groups the estate uses (documented as an install step since it's cluster-specific).

**RBAC viewer.** `rbac.listRole*`, `listClusterRole()`, `listRoleBinding*`, `listClusterRoleBinding()` (add `RbacAuthorizationV1Api`). Read-only pages showing rules and subjects. RBAC: `roles`, `clusterroles`, `rolebindings`, `clusterrolebindings`.

**Helm releases (read-only).** Helm 3 stores releases as Secrets of type `helm.sh/release.v1`. `services/helmService.ts` lists those Secrets (metadata only), decodes the gzipped release payload server-side, and exposes name, revision, status, chart, app version, updated, and rendered notes/values — **view only**, no install/upgrade/rollback. Route `GET /environments/:envId/helm`, `.../helm/:namespace/:name`. RBAC: relies on existing `secrets` list; note that reading release payloads means the app decodes Secret data of that type only (still never exposes arbitrary Secret values).

---

## Phase 7 — Polish & hardening

Wire every new read into the **audit** log with a specific action name. Add **empty/permission-denied** handling per section (reuse the `errors[]` pattern from the config endpoint so a denied resource degrades gracefully instead of failing the page). Add **loading skeletons** and keep the 15s auto-refresh consistent. Extend the **verification** step: a small integration harness that, given a kubeconfig to a kind/minikube cluster, hits each new endpoint and asserts shape (run in CI, not against real AWS). Update `README.md` and `docs/plan.md` feature matrix.

---

## RBAC additions (single consolidated ClusterRole change)

Add these resources (verbs `get`, `list`, `watch`) to `backend/deploy/rbac.yaml` as features land:

- Core: `namespaces`, `services`, `endpoints`, `persistentvolumeclaims`, `persistentvolumes`, `resourcequotas`, `limitranges` (plus existing `pods`, `pods/log`, `configmaps`, `events`, `nodes`, `secrets`).
- apps: `daemonsets`, `replicasets` (plus existing `deployments`, `statefulsets`).
- batch: `jobs`, `cronjobs`.
- networking.k8s.io: `ingresses`.
- discovery.k8s.io: `endpointslices`.
- autoscaling: `horizontalpodautoscalers`.
- policy: `poddisruptionbudgets`.
- storage.k8s.io: `storageclasses`.
- rbac.authorization.k8s.io: `roles`, `clusterroles`, `rolebindings`, `clusterrolebindings`.
- apiextensions.k8s.io: `customresourcedefinitions` (+ per-estate CR groups).

Ship RBAC changes incrementally with each phase so a cluster only needs the permissions for the features enabled.

---

## Effort & sequencing summary

| Phase | Feature | Rel. effort | New deps | Notes |
|------|---------|-------------|----------|-------|
| 0 | Namespace filter, ResourceTable, WS/SSE channel, router split | M | `ws` (if WS) | Foundation for the rest |
| 1 | Events feed + cluster issues + estate activity panel | S–M | — | Highest immediate value |
| 2 | Workloads view + detail | M | — | `BatchV1Api` |
| 3 | Live log tailing | M | `ws` | Builds on Phase 0 channel |
| 4 | Nodes, Network, Namespaces, command palette | M–L | — | Several APIs |
| 5 | Metrics dashboards | L | `recharts`, Prometheus | Gated on Prometheus availability |
| 6 | Storage, config extras, CRDs, RBAC viewer, Helm releases | L | several k8s API clients | Thin pages, many of them |
| 7 | Audit/empty-state/skeletons, integration tests, docs | S–M | kind (CI) | Continuous |

Recommended delivery order is the phase order above: Phase 0 then 1 give the biggest visible payoff (the overview activity panel and triage), Phases 2–4 round out day-to-day inspection, and Phases 5–6 are additive breadth that can ship in any order as demand and permissions allow.
