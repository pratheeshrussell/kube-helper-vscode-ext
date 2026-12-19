# kube-helper

Kube Helper is a Kubernetes management and debugging extension for VS Code, bringing root-cause diagnostics, interactive resource graphs, connectivity tracing, structured log viewing, and workload controls right into your editor using `kubectl`.

## 🙌 Support This Project

If you find this extension helpful (or just want to support the idea), giving the repo a ⭐ would mean a lot!

[![Star on GitHub](https://img.shields.io/github/stars/pratheeshrussell/kube-helper-vscode-ext?style=social)](https://github.com/pratheeshrussell/kube-helper-vscode-ext)


## 📦 How to install
You can install the extension from the VSCode marketplace or download the vsix file from Releases and install it manually.

### From VSCode Marketplace
Search for "Kube Helper" in the VSCode marketplace and install it.

### From Releases

Download the vsix file from Releases [![Install Extension](https://img.shields.io/badge/Install-Download%20VSIX-blue?logo=visualstudiocode&logoColor=white)](https://github.com/pratheeshrussell/kube-helper-vscode-ext/releases)

Run the following command to install the downloaded vsix file
```sh
code --install-extension  kube-helper-<version>.vsix

# like
code --install-extension  kube-helper-0.0.8.vsix
```


## ✨ Highlighted Features

- **Deterministic Root-Cause Diagnostics:** One-click failure analysis for Pods, Deployments, Services, and more (`OOMKilled`, `CrashLoopBackOff`, `ImagePullBackOff`, probe/config/scheduling issues) with automatic secret redaction and optional handover to your IDE chat.
- **Cluster Dashboard & Triage Feed:** Real-time cluster overview with a prioritized issue feed, live CPU/Memory metrics, and a streaming Kubernetes Events timeline.
- **Interactive Resource Graph with Blast Radius & Broken-Link Detection:** Visualize workload dependencies, highlight upstream/downstream impact for any node, and spot missing Secrets/ConfigMaps, 0-pod Services, or port warnings at a glance.
- **End-to-End Service & Ingress Connectivity Debugger:** Trace traffic hop-by-hop (Ingress → TLS → Service → Endpoints → Pod readiness → cross-namespace NetworkPolicies) and launch a one-click disposable `netshoot` DNS/TCP live probe.
- **Structured & Raw Log Viewer:** Live-stream logs with severity tabs, JSON/logfmt & field filtering, regex search, stack-trace folding, and interleaved Kubernetes events — alongside the classic raw log view.
- **Smart Secret & Pod Env Inspector:** Masked-by-default Secrets with X.509 TLS certificate/key-match inspection and Docker registry decoding, plus a Pod **Env** tab that resolves ConfigMap/Secret references and flags broken keys.
- **True Pod Debugging (`kubectl debug`):** Attach ephemeral containers or create `--copy-to` debug clones (including command/image overrides for `CrashLoopBackOff` and distroless containers) with optional auto-cleanup.
- **ArgoCD, Helm & CRD Explorer:** Inspect and sync ArgoCD applications, diff and roll back Helm revisions, and browse Custom Resource Definitions directly in VS Code.


## 📸 Screenshots

| Cluster Dashboard & Triage Feed | Root-Cause Diagnostics |
| :---: | :---: |
| ![Cluster Dashboard](docs/feat_img_1.png) | ![Root-Cause Diagnostics](docs/feat_img_1.1.png) |

| Network View | Pod Details |
| :---: | :---: |
| ![Network View](docs/feat_img_3.png) | ![Pod Details](docs/feat_img_2.png) |

## 🛠 Requirements
This extension depends on the kubectl CLI. Make sure it's installed and accessible in your system's PATH.

## Optional requirements
- helm CLI (for Helm Releases) 
- metrics-server (for live CPU/Memory metrics) 

## ⚙️ Extension Settings

Click on the side bar icon to activate the extension.

| Setting | Default | Description |
| :--- | :--- | :--- |
| `kubeHelper.command.maxBuffer` | `50` | Max buffer size in MB for command execution (e.g., kubectl outputs). Increase this if you encounter "stdout maxBuffer exceeded" errors when fetching large resources. |
| `kubeHelper.timeline.maxEvents` | `1000` | Maximum number of timeline events to retain in memory. Older events are automatically removed when this limit is reached. |
| `kubeHelper.timeline.autoScroll` | `true` | Automatically scroll the timeline to show the latest events as they arrive. |
| `kubeHelper.cluster.defaultTab` | `dashboard` | Default tab to open in the cluster view (`dashboard` or `namespaces`) |

## 🐞 Known Issues

* Doesn't support all Kubernetes resource types yet.   
Feel free to open a [feature request](https://github.com/pratheeshrussell/kube-helper-vscode-ext/issues/new?template=2-feature-req.yml) if you'd like support for something specific


## 🙏 Credits
Icons by [icons8.com](https://icons8.com)