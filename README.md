# Grayjay Jellyfin plugin

This plugin shows your Jellyfin library in Grayjay. Grayjay is an app that collects videos from many sources. The plugin lets you browse and play your own media in it.

## What the plugin does

The plugin works with one Jellyfin server. When you build the plugin, you choose the server.

- Movies and shows play in Grayjay.
- Music works too. Artists appear as channels. Albums and playlists appear as playlists.
- You can search your library.
- The home feed shows what you can watch next.
- The plugin reports your progress to the server. Your watch progress stays the same on all Jellyfin apps.

The plugin has two options in the Grayjay settings. "Maximum streaming quality" limits the quality of a stream. "Report playback to server" turns the progress reports on or off.

## Install the plugin

Before you start, you need the release address of the plugin. The owner of the plugin gives you this address. It looks like this:

```
https://git.example.org/{owner}/{repo}/raw/branch/release
```

1. Open Grayjay.
2. Go to the sources and choose to add a source.
3. Enter the release address followed by `/JellyfinConfig.json`.
4. Confirm the installation.

## Sign in

Grayjay opens the standard Jellyfin web page in a login window. You sign in on that page. You have two choices.

- Quick Connect. Choose Quick Connect on the page. The page shows a code. Open Jellyfin on another device that is signed in. Go to the Quick Connect settings and enter the code.
- User name and password. Enter them on the page.

The server administrator must turn on Quick Connect in the Jellyfin dashboard. If Quick Connect is off, the page does not show the Quick Connect button.

If you choose Logout in Grayjay, Grayjay removes the login. The Jellyfin page in the login window stays signed in. The next login can therefore finish at once.

## Build the plugin

Before you build, install [mise](https://mise.jdx.dev). mise is a program that installs the tools of a project. You also need `openssl` and `jq` to sign the plugin.

1. Run `mise install` in the main folder. This command installs Node.js, aube, oxlint and oxfmt in the versions that `mise.toml` names. aube is the package manager of this project.
2. Install the dependencies with `aube ci`.
3. Make a file named `.env` in the main folder.
4. Add these two lines to the file. Replace the values with your own.

```
JELLYFIN_URL=https://jellyfin.example.org
PLUGIN_URL=https://git.example.org/{owner}/{repo}/raw/branch/release
```

5. Run `aube run build`.

`JELLYFIN_URL` is the address of your Jellyfin server. `PLUGIN_URL` is the address where you publish the plugin. Git does not store the `.env` file.

The build writes three files to the `build` folder. They are `JellyfinConfig.json`, `JellyfinScript.js` and `JellyfinIcon.png`. If the build fails, read the message in the terminal. It names the missing value.

To try the plugin on your own network, run `aube run dev`. This command builds the plugin and serves the `build` folder on port 8080.

## Make a signing key

Grayjay verifies the signature of a plugin. You must sign the plugin with your own key.

1. Run this command to make a key.

```
openssl genrsa 2048 | base64 -w 0
```

2. Save the output in a safe place. Never put it in the repository.
3. Export the output as the environment variable `SIGNING_PRIVATE_KEY`. The `sign.sh` script does not read the `.env` file.
4. Build the plugin.
5. Run `sh sign.sh build/JellyfinScript.js build/JellyfinConfig.json`.

The last command adds the signature and the public key to the file `build/JellyfinConfig.json`.

## Publish a release

The repository has a workflow in `.forgejo/workflows/release.yml`. When someone pushes to the `main` branch, it starts.

1. [semVersie](https://github.com/RonaldPhilipsen/semVersie) reads the titles of the pull requests that were merged since the last version tag. The titles must use [Conventional Commits](https://www.conventionalcommits.org). A `feat` title gives a new minor version. A `fix` title gives a new patch version. Other types, such as `chore` or `docs`, give no release.
2. If there is a new version, the workflow runs the linter and the tests. Then it builds the plugin and signs it.
3. Grayjay needs a whole number as the version. The workflow calculates it as major × 1000000 + minor × 1000 + patch. For example, version 0.1.0 gives 1000.
4. The workflow puts the plugin files on the `release` branch and makes a release with the version tag, the release notes and the files.
5. If the variable `PLUGIN_S3_URI` is set, a second job uploads the plugin files to a bucket on a server that works with the S3 protocol. Users then need no access to the git repository.

The workflow needs these settings in the repository:

- The variables `JELLYFIN_URL` and `PLUGIN_URL`.
- The secret `SIGNING_PRIVATE_KEY`.
- The secrets `COSIGN_PRIVATE_KEY` and `COSIGN_PASSWORD`. See "Check the signatures".
- For the upload: the variables `PLUGIN_S3_URI` (bucket and folder, for example `my-bucket/jellyfin/plugin/`), `S3_ENDPOINT` and, if needed, `S3_REGION`. The secrets `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. The job runs on a runner with the label `site-runner`. That runner must be able to reach the S3 server. `PLUGIN_URL` must be the public address of the bucket folder.

## Check the signatures

The workflow signs the plugin files with [cosign](https://docs.sigstore.dev/cosign/). Next to the plugin files are the file `SHA256SUMS` with their checksums, the signature bundle `SHA256SUMS.cosign.bundle`, and the public key `cosign.pub`. Cosign also records each signature in the public Rekor log.

To check the plugin files, download them with the three signature files into one folder. Then run these two commands in that folder:

```
cosign verify-blob --key cosign.pub --bundle SHA256SUMS.cosign.bundle SHA256SUMS
sha256sum -c SHA256SUMS
```

The first command must print `Verified OK`. The second command must print `OK` for each file. Get `cosign.pub` from a source that you trust, for example the copy in the main folder of the repository. The workflow stops if the secret key does not match that copy.

To make a key pair for the workflow, run `cosign generate-key-pair`. Put the content of `cosign.key` in the secret `COSIGN_PRIVATE_KEY` and its password in `COSIGN_PASSWORD`. Put `cosign.pub` in the main folder of the repository. Never put the private key in the repository.

## Run the tests

Run the tests with `aube run test`. Run the linter with `aube run lint`. Make sure that the types are correct with `aube run typecheck`.

Format the code with `aube run format`. The release workflow stops if a file does not have this format.

If a test fails, read the message. It names the test and the line.

## Manual test

The automatic tests do not run the plugin in Grayjay. Before each release, do this test on the phone and on Grayjay Desktop.

1. Install the plugin from the release address.
2. Sign in with Quick Connect. Make sure that the home feed shows your media.
3. Choose Logout in Grayjay. Then sign in with your user name and password. Make sure that the home feed shows your media again.
4. Play a film for 30 seconds. Make sure that the picture and the sound play.
5. Play an episode of a show for 30 seconds.
6. Play a music track for 30 seconds.
7. Open an album and play it. Make sure that the tracks play in the album order.
8. Stop the playback. Open Jellyfin in a web browser. Make sure that the film and the episode show in Continue Watching.

If a step fails on one of the two platforms, write down the platform and the step.

## Icon

The file `assets/JellyfinIcon.png` comes from the Jellyfin project icon. The Jellyfin project is at `https://github.com/jellyfin/jellyfin-ux`. The license of the icon is CC-BY-SA 4.0. This icon file uses the same license.
