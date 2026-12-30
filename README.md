# Grayjay Jellyfin plugin

This plugin shows your Jellyfin library in Grayjay. Grayjay is an app that collects videos from many sources. The plugin lets you browse and play your own media in it.

## What the plugin does

The plugin works with any Jellyfin server that uses `https`. Each user chooses their own server when they install the plugin. One signed build serves every server.

- Movies and shows play in Grayjay.
- Music works too. Artists appear as channels. Albums and playlists appear as playlists.
- You can search your library.
- The home feed shows what you can watch next.
- The plugin reports your progress to the server. Your watch progress stays the same on all Jellyfin apps.
- Grayjay can import your progress from the server when it starts. A video then resumes where you stopped in another Jellyfin app. To use this, turn on the history sync in the Grayjay settings of the source. The import does not move a position back.

The plugin has two options in the Grayjay settings. "Maximum streaming quality" limits the quality of a stream. "Report playback to server" turns the progress reports on or off.

If the server converts an HDR video, the result is 1080p at most, because few servers can convert 4K HDR in real time. A video that plays without conversion keeps its full resolution.

The plugin supports only servers with `https`. The login window of Grayjay blocks requests to a server with plain `http`.

## Install the plugin

The install page and the login page are on the website, at [rphilipsen.nl/grayjay-jellyfin](https://rphilipsen.nl/grayjay-jellyfin/). This repository holds only the plugin. Before you start, you need the address of your Jellyfin server.

1. Open the install page, `https://rphilipsen.nl/grayjay-jellyfin/`, in a web browser.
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

Grayjay opens the login page of the plugin, `https://rphilipsen.nl/grayjay-jellyfin/login/`, in a login window. You sign in on that page. The page sends your password and your token only to your Jellyfin server.

1. Enter the address of your server. If the configuration proxy filled in the server address (see [Limit the hosts](#limit-the-hosts)), the page shows that address. Otherwise, the page fills in the address that you used last time.
2. Choose how to sign in.

To sign in with Quick Connect:

1. Choose Use Quick Connect. The page shows a code.
2. Open Jellyfin on another device where you are signed in.
3. Go to the Quick Connect settings and enter the code.

The page waits for five minutes. If you do not approve the code in that time, the page tells you.

To sign in with a password, enter your user name and password on the page, and choose Sign in with password.

The server administrator must turn on Quick Connect in the Jellyfin dashboard. If Quick Connect is off, the Quick Connect button does not work.

After you sign in, the page opens `https://rphilipsen.nl/grayjay-jellyfin/login/done/`. That is the `completionUrl` of the configuration, so Grayjay closes the window.

The pages call the Jellyfin server from the browser, so the server must permit the origin of the pages, `https://rphilipsen.nl`. Jellyfin permits every origin by default. If the administrator set `CorsHosts` in `system.xml` to a list of origins, that list must include the origin of the pages. A proxy in front of the server must also pass the CORS headers of Jellyfin and must not answer the requests itself.

If you choose Logout in Grayjay, Grayjay removes the login. You must sign in again on the login page.

## Limit the hosts

By default, the configuration has `"allowUrls": ["everywhere"]`, so the plugin can reach every host. Grayjay warns about this when you install the plugin. The build cannot know the server of each user, because the user chooses the server in the install link.

To limit the plugin to hosts that you know, set the build variable `ALLOW_URLS` to a comma-separated list of host names, for example `jf.example.org`. An entry that starts with a dot, such as `.example.org`, also allows the subdomains.

To limit each user to their own server, set `ALLOW_URLS` to `__SERVER_HOST__`. Then serve `JellyfinConfig.json` through a proxy that replaces `__SERVER_HOST__` with the host of the `server` argument of the request. The host has no scheme and no port. If the argument is missing or is not a valid https address, the proxy must leave the placeholder in the file. A host name with underscores is not valid, so the plugin then reaches no server.

The same proxy can also fill in the server address on the login page. The login address in the configuration is `https://rphilipsen.nl/grayjay-jellyfin/login/?server=__SERVER_URL__`. If the proxy replaces `__SERVER_URL__` with the `server` argument, Grayjay opens the login page with the address of the server of the user. The proxy must replace the value only if it is an https address that has only letters, digits and the characters `.-_~:/` (or `%3A` and `%2F`). Such a value cannot end the JSON string. Without a replacement, the login page ignores the placeholder and fills in the address that the user entered last time.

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
3. Run `aube run build`.

The build needs no addresses. The configuration in `src/JellyfinConfig.json` points to the pages on the website. The build reads the optional variables `ALLOW_URLS` (see [Limit the hosts](#limit-the-hosts)) and `RELEASE_VERSION` from the environment or from a file named `.env` in the main folder. Git does not store the `.env` file.

The build writes the plugin files to the `build` folder: `JellyfinConfig.json`, `JellyfinScript-<version>.js` and `JellyfinIcon.png`. Each version of the script has its own name, so a new configuration never points to an old script. The file `SCRIPT_NAME` holds the name.

If the build fails, read the message in the terminal. It names the wrong value.

The configuration uses these pages of the website. The website keeps them in its own repository:

- `https://rphilipsen.nl/grayjay-jellyfin/` for the install page.
- `https://rphilipsen.nl/grayjay-jellyfin/login/` for the login page (`loginUrl`).
- `https://rphilipsen.nl/grayjay-jellyfin/login/done/` for the completion page (`completionUrl`).

The install page links to the plugin files on the `release` branch of this repository.

To try the plugin on your own network, run `aube run dev`. This command builds the plugin and serves the plugin files on port 8080. To use another port, set the variable `PORT`. Install the plugin in Grayjay from the address that the command prints, for example `http://192.168.1.10:8080/JellyfinConfig.json`. The login window still opens the login page on the website.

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
2. If there is a new version, the workflow runs the linter and the tests. Then it builds the plugin and signs it.
3. Grayjay needs a whole number as the version. The build gets the release version in `RELEASE_VERSION` and calculates major × 1000000 + minor × 1000 + patch. For example, version 0.2.0 gives 2000. A build without `RELEASE_VERSION` keeps the version of `src/JellyfinConfig.json`.
4. The workflow puts the plugin files on the `release` branch and makes a release with the version tag, the release notes and the plugin files.
5. If the variable `PLUGIN_S3_URI` is set, a second job uploads the plugin files to a bucket on a server that works with the S3 protocol. Users then need no access to the git repository.

The workflow does not publish the pages. They are part of the website.

The workflow needs these settings in the repository:

- The secret `SIGNING_PRIVATE_KEY`.
- The secrets `COSIGN_PRIVATE_KEY` and `COSIGN_PASSWORD`. See "Check the signatures".

For the upload, set these values too:

- `PLUGIN_S3_URI`: the bucket and the folder for the plugin files, with a slash at the end, for example `my-bucket/jellyfin/plugin/`. To use the whole bucket, give only the bucket, for example `my-bucket/`.
- `S3_ENDPOINT`: the address of the S3 server, for example `https://s3.example.org`. You must set it. For Amazon S3, use the endpoint of your region, for example `https://s3.eu-west-1.amazonaws.com`. The upload uses path-style addresses.
- `S3_REGION`: optional. The default is `us-east-1`.
- The secrets `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.

The upload job runs on a runner with the label `site-runner`. That runner must be able to reach the S3 server. The job sends the files with `Cache-Control: no-cache` and uploads the plugin configuration last. It does not delete files in the bucket.

## Check the signatures

The workflow signs the plugin files with [cosign](https://docs.sigstore.dev/cosign/). The plugin files get a file `SHA256SUMS` with their checksums, the signature bundle `SHA256SUMS.cosign.bundle`, and the public key `cosign.pub`. The release branch and the release have the same files for the plugin. Cosign also records each signature in the public Rekor log.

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

1. Open the install page, `https://rphilipsen.nl/grayjay-jellyfin/`. Enter the server address. Install the plugin. On the phone, use the install button. On Desktop, use "Install from URL" and turn on the source.
2. Sign in with Quick Connect. Make sure that the server dashboard shows the device "Grayjay". Make sure that the home feed shows your media.
3. Choose Logout in Grayjay. Then sign in with your user name and password. Make sure that the login page filled in the server address. Make sure that the home feed shows your media again.
4. Play a film for 30 seconds. Make sure that the picture and the sound play.
5. Play an episode of a show for 30 seconds.
6. Play a music track for 30 seconds.
7. Open an album and play it. Make sure that the tracks play in the album order.
8. Play an episode for about 4 minutes. Or seek past 10% of the runtime and play for 30 seconds. Jellyfin keeps no resume position for the first 5% of a title, so a shorter play leaves the list empty. Stop the playback. Open Jellyfin in a web browser. Make sure that the episode shows in Continue Watching.
9. Turn on the history sync in the Grayjay settings of the source. Play another episode past 10% in the Jellyfin web client, and stop it. Close Grayjay fully and start it again. Open the episode. Make sure that it resumes where you stopped.

If a step fails on one of the two platforms, write down the platform and the step.

## Icon

The file `assets/JellyfinIcon.png` comes from the Jellyfin project icon. The Jellyfin project is at `https://github.com/jellyfin/jellyfin-ux`. The license of the icon is CC-BY-SA 4.0. This icon file uses the same license.
