# Storedog Kubernetes Deployment

This directory contains all the Kubernetes manifests for deploying the Storedog application.

## Directory Structure

The manifests are split into logical groups and subdirectories as follows:

```
k8s-manifests/
├── cluster-setup/
│   ├── provisioner/
│   └── storage/
├── dash0/
└── storedog-app/
    ├── configmaps/
    ├── secrets/
    ├── deployments/
    └── statefulsets/
```

- **`cluster-setup/`**: Manifests for cluster-wide components (storage and provisioner).
- **`dash0/`**: Dash0 operator resources (`Dash0OperatorConfiguration`, `Dash0Monitoring`) for observability.
- **`storedog-app/`**: All manifests for the Storedog application, organized by resource type (configmaps, secrets, deployments, statefulsets).

## Cluster Prerequisites

This deployment requires a cluster-level storage provisioner to function on a non-cloud or local Kubernetes setup. The manifests are included in the `cluster-setup/` directory.

### Storage

A storage provisioner is required for the PostgreSQL and Redis `StatefulSet`s. This repository includes manifests for the **Rancher Local Path Provisioner** and a default `StorageClass` to use it.

### HTTP access

The `service-proxy` (nginx) `Deployment` uses the pod's `hostNetwork` so it listens on port 80 on the node where the pod is scheduled. Open the app using that node's IP address or hostname (no separate Ingress controller).

## Using a Local Registry

For a standard Kubernetes cluster, you'll need to set up a local registry that your cluster can access:

> [!NOTE]
> This step is only required on worker nodes because they are the ones that pull and run containers.

1. Start a local Docker registry:

```bash
docker run -d -p 5000:5000 --restart=always --name registry registry:2
```

2. Configure worker nodes to trust the insecure registry:

- On each WORKER node only (not needed on control plane), add the following to `/etc/docker/daemon.json`:

```json
{
   "insecure-registries": ["localhost:5000"]
}
```

- Restart Docker on each WORKER node:

```bash
sudo systemctl restart docker
```

3. Build and push **ALL** images to local registry:

```bash
REGISTRY_URL=localhost:5000; find ./services -name Dockerfile | while read dockerfile; do context_dir=$(dirname "$dockerfile"); image_name=$(echo "$context_dir" | sed 's|^\./services/||; s|/|-|g'); full_tag="$REGISTRY_URL/$image_name:latest"; echo "Building $full_tag from $context_dir"; docker build -t "$full_tag" "$context_dir" && docker push "$full_tag"; done
```

> [!IMPORTANT]
> Building and pushing containers to the local registry needs to be done on the worker node.

4. You may want to rebuild one service while testing. It helps to export the `REGISTRY_URL` so you don't need to keep setting it.

```bash
export REGISTRY_URL=localhost:5000
```

```bash
SERVICE_NAME=discounts
docker build -t $REGISTRY_URL/$SERVICE_NAME:latest ./services/$SERVICE_NAME && docker push $REGISTRY_URL/$SERVICE_NAME:latest
```

## Prerequisites

Before deploying, ensure you have the following tools installed:

- **kubectl** (v1.20+ recommended): For interacting with your Kubernetes cluster.
- **helm** (v3+): For installing the Dash0 operator.
- **docker**: For building and pushing container images.
- **envsubst**: For substituting environment variables in manifest files.

You should also have access to a running Kubernetes cluster (local or cloud) and sufficient permissions to create namespaces, deployments, and cluster-wide resources.

## Environment Variables Reference

The deployment process uses several environment variables to template image locations, tags, and configuration. Below is a summary:

| Variable                      | Description                                 | Example                        |
|-------------------------------|---------------------------------------------|---------------------------------|
| `REGISTRY_URL`                | Container registry base URL                 | `localhost:5000`               |
| `SD_TAG`                      | Storedog image tag/version                  | `latest`                       |
| `DEPLOYMENT_ENVIRONMENT_NAME` | Deployment environment name                 | `storedog-k8s`                 |
| `ADS_VERSION`                 | Version tag for ads service                 | `1.0.0`                        |
| `ADS_PYTHON_VERSION`          | Version tag for ads Python service (optional) | `1.0.0`                      |
| `BACKEND_VERSION`             | Version tag for backend & worker services   | `1.0.0`                        |
| `DISCOUNTS_VERSION`           | Version tag for discounts service           | `1.0.0`                        |
| `NGINX_VERSION`               | Version tag for nginx                       | `1.28.0`                       |
| `FRONTEND_VERSION`            | Version tag for frontend service            | `1.0.0`                        |
| `DASH0_OTLP_ENDPOINT`         | Dash0 OTLP ingress                          | `ingress.eu-west-1.aws.dash0.com:4317` |
| `DASH0_DATASET`               | Dash0 dataset                               | `default`                      |
| `DASH0_AUTH_TOKEN`            | Dash0 auth token (for secret creation)      | `<your-dash0-auth-token>`      |

