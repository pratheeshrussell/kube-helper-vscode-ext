# Change Log

All notable changes to the "kube-helper" extension will be documented in this file.

## [0.0.8]
### Added
- **Deterministic Root-Cause Diagnostics & Redacted Chat Handover**: One-click root-cause analysis for Pods, Deployments, Services, and other workloads (detecting OOMKilled, CrashLoopBackOff, ImagePullBackOff, scheduling/probe/config failures, and rollout issues) with automatic secret redaction and optional handover to IDE chat
- **Actionable Cluster Triage Feed & Dashboard Redesign**: Prioritized cluster-wide issue feed (Pods, Nodes, Deployments, StatefulSets, DaemonSets, Jobs, PVCs) with quick jump to logs/details/diagnosis, plus a redesigned compact overview dashboard and collapsible Events panel
- **Smarter Secret & Pod Env Debugging**: Masked-by-default Secret viewer with UTF-8/binary detection, X.509 TLS certificate & key-match inspector popup, `.dockerconfigjson` / `.dockercfg` registry viewer, and a Pod **Env** tab that resolves literal, ConfigMap, Secret, and FieldRef environment variables while flagging missing references
- **Structured Log Viewer**: Toggle between a new Structured Log Viewer (severity counts/tabs, JSON/logfmt & plain-text field filtering, regex search, stack-trace folding, and chronological Kubernetes event interleaving) and the classic Raw (Ace) log view
- **Pod Ephemeral & `--copy-to` Debugging**: Built-in debug dialog for Pods and Containers supporting `kubectl debug` ephemeral containers, `--copy-to` debug clones, and command/image override copies for CrashLoopBackOff or distroless containers with optional auto-cleanup
- **Graph Blast Radius & Broken-Link Detection**: Upstream/downstream impact highlighting in the Resource Graph plus automatic highlighting of broken references (missing Secrets/ConfigMaps/PVCs, 0 matching pods, missing named targetPorts) and undeclared numeric port warnings
- **End-to-End Service & Ingress Connectivity Debugger**: Step-by-step static path analysis (Ingress -> TLS -> Service -> ExternalName -> Endpoints -> Pod Readiness -> Cross-namespace NetworkPolicies) with one-click disposable `netshoot` DNS + TCP live probe
- **Full Deployment Detail Controls**: Scale replicas (with live status & scale-to-0 warning), Rollout Restart with confirmation, Port Forward, and an Events tab on Deployment views
- **VS Code OutputChannel Logging & Process Cleanup**: Centralized `Kube Helper` OutputChannel logger replacing raw console logs, plus `SIGTERM` -> `SIGKILL` fallback cleanup for port-forwards, log streams, and event watchers

### Improved
- Support opening multiple Cluster Details webview panels simultaneously


## [0.0.7]
### Added
- Native VS Code YAML editing with dry-run validation and diff-before-apply, plus one-click resource diagnostics and RBAC-aware actions
- Managed port-forwarding with sidebar/status bar controls and Command Palette context/namespace quick switchers
- Expanded workload & ecosystem support: StatefulSets, DaemonSets, Jobs, CronJobs, HPA, NetworkPolicies, PDB, CRD Explorer, and Helm Releases management (history, diffs, rollback)
- Live streaming logs (with pause, timestamps, JSON formatting, and download), live CPU/Memory metrics (metrics-server), and interactive Timeline filtering & deep linking
- Improved Resource Graph, ArgoCD revision rollback/diffs, and upgraded breadcrumbs with tab deep-linking and configurable default cluster tab


## [0.0.6]
### Added
- Kubeconfig Context Management
- ArgoCD Dashboard


## [0.0.5]
### Bugfixes
- Fixed the issue where the extension was not working for large commands

## [0.0.4]
no changes added. 

## [0.0.3]
no changes added. 

## [0.0.2]

### Added
- Graph view for resources

## [0.0.1]

### Added
- List Resources like Pods, services, etc., in a cluster
- Edit definition of resources like pods, deployments from VSCode
- View logs directly in VSCode
- Exec into Containers
- Port forward resources
- Create Debug Pods