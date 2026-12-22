# Grayjay Jellyfin plugin

This plugin shows your Jellyfin library in Grayjay. Grayjay is an app that collects videos from many sources. The plugin lets you browse and play your own media in it.

## What the plugin does

The plugin works with any Jellyfin server that uses `https`. Each user chooses their own server when they install the plugin. One signed build serves every server.

- Movies and shows play in Grayjay.
- Music works too. Artists appear as channels. Albums and playlists appear as playlists.
- You can search your library.
- The home feed shows what you can watch next.
- The plugin reports your progress to the server. Your watch progress stays the same on all Jellyfin apps.

The plugin has two options in the Grayjay settings. "Maximum streaming quality" limits the quality of a stream. "Report playback to server" turns the progress reports on or off.

The plugin supports only servers with `https`. The login window of Grayjay blocks requests to a server with plain `http`.

## Install the plugin

Before you start, you need the address of the install page. The owner of the plugin gives you this address. You also need the address of your Jellyfin server.

1. Open the install page in a web browser.
2. Enter the address of your Jellyfin server. For example, enter `https://jf.example.org`. If you paste the address of the Jellyfin web client, the page removes the `/web` part.
3. Choose Continue. If the page cannot check the server, it tells you. You can still continue.
4. Install the plugin. The way to do this depends on your device.

On the phone:

- Choose the install button on the page. The button is a `grayjay://` link that opens Grayjay.
- Or open the install page on a computer and scan the QR code with the phone.

On Grayjay Desktop for Linux:

- A `grayjay://` link does not open Grayjay on Desktop. Do not use the install button.
- Copy the plain address that the install page shows under the QR code.
- In the Grayjay Desktop source screen, choose "Install from URL". Paste the address.
- After the installation, the source is off. Turn it on with its switch.

To change the server, remove the source in Grayjay. Then install it again from the install page with the new address.

## Sign in

Grayjay opens the login page of the plugin in a login window. You sign in on that page. The page sends your password and your token only to your Jellyfin server.