Set these variables in your shell before running the deployment commands. See the deployment steps below for usage examples.

## Deployment Steps

The Storedog manifest files use two variables to set the container registry URL and the version tag. The default is to use the localhost registry and `latest`. Set these environment variables accordingly when using a different registry location and tag version.

**Local registry**:

```bash
export REGISTRY_URL=localhost:5000
export SD_TAG=latest
```

**Hosted containers**:

```bash
export REGISTRY_URL="ghcr.io/datadog/storedog"
export SD_TAG=1.5.0
```

### Set environment variables for Storedog

```bash
export DEPLOYMENT_ENVIRONMENT_NAME=storedog-k8s
export ADS_VERSION=1.0.0
export ADS_PYTHON_VERSION=1.0.0
export BACKEND_VERSION=1.0.0
export DISCOUNTS_VERSION=1.0.0
export NGINX_VERSION=1.28.0
export FRONTEND_VERSION=1.0.0
export DASH0_OTLP_ENDPOINT=ingress.<region>.aws.dash0.com:4317
export DASH0_DATASET=default
```

`DEPLOYMENT_ENVIRONMENT_NAME` becomes the `deployment.environment.name` resource attribute on every signal. The commands below use `envsubst` to substitute the variable values before applying the definition files.

### Deploy the Dash0 operator

1. Install the Dash0 operator with Helm:

```bash
helm repo add dash0-operator https://dash0hq.github.io/dash0-operator
helm repo update
helm install dash0-operator dash0-operator/dash0-operator \
  --namespace dash0-system --create-namespace
```

2. Create a Kubernetes secret with your Dash0 auth token:

```bash
kubectl create secret generic dash0-secret \
  --namespace dash0-system \
  --from-literal token=${DASH0_AUTH_TOKEN}
```

3. Apply the Dash0 operator configuration and monitoring resources, using `envsubst` to substitute the environment variables.

```bash
envsubst < k8s-manifests/dash0/dash0-monitoring.yaml | kubectl apply -n storedog -f -
```

### Deploy Cluster Setup and Storedog

The storedog-app definition files contain variables which need to be set before applying them to the cluster. The command below uses `envsubst` to substitute the environment variable in the definition file.

1. **Deploy Cluster Components (one-time setup per cluster):**

Install the storage provisioner.

```bash
kubectl apply -R -f k8s-manifests/cluster-setup/
```

2. **Deploy the Storedog Application:**

The following command creates a `storedog` namespace.

```bash
kubectl create namespace storedog
```

> [!IMPORTANT]
> If you use a different namespace, be sure to change the namespace name in all commands.

3. **Deploy the Storedog Application:**

The following command deploys all application components.

```bash
for file in k8s-manifests/storedog-app/**/*.yaml; do envsubst < "$file" | kubectl apply -n storedog -f -; done
```

   - **Apply manifest changes to one service:**

      While testing, you might change one manifest file. Rather than update all at once, you can apply the change like this.

      ```bash
      envsubst < k8s-manifests/storedog-app/deployments/backend.yaml | kubectl apply -n storedog -f -
      ```

5. **Deploy Puppeteer:**

The following command creates a `fake-traffic` namespace.

```bash
kubectl create namespace fake-traffic
```

6. **Deploy Puppeteer:**

> [!IMPORTANT]
> If you're using a namespace other than `storedog`, you must edit the `STOREDOG_URL` in `puppeteer.yaml`.

The following command sets variables and deploys Puppeteer.

```bash
envsubst < k8s-manifests/fake-traffic/puppeteer.yaml | kubectl apply -f -
```

## Troubleshooting

- Reset the all Storedog:

> [!NOTE]
> You only need to delete the application's namespace. The cluster components can remain installed.

```bash
kubectl delete namespace storedog
```

- Restart one service:

```bash
kubectl rollout restart deployment -n storedog ads
```

- Check pod status in the namespace:

```bash
kubectl get pods -n storedog
```

- Check pod logs:

```bash
kubectl logs <pod-name> -n storedog
```

- Check service status:

```bash
kubectl get services -n storedog
```

- Check Persistent Volume Claims:

```bash
kubectl get pvc -n storedog
```

*The status should be `Bound`.*

Check the logs for cluster components (if issues persist):

```bash
# Storage Provisioner Logs
kubectl logs -n local-path-storage -l app=local-path-provisioner
```
