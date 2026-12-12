# Change Log

All notable changes to the "kube-helper" extension will be documented in this file.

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