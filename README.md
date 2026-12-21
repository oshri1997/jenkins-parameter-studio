# Jenkins Parameter Studio

Build parameter forms for an existing Jenkins server. Drag fields onto the canvas, connect dependent parameters, and preview the values users will submit. Studio shows an XML diff before updating a job and preserves its Pipeline definition.

## Quick start

Run Studio on a machine with Docker. The application starts one container and connects to your Jenkins server through a profile you configure in the UI.

```sh
docker run -d --name jenkins-parameter-studio -p 127.0.0.1:8085:8085 -v jps-data:/data -e STUDIO_ACCESS=local oshri1997/jenkins-parameter-studio:v1.0.7
```

Open [Jenkins Parameter Studio](http://localhost:8085). You can design and export forms before connecting a server.

### Internal certificate authorities

Mount the PEM trust bundle read-only and point Studio to its path inside the container.
Replace `/absolute/path/ca.pem` with the host file. Include all roots needed by your profiles.

```sh
docker run -d --name jenkins-parameter-studio -p 127.0.0.1:8085:8085 -v jps-data:/data \
  -v /absolute/path/ca.pem:/certs/corporate-ca.pem:ro \
  -e STUDIO_CA_BUNDLE=/certs/corporate-ca.pem jenkins-parameter-studio-studio
```

Build the local image first with `docker compose build`. For Compose, add the same read-only
mount under the studio service volumes and set `STUDIO_CA_BUNDLE` to the container path.
Trust precedence is `STUDIO_CA_BUNDLE`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, system roots,
then certifi if the system store is empty. Certificate and hostname checks remain enabled.

## Build from source

From the project root, run these commands with Docker Compose.

```sh
docker compose up -d --build
docker compose ps
```

The first build downloads the base images and application dependencies. The built image includes all UI assets and fonts. To start from a local build offline, run `docker compose up -d --no-build --pull never`. To stop Studio and retain its data, run `docker compose stop`.

Compose uses port `8085` by default. Set `STUDIO_PORT` in a local `.env` file to use another port. For an internal registry, use compatible Alpine-based images for `NODE_IMAGE` and `PYTHON_IMAGE`.

Studio stores the workspace, connection profiles, and XML backups in SQLite under `/data`. Keep the service bound to loopback for single-user use. Restrict access to the volume because it contains Jenkins API tokens and configuration backups.

### Local access and Studio login

Compose uses local mode with its port bound to `127.0.0.1`. Open `http://localhost:8085` to use Studio without signing in. For a standalone Podman or Docker container, publish `-p 127.0.0.1:8085:8085` and pass `-e STUDIO_ACCESS=local`. Local mode is for a single user on the host. Keep its port on loopback, and keep the container off networks that untrusted containers can access. Studio still uses the configured Jenkins API token and CA when connecting to Jenkins.

The standalone image uses password mode by default. To use it with Compose, set `STUDIO_ACCESS=password`. Enter `studio` as the username and retrieve the generated password from the running container.

```sh
docker compose exec -T studio cat /data/.studio-password
```

For a standalone Podman container, use `podman exec jenkins-parameter-studio cat /data/.studio-password`.
The same data volume preserves the password, profiles and drafts on upgrade. A custom deployment can supply `STUDIO_PASSWORD` and use `STUDIO_USERNAME` to change the login name. Use HTTPS for Studio access outside loopback, and preserve the original Host when proxying requests.

## Deploy on Kubernetes

Install the Helm package from the [v1.0.7 release](https://github.com/oshri1997/jenkins-parameter-studio/releases/tag/v1.0.7). The chart uses a persistent volume, a ClusterIP service, and Studio authentication.

```sh
helm upgrade --install studio https://github.com/oshri1997/jenkins-parameter-studio/releases/download/v1.0.7/jenkins-parameter-studio-1.0.7.tgz \
  --namespace jenkins-studio --create-namespace --wait
kubectl -n jenkins-studio port-forward svc/studio 8085:8085
```

The chart uses `jenkins` as the sign-in username. See the [chart documentation](charts/jenkins-parameter-studio/README.md) for NodePort over HTTPS, setting a password Secret, and configuring storage or an internal Jenkins CA.

## Connect to Jenkins

1. Open **Connections**. Select **Add profile** if the form is closed.
2. Enter a profile name, your Jenkins base URL, username, and Jenkins API token. Include the context path if your server uses one, such as `https://ci.example.com/jenkins`.
3. Select **Save profile**, then **Test connection**. Check the authenticated username and installed plugins.
4. Browse the folders available to your account. Jenkins checks your permissions when you create or update a job.

The server URL must be reachable from the Studio container. On Docker Desktop, use `host.docker.internal` to reach a service on the host machine.

### Use folder credentials

Add **Credentials**, **List Git Branches**, **REST List Parameter**, **REST Multi List**, **List Subversion Tags**, **Artifact Repository**, or a **Git Parameter** with a checkout URL. In the job wizard, choose the connection, enter the full job path, and select **Load folder IDs**. Choose an ID from the destination folder or a parent folder. If listing is restricted, enter the ID manually.

The wizard selection applies to the current operation. Jenkins checks the credential type, domain, and permissions when the job uses the credential. A **Credentials** parameter lets the person starting a build change its default selection.

### Export a plugin inventory

Under **Connections**, choose a profile, select **Test connection**, then **Export all plugins**. The file `jenkins-plugins.json` includes the ID, version, and active and enabled flags for every plugin, even when a search filter is applied. Your account needs permission to read the plugin inventory.

When `/pluginManager` is unavailable, Studio samples accessible folders, jobs and configuration forms during review. **Detected** indicates indirect evidence. **Unverified** means Studio could not establish whether the plugin is available. Only direct inventory data confirms **Active**, **Inactive** or **Missing**.

## Design a form

Select **Add from text**, then describe one parameter in Hebrew or English. For example, enter `תיצור פרמטר גיט בשם GIT_REF עם https://git.example.org/team/repo.git`. Select **Read instruction**, review the detected type, name and repository, and fill in any missing fields. Then select **Add parameter**. For a private repository, supply the ID of an existing Jenkins credential. Studio reads the instruction locally using rules and adds the parameter to the canvas. Use **Create job** to send a job configuration to Jenkins.

To use an existing folder, choose **Browse folders**, enter the folder and select **Use folder**. Append the job name after the slash. Enable **Create missing folders** only when new folders are needed.

1. Drag a parameter from the library onto the canvas and edit its settings under **Properties**.
2. Drag the link icon from a source field to its dependent field. Open **Conditions** to combine comparisons with **AND** or **OR**.
3. Check the rule label. **Jenkins form** identifies rules that Studio translates into sandboxed Groovy. **Simulation only** identifies behavior available in the preview.
4. Open **Preview** to try the **Build with Parameters** form, check validation, and inspect simulated build values before creating the job. The preview applies the conditions exported to Jenkins. Select **Include Studio-only conditions** to test other rules. Use sample inputs for Git references and credentials. Jenkins resolves live values and runs Groovy on its build form.
5. Select **Create job** next to the design title, choose Freestyle or Pipeline, and optionally select a template. Check the destination folder and plugin requirements under **Review job**, then select **Create disabled job**. Enable the job in Jenkins when it is ready to run.

For example, add a **Choice** named `BUILD_TYPE` with the options `DEV`, `TAG`, and `BRANCH`. Add a **String** named `GIT_TAG`. Drag the link icon from `BUILD_TYPE` to `GIT_TAG` and choose **Show field** when `BUILD_TYPE` equals `TAG`. Test each option in **Preview**. On some Jenkins forms a hidden input keeps its label and submits an empty string.

### Canvas controls

- Drag the grip or use the arrows to reorder fields. Group or duplicate fields and inspect their relationships under **Dependencies**.
- Click the trash icon on a card to remove a field. Select **Undo deletion** before your next edit to restore it.
- Choose **Dark**, **Light**, or **System** in the toolbar. The browser remembers your preference.

[Dark mode editor](screenshots/10-dark-editor.png) · [Search filters in Jenkins](screenshots/11-jenkins-filters.png)

### Git references and search

**Git Parameter** uses the source control configuration of the job or its template. Choose how to display branch names, filter references, and sort results. When branches and tags share a list of short names, Studio uses a naming pattern to identify tags such as `v1.2`. Adjust the pattern before creating conditions. If names overlap, add a separate selector for the reference type. See the [Git Parameter plugin documentation](https://plugins.jenkins.io/git-parameter/).

Select **Enable search in Jenkins** to add a search box to the build form. Searchable **Choice** fields use the Active Choices plugin.

### Additional parameter types

| Parameter | Configuration |
| --- | --- |
| **Parameter Separator** | Place it above the first field in a section. Set a heading and divider style for the Jenkins form. |
| **Extensible Choice** | Enter local choices or name a global Jenkins list. You can allow custom values. Other providers are imported as XML. |
| **Multiselect Parameter** | Each column defines a dropdown with a label and variable name. Each row defines an allowed combination. **Add path** adds a combination and **Add level** adds a dropdown. Studio preserves trees with distinct value labels or uneven depth as XML. |
| **List Git Branches** | Enter the remote URL and an optional credential ID. The plugin lists references independently of the job checkout. Branch names are shortened by default. |
| **Run Parameter** | Enter the full path of the source job, such as `team/releases/build`. Jenkins loads the available builds. |

[Parameter editor](screenshots/12-extra-editor.png) · [Jenkins build form](screenshots/13-extra-jenkins.png)

### Extended & integration parameters

- **Extended Choice** supports static options. The plugin is deprecated and has unresolved security issues. Script and property file configurations remain raw XML.
- **Hidden Parameter** submits a configured value. Use **Non-Stored Password** for a secret entered at build time.
- **Label** and **Node** control agent selection. Enter node lists separated by commas.
- **REST List Parameter** and **REST Multi List** use a REST endpoint and JSONPath or XPath. Jenkins resolves live data at runtime.
- **Jira Issue Parameter** takes a JQL filter. **Jira Release Version** uses a project key and release status.
- **Copy Artifact Selector** accepts build selector XML. **Promoted Build** uses a source job and promotion process.
- **List Subversion Tags** uses a tags directory. **Matrix Combinations** takes a combination filter.
- **Artifact Repository** queries Artifactory or Nexus. **JFrog Pipelines** accepts integration metadata.
- **Tool Version** defaults to `VersionsListDefinition`. Select the current Custom Tools option for `ToolVersionParameterDefinition`. Imported definitions retain their class.

## Import, update, and restore jobs

- Select **Edit existing job** next to **Create job**, choose the job, and select **Load job to edit**. The workspace is saved locally as you edit it. **Import file** accepts job XML, a parameter fragment, or Studio JSON.
- Select **Save to Jenkins**, then **Review changes**. Review the XML diff, confirm the change, and select **Save changes**. Studio backs up the current configuration and updates the parameter section. A Pipeline or Jenkinsfile that declares parameters may overwrite the changes on its next run.
- Use **Update job** to apply the current design to another job without importing it first.
- To roll back, choose a backup in the update wizard. Studio saves the current configuration before restoring the complete `config.xml`.

## Export a configuration

**Export** provides a full `config.xml`, a parameter fragment, Studio JSON, CLI and REST commands, and Job DSL for String, Multi-line String, Boolean, and Choice parameters. Save the Studio JSON to retain visual rules. Studio preserves imported XML for export and displays imported Groovy scripts as code.

The generated commands use a POSIX-compatible shell and local authentication files. For the Jenkins CLI, put `username:token` in `jenkins-auth.txt`. For curl, create `jenkins.netrc` with `machine`, `login`, and `password` entries. Use the API token as the password.

## Publish a release

GitHub Actions builds and smoke-tests Studio on pushes to `main` and pull requests targeting `main`. Pushing a Git tag publishes the Linux AMD64 Studio image to Docker Hub with the exact same tag. Choose a valid Docker tag and configure the `DOCKERHUB_TOKEN` repository secret with write access to the target repository.

For example, to release a tested commit as `v1.0.8`, run the following commands.

```sh
git tag v1.0.8
git push origin v1.0.8
```

The resulting image is `oshri1997/jenkins-parameter-studio:v1.0.8`. Keep the chart `version` and `appVersion` in sync, run `helm lint charts/jenkins-parameter-studio`, then package the chart with `helm package charts/jenkins-parameter-studio` and attach it to the GitHub release.

## Verify a local installation

```sh
curl -fsS http://localhost:8085/api/health
```

A healthy instance returns `{"status":"ok"}`. Open the editor and verify that you can add a field, preview the form, and export JSON. The repository's Jenkins integration tests create and modify jobs and require a dedicated test environment. See the [integration test report in Hebrew](TEST-RESULTS.md) for earlier results and screenshots.
