# Jenkins Parameter Studio Helm chart

Deploy Studio alongside an existing Jenkins server. The chart runs one Studio replica with SQLite, a persistent data volume, and a ClusterIP Service. The published image targets Linux AMD64.

## Install

```sh
helm upgrade --install studio ./jenkins-parameter-studio-1.0.6.tgz \
  --namespace jenkins-studio --create-namespace --wait
kubectl -n jenkins-studio port-forward svc/studio 8085:8085
```

Open [Studio](http://localhost:8085) and sign in as `studio`. In a second terminal, retrieve the password if you did not configure an existing Secret.

```sh
kubectl -n jenkins-studio exec deploy/studio -- cat /data/.studio-password
```

The chart uses password mode for access inside the cluster. The default Service is accessible on the cluster network. Port forwarding binds to the workstation loopback address. Configure a Jenkins profile in Studio with your Jenkins URL, username, and API token.

## Persistent data

The chart requests a 1 GiB ReadWriteOnce volume using the default StorageClass. Set `persistence.storageClass` if the cluster requires an explicit class. The chart retains its PVC on uninstall. To use an existing claim, set `persistence.existingClaim`. When migrating an existing database and password file, ensure UID and GID `10001` can write the volume and own the files.

Set `persistence.enabled=false` for a disposable install. The workspace, Jenkins profiles, backups, and generated password are lost when its pod is replaced. Keep the deployment at one replica because it uses SQLite.

## Corporate CA and an existing password Secret

Create a ConfigMap in the release namespace before deploying with a custom Jenkins CA.

```sh
kubectl create namespace jenkins-studio --dry-run=client -o yaml | kubectl apply -f -
kubectl -n jenkins-studio create configmap studio-jenkins-ca --from-file=ca.pem=elta-ca.pem
helm upgrade --install studio ./jenkins-parameter-studio-1.0.6.tgz \
  --namespace jenkins-studio --set jenkinsCA.configMapName=studio-jenkins-ca --wait
```

Use `jenkinsCA.secretName` instead when the CA bundle is stored in a Secret. The key defaults to `ca.pem`. Studio uses that bundle to verify Jenkins TLS. Include all trusted roots required by your Jenkins profiles.

To set the Studio login password, reference an existing Secret with `auth.existingSecret` and, optionally, `auth.key`. The default key is `password` and the value must be at least 16 characters. This is the Studio password. The Jenkins API token is configured separately in the application.
