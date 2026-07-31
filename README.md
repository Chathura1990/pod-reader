# Pod Reader

A read-only web console that lets **QA, Developers, and DevOps** inspect AWS EKS environments — cluster health, pods, workloads, config, logs, and more — without `kubectl`, kubeconfig files, or bastion access.

You sign in by pasting your short-term AWS access-portal credentials (optionally assuming an IAM role), and Pod Reader discovers every EKS cluster those credentials can reach across all regions. It follows the security model in [`docs/plan.md`](docs/plan.md): **no long-lived AWS credentials are stored** — pasted credentials live only in the server session (in memory, never on disk) and are discarded on sign-out or expiry. Everything is **read-only and audited**; Pod Reader never mutates a cluster.

```
pod_reader/
├── backend/     Node + TypeScript API (Express, AWS SDK v3, @kubernetes/client-node)
├── frontend/    React + Vite + TypeScript SPA
└── docs/        Plan, feature roadmap, implementation notes
```

## Features

- **Overview** — discovered clusters with health, KPIs, and an estate-wide "recent activity" event feed.
- **Pods** — namespace / text filters and an "unstable only" toggle; pod detail with containers, images, resources, conditions, and events.
- **Logs** — snapshot fetch, download, and **live tail** (follow) over a streaming connection.
- **Workloads** — Deployments, StatefulSets, DaemonSets, ReplicaSets, Jobs, CronJobs with drill-down to owned pods.
- **Network** — Services and Ingresses (routes, TLS).
- **Storage** — PersistentVolumeClaims, PersistentVolumes, StorageClasses.
- **Nodes** — status, roles, pressure, capacity; node detail lists pods scheduled there.
- **Namespaces** — list and jump-to filtering.
- **Policies** — HorizontalPodAutoscalers, ResourceQuotas, LimitRanges, PodDisruptionBudgets.
- **Config** — ConfigMaps, workload specs, and Secret **key names only** (values never shown).
- **Events** — per-cluster feed with level filtering.
- **Custom Resources** — CRD browser and generic instance viewer.
- **Helm** — installed releases (decoded from Helm's release secrets); view only.
- **Access (RBAC)** — Roles, ClusterRoles, and bindings (devops-gated).
- **Metrics** — CPU/memory charts on pod and node pages when Prometheus is configured.
- **⌘K command palette** — jump to any cluster or section.

See [`docs/implementation-plan.md`](docs/implementation-plan.md) for how these were built and [`docs/feature-ideas.md`](docs/feature-ideas.md) for the Freelens-derived roadmap.

## Quick start (local, dev)

Prereqs: Node 18+ and npm.

```bash
# 1. Backend
cd backend
cp .env.example .env          # AUTH_MODE=creds works out of the box
npm install
npm run dev                   # http://localhost:4000

# 2. Frontend (separate terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173 (proxies /api -> :4000)
```

Open http://localhost:5173.

> Restart the backend (`npm run dev`) whenever you change `backend/.env` — settings are read at startup. Re-run `npm install` in `frontend/` after pulling changes; it now depends on `recharts` for metrics charts.

## How to use it

1. **Get credentials.** In the AWS access portal, open the account, click **Access keys**, and copy the **option 2** `[profile]` block (`aws_access_key_id`, `aws_secret_access_key`, `aws_session_token`).
2. **Paste them** into the login screen's credentials box.
3. **Choose a role (optional).** Either:
   - Click **Load roles** — Pod Reader tests which IAM roles your credentials can actually assume and lists only the working ones in the dropdown, or
   - Paste a role ARN (or a whole `aws eks update-kubeconfig --role-arn "..." ...` command — the ARN is extracted) into the manual field, or
   - Leave it blank to use your pasted identity directly.
4. Click **Connect and continue →**. Login succeeds as long as your credentials are valid; the role only governs per-cluster access.
5. **Pick a cluster** on the overview page, then use the tabs (Pods, Workloads, Network, Storage, Nodes, Namespaces, Policies, Config, Events, CRDs, Helm, Access) to inspect it. Press **⌘K / Ctrl-K** anywhere to jump around.
6. **Sign out** from the header to discard the session. You can re-connect with different credentials or a different role without restarting anything.

## Auth modes (`AUTH_MODE` in `backend/.env`)

- **`creds` (default):** paste short-term AWS credentials at login (the flow above). Validated with STS `GetCallerIdentity`; held in memory for the session only. `CREDS_USER_ROLE` sets the app-level role granted after connecting (default `devops`).
- **`dev`:** injects a stub user (no IdP, no AWS) for UI work. Set `DEV_USER_ROLE`.
- **`oidc`:** IAM Identity Center via OIDC; fill the `OIDC_*` values and map groups with `ROLE_MAPPINGS`.

## Cluster discovery (no hardcoded environments)

Environments are **not** configured by hand. On connect, the backend enumerates regions (EC2 `DescribeRegions`, or the `EKS_REGIONS` list) and calls `eks list-clusters` in each; every cluster it finds becomes a selectable card — the same idea as a `select_eks_cluster` shell helper, but across all regions.

Cluster access precedence: **the role ARN you pick/enter at login → the configured `EKS_ADMIN_ROLE_NAME` → your pasted identity directly**. If assuming a role is denied for a cluster, Pod Reader automatically falls back to using your pasted credentials directly for that cluster.

Relevant settings (`backend/.env`):

- `EKS_REGIONS` — `all` (default) enumerates enabled regions, or a comma list like `eu-west-1,eu-west-2` (faster).
- `EKS_ADMIN_ROLE_NAME` — role assumed for cluster access when none is chosen at login. Default `PlatformEKSAdminRole`.
- `EKS_ASSUME_ADMIN_ROLE` — `true`/`false`.
- `ENVIRONMENTS` — optional manual override JSON; leave unset for discovery.

## Metrics (optional, Prometheus)

CPU/memory charts on the pod and node pages require a Prometheus endpoint. Set it in `backend/.env` (there is no in-app field — it's server config):

```
PROMETHEUS_URL=http://prometheus.monitoring.svc:9090   # reachable from the backend
PROMETHEUS_BEARER=                                     # optional auth token
```

The backend process must be able to reach that URL over the network (from a laptop, use an ingress URL or `kubectl port-forward` and point at `http://localhost:9090`). Left empty, the pages show a tidy "metrics not configured" note. (Amazon Managed Prometheus needs SigV4-signed requests, which this simple client doesn't do yet.)

## What the backend needs in AWS

Your pasted identity (or the role it assumes) needs, across the regions you care about:

1. `eks:ListClusters` and `eks:DescribeCluster` (and optionally `ec2:DescribeRegions` for `EKS_REGIONS=all`). `iam:ListRoles` and `sts:AssumeRole` are used by the login "Load roles" feature — both optional (manual ARN entry works without them).
2. The role you assume mapped in each cluster to a least-privilege read `ClusterRole`. A ready-to-apply manifest covering every resource these pages read (`get`/`list`/`watch` on pods, pods/log, workloads, network, storage, events, nodes, config, policies, RBAC, CRDs, …) is in [`backend/deploy/rbac.yaml`](backend/deploy/rbac.yaml). Apply it and bind your role to the `pod-reader` group (via an EKS access entry or `aws-auth`).

## Recent fixes

- **Login no longer masks errors.** A failed connect used to always show "Not authenticated"; it now surfaces the real reason (e.g. expired credentials, or a Kubernetes RBAC denial with the specific resource).
- **Login works without a role, and wrong-then-right role selection works.** You can connect without choosing a role. If you pick a wrong role, an STS/discovery hiccup no longer blocks login, and after signing out you can reconnect with the correct role **without restarting the backend** (the per-cluster access-mode cache is now keyed by role + credentials and only remembers a working choice).
- **Roles dropdown shows only assumable roles.** "Load roles" probes `sts:AssumeRole` and lists only the roles your credentials can actually assume, instead of every role in the account.
- **Cluster-side auth errors are clear.** A `403` from the cluster now reads "Kubernetes RBAC denied this read" with detail, and per-page sections degrade individually instead of blanking the page.
- **UI fixes.** The login role dropdown and the "Recent activity" feed no longer overflow their containers.

## Troubleshooting

- **A cluster card shows "Unreachable".** The card shows the reason — usually assume-role denied (pick/enter a role you can assume, or rely on the direct-credential fallback) or a Kubernetes RBAC gap (apply `deploy/rbac.yaml` and bind your role).
- **A page (Helm / CRDs / Access / Policies / …) errors after an update.** Restart the backend so it serves the latest routes; a page that still errors will name the missing RBAC permission.
- **"Load roles" returns nothing.** Either `iam:ListRoles` is denied (enter the ARN manually) or none of your roles are assumable (you likely don't need a role — leave it blank). Cross-account roles aren't discoverable this way; use the manual field.
- **Metrics say "not configured".** Set `PROMETHEUS_URL` and restart the backend.

## Author & ownership

- **Author / maintainer:** Chathura Rajapakse — chathurasanjeew@gmail.com
- **License:** Proprietary / internal use only

© 2026 Chathura Rajapakse

See [`docs/plan.md`](docs/plan.md) for the full design and roadmap.
