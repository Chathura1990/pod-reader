# Pod Reader — Application Plan

A hosted web application that lets **QA, Developers, and DevOps** inspect the health of AWS EKS environments: how many pods exist, which are running vs unstable, environment-level health, component configuration, and on-demand log download — authenticated through the AWS access portal (IAM Identity Center / SSO).

---

## 1. Goals & Scope

**Primary goal:** Give non-cluster-admins a fast, read-mostly window into EKS environments without needing `kubectl`, local kubeconfig files, or bastion access.

**In scope (v1):**

- Multi-environment view (dev / staging / prod, multiple EKS clusters and accounts).
- Environment health summary: pod counts, ready vs not-ready, restart counts, node pressure.
- Pod list per namespace/component with live status (Running, Pending, CrashLoopBackOff, etc.).
- Drill-down into a pod: containers, images, resource requests/limits, recent events, restart reasons.
- Read component configuration: ConfigMaps and (redacted) Secret keys, Deployment/StatefulSet specs.
- Download logs from a pod/container (current + previous instance), with time-range selection.
- Role-based access so QA/Dev see what they need while prod stays guarded.

**Out of scope (v1):** Writing/mutating cluster state (no restarts, scaling, edits), CI/CD, cost analytics, alerting/paging. These are candidate v2+ items.

**Non-goals:** Replacing Datadog/Grafana for long-term metrics, or replacing `kubectl` for operators who need full write access.

---

## 2. Users & Roles

| Role | Typical need | Default permissions |
|---|---|---|
| **QA** | Confirm a build is deployed and healthy in a test env; check which version/image is running; pull logs when a test fails. | View non-prod environments; view pods, events, config (redacted); download logs. |
| **Developer** | Debug why a component is unstable; read config; compare env versions; grab logs. | View non-prod + optionally read-only prod; full config read (still secret-redacted); download logs. |
| **DevOps / SRE** | Cross-environment health, node-level pressure, prod visibility, audit. | All environments incl. prod; node/cluster views; audit log access; manage app users & role mappings. |

Roles map to **IAM Identity Center groups** so access mirrors existing org structure rather than being managed twice.

---

## 3. Authentication & Credential Model (critical design)

Because this is a **hosted** app touching multiple AWS accounts, the guiding principle is: **never store long-lived AWS credentials, and never ask users to paste access keys.**

Recommended flow:

1. **User login** — The web app is registered as an application in **IAM Identity Center**. Users sign in through the AWS access portal (OIDC/SAML SSO). The app receives the user's identity and group memberships — no AWS keys involved.
2. **Per-environment role assumption** — Each EKS cluster/account has a dedicated **read-only IAM role** (e.g. `pod-reader-ro`). The backend assumes that role via STS `AssumeRole` using the app's own service identity, scoped by the signed-in user's group. Credentials returned are short-lived (15–60 min) and held only in memory / short-TTL cache.
3. **EKS access** — The assumed role is granted read-only Kubernetes RBAC via an **EKS access entry / access policy** (or `aws-auth` mapping) bound to a `ClusterRole` limited to `get`/`list`/`watch` on pods, deployments, configmaps, events, nodes, and `pods/log`. **No Secret value read** — only key names — unless a separate, explicitly gated role is used.
4. **Session** — App issues its own short-lived session (JWT/secure cookie). AWS session credentials are refreshed transparently and discarded on logout/expiry.

This means the app's blast radius is bounded by the read-only IAM roles and Kubernetes RBAC — even a full app compromise cannot mutate clusters.

> The project description mentions "adding AWS access portal account credentials." The above achieves that intent (users bring their AWS-portal identity) **without** the security liability of storing keys. If a simpler stopgap is unavoidable, a fallback is documented in §10.

---

## 4. High-Level Architecture

```
                         ┌─────────────────────────────┐
   Browser (SPA)  ──────▶│         Web / API layer       │
   React + charts        │  - SSO (Identity Center OIDC) │
                         │  - Session & RBAC             │
                         │  - REST/GraphQL + WebSocket   │
                         └───────────────┬───────────────┘
                                         │  assume read-only role (STS)
                         ┌───────────────▼───────────────┐
                         │   Cluster Access Service       │
                         │  - K8s client per env          │
                         │  - short-TTL status cache      │
                         │  - log streaming/proxy         │
                         └───────────────┬───────────────┘
                        ┌────────────────┼────────────────┐
                   ┌────▼────┐      ┌────▼────┐      ┌────▼────┐
                   │ EKS dev │      │ EKS stg │      │ EKS prod│
                   └─────────┘      └─────────┘      └─────────┘

   Cross-cutting: Audit log store · Secrets manager (app config) · Metrics/health
```

**Components:**

- **Frontend SPA** — React (TypeScript). Environment dashboards, pod tables, drill-down, config viewer, log download. Live status via WebSocket/SSE.
- **API / BFF layer** — Handles SSO, session, RBAC enforcement, request shaping. Node.js (NestJS) or Go.
- **Cluster Access Service** — Wraps the Kubernetes API per environment using the AWS SDK + `client-go`/`@kubernetes/client-node`. Owns STS assume-role, a short-TTL cache of cluster status (to avoid hammering the API server), and log proxying/streaming.
- **Datastore** — Small relational DB (Postgres) for app config, environment registry, user↔role mappings, and the **audit log**. No cluster state is persisted long-term.
- **Secrets** — App's own secrets (DB creds, OIDC client secret) in AWS Secrets Manager / SSM Parameter Store.

---