1. Enter the address of your server. If the configuration proxy filled in the server address (see [Limit the hosts](#limit-the-hosts)), the page shows that address. Otherwise, the page fills in the address that you used last time.
2. Choose how to sign in.

To sign in with Quick Connect:

1. Choose Use Quick Connect. The page shows a code.
2. Open Jellyfin on another device where you are signed in.
3. Go to the Quick Connect settings and enter the code.

The page waits for five minutes. If you do not approve the code in that time, the page tells you.

To sign in with a password, enter your user name and password on the page, and choose Sign in with password.

The server administrator must turn on Quick Connect in the Jellyfin dashboard. If Quick Connect is off, the Quick Connect button does not work.

After you sign in, the page shows that the login is complete. Grayjay closes the window.

The pages call the Jellyfin server from the browser, so the server must permit the origin of the pages. The origin is the scheme, the host and the port of `PAGES_URL`, for example `https://www.example.org`. Jellyfin permits every origin by default. If the administrator set `CorsHosts` in `system.xml` to a list of origins, that list must include the origin of the pages. A proxy in front of the server must also pass the CORS headers of Jellyfin and must not answer the requests itself.

If you choose Logout in Grayjay, Grayjay removes the login. You must sign in again on the login page.

## Limit the hosts

By default, the configuration has `"allowUrls": ["everywhere"]`, so the plugin can reach every host. Grayjay warns about this when you install the plugin. The build cannot know the server of each user, because the user chooses the server in the install link.

To limit the plugin to hosts that you know, set the build variable `ALLOW_URLS` to a comma-separated list of host names, for example `jf.example.org`. An entry that starts with a dot, such as `.example.org`, also allows the subdomains.

To limit each user to their own server, set `ALLOW_URLS` to `__SERVER_HOST__`. Then serve `JellyfinConfig.json` through a proxy that replaces `__SERVER_HOST__` with the host of the `server` argument of the request. The host has no scheme and no port. If the argument is missing or is not a valid https address, the proxy must leave the placeholder in the file. A host name with underscores is not valid, so the plugin then reaches no server.

The same proxy can also fill in the server address on the login page. The login address in the configuration is `{PAGES_URL}/login?server=__SERVER_URL__`. If the proxy replaces `__SERVER_URL__` with the `server` argument, Grayjay opens the login page with the address of the server of the user. The proxy must replace the value only if it is an https address that has only letters, digits and the characters `.-_~:/` (or `%3A` and `%2F`). Such a value cannot end the JSON string. Without a replacement, the login page ignores the placeholder and fills in the address that the user entered last time.

For nginx, use two `map` blocks and `sub_filter`. `sub_filter_once off` is necessary, because the configuration has the login address twice:

```
map $arg_server $jellyfin_server_host {
    default __SERVER_HOST__;
    "~*^https(?:%3A|:)(?:%2F|/)(?:%2F|/)(?<jfhost>[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?:(?:%3A|:)[0-9]+)?(?:(?:%2F|/).*)?$" $jfhost;
}

map $arg_server $jellyfin_server_url {
    default __SERVER_URL__;
    "~*^https(?:%3A|:)(?:%2F|/)(?:%2F|/)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?:(?:%3A|:)[0-9]+)?(?:(?:%2F|/)[a-z0-9._~-]*)*$" $arg_server;
}

location = /jellyfin/plugin/JellyfinConfig.json {
    proxy_pass http://s3_backend;
    proxy_set_header Accept-Encoding "";
    sub_filter_types application/json;
    sub_filter_once off;
    sub_filter __SERVER_HOST__ $jellyfin_server_host;
    sub_filter __SERVER_URL__ $jellyfin_server_url;
}
```

The file `SHA256SUMS` covers the configuration with the placeholders. A configuration that the proxy changed does not match it. Grayjay checks only the signature of the script, so the change does not break the install.

## Build the plugin

Before you build, install [mise](https://mise.jdx.dev). mise is a program that installs the tools of a project. You also need `openssl` and `jq` to sign the plugin.

1. Run `mise install` in the main folder. This command installs Node.js, aube, oxlint and oxfmt in the versions that `mise.toml` names. aube is the package manager of this project.
2. Install the dependencies with `aube ci`.
3. Make a file named `.env` in the main folder.
4. Add these two lines to the file. Replace the values with your own.

```
PLUGIN_URL=https://www.example.org/jellyfin/plugin
PAGES_URL=https://www.example.org/jellyfin
```

5. Run `aube run build`.

`PLUGIN_URL` is the address where you publish the plugin files, for example a folder in the same bucket as the pages, or the `release` branch of the repository (`https://git.example.org/{owner}/{repo}/raw/branch/release`). Grayjay downloads the files without a login, so the address must be public. `PAGES_URL` is the address where you publish the pages. Both addresses must start with `https://`. The build does not need the address of a Jellyfin server. Git does not store the `.env` file.

The build writes these files to the `build` folder:

- `JellyfinConfig.json`, `JellyfinScript-<version>.js` and `JellyfinIcon.png` are the plugin files. Each version of the script has its own name, so a new configuration never points to an old script. The file `SCRIPT_NAME` holds the name.
- The `pages` folder holds the install page, the login page and the completion page.

If the build fails, read the message in the terminal. It names the missing or wrong value.

The website must serve these addresses:

- `{PAGES_URL}/` for the install page.
- `{PAGES_URL}/login` for the login page.
- `{PAGES_URL}/login/done` for the completion page.

A redirect to the same address with a trailing slash is permitted.

To try the plugin on your own network, run `aube run dev`. This command builds the plugin and serves the `build` folder on port 8080. To use another port, set the variable `PORT`. The command sets `PLUGIN_URL` and `PAGES_URL` for you with the address of your computer on the network. It serves the pages at `/grayjay-jellyfin/` on the same port, so you need no website. In this mode, the build accepts `http` addresses.

## Make a signing key

Grayjay verifies the signature of a plugin. You must sign the plugin with your own key.

1. Run this command to make a key.

```
openssl genrsa 2048 | base64 -w 0
```

2. Save the output in a safe place. Never put it in the repository.
3. Export the output as the environment variable `SIGNING_PRIVATE_KEY`. The `sign.sh` script does not read the `.env` file.
4. Build the plugin.
5. Run `sh sign.sh "build/$(cat build/SCRIPT_NAME)" build/JellyfinConfig.json`.

The last command adds the signature and the public key to the file `build/JellyfinConfig.json`.

## Publish a release

The repository has a workflow in `.forgejo/workflows/release.yml`. When someone pushes to the `main` branch, it starts.

1. [semVersie](https://github.com/RonaldPhilipsen/semVersie) reads the titles of the pull requests that were merged since the last version tag. The titles must use [Conventional Commits](https://www.conventionalcommits.org). A `feat` title gives a new minor version. A `fix` title gives a new patch version. Other types, such as `chore` or `docs`, give no release.
2. If there is a new version, the workflow runs the linter and the tests. Then it builds the plugin and the pages, and signs them.
3. Grayjay needs a whole number as the version. The build gets the release version in `RELEASE_VERSION` and calculates major × 1000000 + minor × 1000 + patch. For example, version 0.2.0 gives 2000. A build without `RELEASE_VERSION` keeps the version of `src/JellyfinConfig.json`.
4. The workflow puts the plugin files on the `release` branch and makes a release with the version tag, the release notes and the plugin files.
5. If the variable `PAGES_S3_URI` is set, a second job uploads the pages and the plugin files to a bucket on a server that works with the S3 protocol. Users then need no access to the git repository.

The workflow needs these settings in the repository:

- The variables `PLUGIN_URL` and `PAGES_URL`.
- The secret `SIGNING_PRIVATE_KEY`.
- The secrets `COSIGN_PRIVATE_KEY` and `COSIGN_PASSWORD`. See "Check the signatures".

For the upload, set these values too:

- `PAGES_S3_URI`: the bucket and the folder for the pages, with a slash at the end, for example `my-bucket/jellyfin/`. To use the whole bucket, give only the bucket, for example `my-bucket/`. `PAGES_URL` must be the public address of that folder. If a proxy serves the bucket under a path, that path can differ from the folder.
- `PLUGIN_S3_URI`: optional. The bucket and the folder of `PLUGIN_URL`, for example `my-bucket/jellyfin/plugin/`. If you set it, `PLUGIN_URL` must be the public address of that folder, for example `https://www.example.org/jellyfin/plugin`.
- `S3_ENDPOINT`: the address of the S3 server, for example `https://s3.example.org`. You must set it. For Amazon S3, use the endpoint of your region, for example `https://s3.eu-west-1.amazonaws.com`. The upload uses path-style addresses.
- `S3_REGION`: optional. The default is `us-east-1`.
- The secrets `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.

The upload job runs on a runner with the label `site-runner`. That runner must be able to reach the S3 server. The job sends the files with `Cache-Control: no-cache` and uploads the plugin configuration last. It does not delete files in the bucket.

If you do not set `PAGES_S3_URI`, download the `pages` artifact after each release and copy its files to the website at `PAGES_URL`. For a host that works with the S3 protocol, use a command like this one:

```
aws s3 sync pages s3://<bucket>/jellyfin/
```

Replace `<bucket>` with the name of your bucket.

## Check the signatures

The workflow signs the plugin files and the pages with [cosign](https://docs.sigstore.dev/cosign/). Each folder gets a file `SHA256SUMS` with the checksums of its files, the signature bundle `SHA256SUMS.cosign.bundle`, and the public key `cosign.pub`. The release branch and the release have the same files for the plugin. Cosign also records each signature in the public Rekor log.

To check the plugin files, download them with the three signature files into one folder. Then run these two commands in that folder:

```
cosign verify-blob --key cosign.pub --bundle SHA256SUMS.cosign.bundle SHA256SUMS
sha256sum -c SHA256SUMS
```

The first command must print `Verified OK`. The second command must print `OK` for each file. The first time, `cosign verify-blob` needs network access, because it downloads the Sigstore trust root. The Rekor log entry makes the signing time and the hash of `SHA256SUMS` public. Get `cosign.pub` from a source that you trust, not only from the same folder. The repository has a copy in its main folder, and the workflow stops if the secret key does not match that copy.

To make a key pair for the workflow, run `cosign generate-key-pair`. Put the content of `cosign.key` in the secret `COSIGN_PRIVATE_KEY` and its password in `COSIGN_PASSWORD`. Put `cosign.pub` in the main folder of the repository. Never put the private key in the repository.

## Run the tests

Run the tests with `aube run test`. Run the linter with `aube run lint`. Make sure that the types are correct with `aube run typecheck`.

Format the code with `aube run format`. The release workflow stops if a file does not have this format.

If a test fails, read the message. It names the test and the line.

## Manual test

The automatic tests do not run the plugin in Grayjay. Before each release, do this test on the phone and on Grayjay Desktop.

1. Open the install page. Enter the server address. Install the plugin. On the phone, use the install button. On Desktop, use "Install from URL" and turn on the source.
2. Sign in with Quick Connect. Make sure that the server dashboard shows the device "Grayjay". Make sure that the home feed shows your media.
3. Choose Logout in Grayjay. Then sign in with your user name and password. Make sure that the login page filled in the server address. Make sure that the home feed shows your media again.
4. Play a film for 30 seconds. Make sure that the picture and the sound play.
5. Play an episode of a show for 30 seconds.
6. Play a music track for 30 seconds.
7. Open an album and play it. Make sure that the tracks play in the album order.
8. Play an episode for about 4 minutes. Or seek past 10% of the runtime and play for 30 seconds. Jellyfin keeps no resume position for the first 5% of a title, so a shorter play leaves the list empty. Stop the playback. Open Jellyfin in a web browser. Make sure that the episode shows in Continue Watching.

If a step fails on one of the two platforms, write down the platform and the step.

## Icon

The file `assets/JellyfinIcon.png` comes from the Jellyfin project icon. The Jellyfin project is at `https://github.com/jellyfin/jellyfin-ux`. The license of the icon is CC-BY-SA 4.0. This icon file uses the same license.
