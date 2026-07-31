# Pod Reader — Overview

## What it is

Pod Reader is a read-only, web-based console for inspecting AWS EKS environments. You sign in by pasting your short-term AWS access-portal credentials (optionally with a specific IAM role ARN to assume), and the app discovers every EKS cluster those credentials can reach across all regions. From there you can see environment health at a glance, drill into pods, read component configuration, and download logs — all without leaving the browser and without touching `kubectl`, kubeconfig files, or bastion hosts.

## Intent

The intent is to give a fast, safe, single pane of glass over a Kubernetes estate for people who need to *observe* it but should not (and often cannot) change it. It deliberately mirrors the familiar terminal workflow — paste credentials, pick a cluster, look at pods — but replaces the command-line steps (`aws eks list-clusters`, `update-kubeconfig`, `kubectl get pods`, `kubectl logs`) with a clean, consistent UI. Because it is strictly read-only and never stores credentials, it lowers the risk and the skill barrier of checking on environments, while keeping AWS/Kubernetes permissions as the real security boundary.

## What it can do

At the environment level, it shows a live overview of every discovered cluster: total pods, how many are running, how many are unstable, node readiness, and an overall health status (Healthy / Degraded / Down / Unreachable), together with the AWS account and region each cluster belongs to. A KPI strip summarises the whole estate — cluster count, pods running versus total with an availability percentage, unstable pod count, and how many environments are degraded or down.

Within a cluster you can list pods with their status, readiness, restart counts, age, node, and component, filter by namespace or free text, and toggle an "unstable only" view to jump straight to problems (CrashLoopBackOff, ImagePullBackOff, not-ready, and similar). Opening a pod reveals its containers and images, resource requests and limits, last-termination reasons, conditions, and recent Kubernetes events.

For configuration, it reads ConfigMaps and workload specs (Deployments and StatefulSets) across all namespaces, and lists Secret **key names only** — Secret values are never displayed. For logs, you can view and download a container's logs (current or previous instance, with a selectable tail length) as a file.

Access is authenticated through your AWS identity: on connect it validates the credentials with STS, discovers clusters, and assumes the role you provide (like `update-kubeconfig --role-arn`) to reach each cluster — automatically falling back to your pasted identity if that role can't be assumed. Every read and download is written to an audit trail, and credentials live only in the session, never on disk.

## What it deliberately does not do

Pod Reader never mutates a cluster. There is no restart, scale, exec, edit, or delete — those operations stay with the platform team and their normal tooling. It is an observability and troubleshooting aid, not a control plane, and it is not a replacement for long-term metrics dashboards.

## Who can use it and for what

**QA engineers** use it to confirm a build is deployed and healthy in a test environment, check which image version is running, and pull logs when a test fails — without needing cluster credentials of their own beyond read access.

**Developers** use it to debug why a component is unstable, compare what's running across environments, read a service's configuration, and grab logs quickly while investigating an issue.

**DevOps / SRE / platform engineers** use it for cross-environment health at a glance, spotting degraded or down clusters and unstable pods early, checking node pressure, and giving the wider team a safe read-only window so routine "is it up?" questions don't require elevated access or hands-on cluster commands.

In short: anyone who needs to *know the state of an EKS environment* — but shouldn't change it — can use Pod Reader, bounded entirely by the AWS credentials and Kubernetes RBAC they already have.