## 5. Core Features (detailed)

**Environment dashboard.** Grid of environments, each a health card: overall status (green/amber/red derived from ready pods, restart spikes, node conditions), pod totals (running / pending / failed), and last-refreshed time.

**Pod list.** Per environment → namespace/component filter. Table columns: name, component, status, ready (e.g. 1/1), restarts, age, node, image tag. Color-coded status; quick filter for "unstable only" (CrashLoopBackOff, ImagePullBackOff, high restarts, not-ready).

**Pod detail.** Containers with images and resource requests/limits, current phase & conditions, recent Kubernetes **events**, last-termination reason/exit code, owning workload (Deployment/StatefulSet) and its desired vs available replicas.

**Config viewer.** Read ConfigMaps and workload specs for a component; render as syntax-highlighted YAML/JSON with search. **Secrets:** show only key names and metadata, values masked, gated behind DevOps role (and audited) if reveal is ever enabled.

**Log download.** Choose pod → container → current or previous instance → optional time range / tail-N. Stream to browser and offer download as `.log`/`.txt` (gzip for large). Optionally live-tail via WebSocket. Every download is audited.

**Version/deploy visibility (nice-to-have v1.5).** Show the running image tag per component across environments side-by-side so QA can confirm "is my build actually in staging?"

---

## 6. Data Model (app DB, minimal)

- `environments` — id, name, aws_account_id, region, cluster_name, iam_role_arn, tier (dev/stg/prod), enabled.
- `role_mappings` — identity_center_group → app_role → allowed environment tiers.
- `audit_events` — user, action (view_pod / read_config / download_logs / reveal_secret), environment, target (namespace/pod/container), timestamp, source IP, result.
- `app_settings` — refresh intervals, cache TTLs, feature flags.

No pod/log data is stored; it is fetched live and streamed through.

---

## 7. Security & Compliance

- Read-only IAM roles + least-privilege Kubernetes RBAC (`get`/`list`/`watch` only; `pods/log`).
- Short-lived STS credentials, held in memory, never logged.
- Secret **values** never exposed by default; key-name-only view; any reveal is DevOps-gated and audited.
- **Prod access** requires explicit group membership; optionally step-up auth for log/secret access in prod.
- Full **audit trail** of every read/download, immutable, exportable.
- Transport: TLS everywhere; app secrets in Secrets Manager; SPA served with strict CSP.
- Rate limiting / caching to protect cluster API servers from accidental load.

---

## 8. Tech Stack (recommended)

- **Frontend:** React + TypeScript, a component lib (e.g. shadcn/ui or MUI), charts via Recharts, log viewer via a virtualized list.
- **Backend:** Go (kubernetes `client-go`, AWS SDK v2) for the cluster service — strong K8s ecosystem fit; or Node.js/NestJS if team prefers one language. BFF in the same runtime.
- **Auth:** IAM Identity Center as OIDC/SAML IdP; app session via short-lived JWT + secure httpOnly cookie.
- **Datastore:** PostgreSQL (RDS/Aurora Serverless).
- **Hosting:** Containerized on EKS or ECS Fargate behind ALB; the app's own service role is the STS assume-role principal.
- **Observability:** structured logs, health/readiness probes, metrics to existing stack (Datadog/CloudWatch).

---

## 9. Delivery Roadmap (phased)

**Phase 0 — Foundations (1–2 wks).** IAM read-only roles + EKS RBAC in one account; SSO app registration; skeleton backend that assumes role and lists pods; environment registry.

**Phase 1 — Read MVP (2–4 wks).** Environment dashboard, pod list with status + "unstable only" filter, pod detail, single-environment. Audit logging from day one.

**Phase 2 — Config + logs (2–3 wks).** ConfigMap/spec viewer (secret key-names only), log download + live tail, multi-environment support.

**Phase 3 — Roles & hardening (2 wks).** Full RBAC mapped to Identity Center groups, prod gating/step-up, rate limiting, caching, audit export.

**Phase 4 — Polish / v1.5.** Cross-env version comparison, node/cluster pressure views, saved filters, UX refinements.

---

## 10. Open Questions & Decisions Needed

1. **Credential fallback:** If IAM Identity Center OIDC federation isn't immediately available, do we accept a stopgap where DevOps pre-registers per-environment read-only roles the app assumes with its own identity (users still SSO-login, no keys stored)? (Recommended over storing user keys.)
2. **Environment inventory:** How many AWS accounts / EKS clusters / regions in v1? Naming convention for envs?
3. **Prod policy:** Is prod log/config access allowed at all in v1, and does it need step-up auth or approval?
4. **Secret values:** Should revealing Secret values ever be supported, or is key-name-only sufficient permanently?
5. **Namespaces vs "components":** Is a "component" = one Deployment, a Helm release, or a label convention? Drives the grouping UI.
6. **Log volume:** Expected max log size for download; do we need S3 spillover for very large exports?
7. **Existing observability:** Should Pod Reader deep-link into Datadog/Grafana/CloudWatch rather than duplicate metrics?

---

## Summary

Pod Reader is a read-only, SSO-authenticated web app that surfaces EKS environment health, pod status, component config, and downloadable logs for QA, Dev, and DevOps. The design deliberately assumes short-lived read-only IAM roles rather than stored credentials, enforces least-privilege Kubernetes RBAC, and audits every read — delivering the visibility the description asks for while keeping the security blast radius minimal. A four-phase roadmap gets a useful MVP in front of users quickly, then layers on config, logs, roles, and hardening.
