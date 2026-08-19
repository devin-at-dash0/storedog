# DBM service

## Description

This service is used for our database monitoring courses, built with Python that uses the SQLAlchemy ORM to connect to a Postgres database. When the service is started, the library Faker is used to generate fake data for the database and in our labs we run a few queries in the background to simulate a load on the database.

> TODO: Add queries from labs to this repo

There is also a user-facing component to this service, which can be seen in the `frontend` service with a specific flag thrown in the `featureFlags.config.json` file. Turning it on will result in a product ticker being displayed in the navbar of the application.

## Database schema

The database schema can be found in the `models.py` file with these models:

### items

| Column | Type | Description |
| --- | --- | --- |
| id | Integer | Primary key |
| description | String | Description of the item |
| order_count | String | Number of times the item has been ordered |
| last_hour_order_count | String | Number of times the item has been ordered in the last hour |
| image_url | String | URL to an image of the item |

### preorder_items

| Column | Type | Description |
| --- | --- | --- |
| id | Integer | Primary key |
| description | String | Description of the item |
| order_count | String | Number of times the item has been ordered |
| last_hour | String | Number of times the item has been ordered in the last hour |
| image_url | String | URL to an image of the item |
| is_preorder | Boolean | Whether or not the item is a preorder item |

## Adding DBM to your project

### Docker Compose

To add this service to your project, add this definition to your docker-compose file:

```yaml
dbm:
  build:
    context: ./services/dbm
  command: gunicorn --bind dbm:7595 dbm:app # If using any other port besides the default 8282, overriding the CMD is required
  depends_on:
    - postgres
    - otel-collector
  environment:
    - POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
    - POSTGRES_USER=${POSTGRES_USER}
    - POSTGRES_HOST=postgres
    - OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
    - OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
    - OTEL_SERVICE_NAME=store-dbm
    - OTEL_RESOURCE_ATTRIBUTES=service.namespace=storedog,service.version=${DBM_VERSION:-1.0.0},deployment.environment.name=${DEPLOYMENT_ENVIRONMENT_NAME:-development}
  volumes:
    - './services/dbm:/app'
  networks:
    - storedog-network
```

And update your Postgres service definition to look like the following:

```yaml
postgres:
  build:
    context: ./services/postgres
  restart: always
  depends_on:
    - otel-collector
  volumes:
    - postgres_logs:/var/log/pg_log:rw
  networks:
    - storedog-network
  environment:
    - POSTGRES_HOST_AUTH_METHOD=trust
    - POSTGRES_USER
    - POSTGRES_PASSWORD
```

Database metrics and PostgreSQL logs are collected by the OpenTelemetry Collector, which reads them with the `postgresql` receiver and the `filelog/postgres` receiver defined in [`services/otel-collector/config.yaml`](../otel-collector/config.yaml). The Postgres log directory (`postgres_logs`) is mounted into the Collector container so the JSON logs can be tailed.

> [!NOTE]
> OpenTelemetry has no direct equivalent of Datadog Database Monitoring query samples and explain plans. Database telemetry here is limited to the metrics of the `postgresql` receiver, PostgreSQL logs, and client-side database spans emitted by the instrumented services.

#### Script files

There are two shell script files in the `./scripts` directory. This need to be added to the lab files. Ensure they are executable `chmod +x <filename>`.

These scripts use `psql` to query the database. They can be added as a cron job to continually run on the host. Use the following command to install the required programs.

```bash
apt update
apt install -y postgresql-client cron
```

Add the script to cron:

```bash
echo "* * * * * /root/dbm_query_one.sh > /dev/null 2>&1" |crontab -
(crontab -l;echo "*/2 * * * * /root/dbm_query_two.sh > /dev/null 2>&1") |crontab -
```

### Kubernetes

The `dbm/k8s-manifest` directory is additive to the version at the root of the repo. These files will add the `store-dbm` service and the configurations needed to collect DBM data.

In this scenario, Storedog and the Dash0 operator's collector are expected to be in the same namespace. The steps below assume that Storedog will run in the `default` namespace. This simplifies Postgres log collection.

The manifest YAML files use environment variables such as ${DEPLOYMENT_ENVIRONMENT_NAME} and ${REGISTRY_URL}. These are substituted using envsubst during deployment. If you prefer, you can edit the YAMLs directly to hardcode these values.

#### A note on log collection

PostgreSQL default logging is to `stderr`, and logs do not include detailed information. Storedog configures PostgreSQL to write detailed JSON logs to a file, which is then tailed by the collector's filelog receiver. Running the collector and Postgres in the same namespace allows for a volume to be shared between the two pods. Running Storedog in a different namespace would require a more complex configuration for shared volumes using NFS or cloud storage. This is beyond the scope of running the store-dbm service for our lab environments.

#### Deploy the Dash0 operator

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

#### Deploy Storedog with store-dbm

These steps ensure that dependencies are applied first. For example the storage volumes are created before the pods that will use them.

1. Begin by merging the files from `dbm/k8s-manifest` into the main manifests directory. Run the following command at the root of the registry:

```bash
cp -a services/dbm/k8s-manifests/. k8s-manifests/
```

2. In addition to the usual environment variables used with Storedog, set `DBM_VERSION=1.0.0`:

```bash
export DBM_VERSION=1.0.0
```

3. Create the `fake-traffic` namespace:

```bash
kubectl create namespace fake-traffic
```

4. Apply secrets for each namespace:

```bash
kubectl apply -n default -f k8s-manifests/storedog-app/secrets/shared-secrets.yaml
kubectl apply -n fake-traffic -f k8s-manifests/storedog-app/secrets/shared-secrets.yaml
```

5. Apply the storage provisioner.

```bash
kubectl apply -R -f k8s-manifests/cluster-setup/
```

6. Apply the Dash0 operator resources:

> [!IMPORTANT]
> This assumes you've already installed the Dash0 operator and created the `dash0-secret` secret.

```bash
envsubst < k8s-manifests/dash0/dash0-monitoring.yaml | kubectl apply -f -
```

> [!NOTE]
> Use `kubectl get pods -n dash0-system` and wait till the collector is running before continuing. This will ensure that traces are collected from all services.

7. Deploy Storedog application components based on dependency.

> [!NOTE]
> Applying all manifests at once can cause delays in service start. This command will apply all Storedog manifests in the default namespace.
> 
> ```bash
> for file in k8s-manifests/storedog-app/**/*.yaml; do envsubst < "$file" | kubectl apply -f -; done
> ```

8. Apply ConfigMaps:

```bash
kubectl apply -R -f k8s-manifests/storedog-app/configmaps/
```

9. Apply StatefulSets (Redis and Postgres):

```bash
for file in k8s-manifests/storedog-app/statefulsets/*.yaml; do envsubst < "$file" | kubectl apply -f -; done
```

10. Apply Storedog services:

```bash
for file in k8s-manifests/storedog-app/deployments/*.yaml; do envsubst < "$file" | kubectl apply -f -; done
```

> [!NOTE]
> The `service-proxy` (nginx) pod uses `hostNetwork`, so the UI is available on port 80 of the node where that pod runs. No Ingress resources are applied.

11. Apply the ConfigMap and services to generate fake traffic.

```bash
kubectl apply -f k8s-manifests/storedog-app/configmaps/shared-config.yaml -n fake-traffic
for file in k8s-manifests/fake-traffic/*.yaml; do envsubst '${REGISTRY_URL} ${SD_TAG}' < "$file" | kubectl apply -n fake-traffic -f -; done
```
