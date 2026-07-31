# Feature ideas for Pod Reader (informed by Freelens)

Freelens is a full Kubernetes IDE, so a large part of it is **mutating** (edit, delete, scale, exec, port-forward, drain, Helm install/upgrade, RBAC changes, extensions). Pod Reader is deliberately **read-only**, so the useful ideas are the *inspection* features. Below they're grouped by how well they fit our product and how much effort/permission they need.

## What we have today

Cluster discovery and selection, an environment overview with health/KPIs, a pod list (with filters and an "unstable only" view), pod detail (containers, images, resources, events, conditions), a config viewer (ConfigMaps + workload specs + Secret key-names), and log view/download. All read-only, credential-scoped, audited.

## Tier 1 — natural next steps (read-only, little/no extra permission)

These reuse the same Kubernetes reads we already do and match what QA/Dev/DevOps ask for most.

A **Workloads view** per cluster — Deployments, StatefulSets, DaemonSets, ReplicaSets, Jobs and CronJobs with desired/available replicas and health, so you see the component rather than raw pods. We already read Deployments and StatefulSets for the config page; this generalises it into a first-class list with drill-down to the pods each one owns.

A **cluster Events feed** — a namespace-filterable stream of Kubernetes events (Warning/Normal, reason, object, count, age), plus a "cluster issues" summary that aggregates current warnings. This is exactly the "Recent activity across environments" panel from the overview mockup, now backed by real data, and it's the fastest triage tool for "what just broke".

**Live log tailing** — we can already view and download logs; adding follow/stream (via the Kubernetes watch/log-follow endpoint over a WebSocket) lets users watch logs in real time instead of re-fetching.

A **Network view** — read-only Services, Endpoints/EndpointSlices, and Ingresses so users can see how a component is exposed and what backs it (no port-forwarding, which is mutating).

A **Nodes view** — node list with conditions, capacity, allocatable and taints, so DevOps can spot node pressure or NotReady nodes (read-only; no cordon/drain).

**Namespaces list + a global namespace filter** applied across every list view, and a **command palette / quick search** to jump straight to a pod, workload, or cluster by name.

## Tier 2 — high value, needs extra setup or permissions

**Metrics dashboards** (CPU / memory / network / disk) at cluster, node, namespace, workload and pod level. Freelens sources these from Prometheus; we'd need a Prometheus endpoint reachable per cluster. Big usability win for QA/Dev ("is it slow or is it broken?") but it's the largest addition.

**Storage view** — PersistentVolumeClaims, PersistentVolumes and StorageClasses (read-only).

**More config resources** — HorizontalPodAutoscalers (targets vs current), ResourceQuotas, LimitRanges, and PodDisruptionBudgets. All read-only and cheap once the RBAC allows listing them.

**Custom Resources** — a CRD browser plus a generic viewer for any custom resource instance, so operator-managed objects (common in platform estates) are visible too.

**RBAC viewer** — read-only Roles, ClusterRoles, RoleBindings and ClusterRoleBindings, so DevOps can answer "who can do what here" without editing anything.

**Helm releases viewer** — list installed releases with their revisions, merged values, rendered resources and notes (read-only; no install/upgrade/rollback).

## Tier 3 — deliberately excluded (mutating)

To preserve the read-only guarantee and the small security blast radius, we should **not** add: exec/shell/attach into pods, node shells, port-forwarding, scale/restart/trigger/suspend, cordon/drain, YAML edit/apply/delete, Helm install/upgrade/rollback/delete, ServiceAccount token creation, RBAC edits, or the extensions manager. Likewise, revealing Secret *values* stays off by default (we already show key names only). If any interactive action is ever wanted, it should be a separate, explicitly gated capability — not folded into Pod Reader's read path.

## Suggested order

1. Events feed + cluster issues (unlocks the overview "recent activity" panel).
2. Workloads view with drill-down to pods.
3. Live log tailing.
4. Nodes + Network + Namespaces views with a global namespace filter and quick search.
5. Metrics (if a Prometheus endpoint is available), then Storage / extra config / CRDs / RBAC viewer / Helm releases as follow-ons.
