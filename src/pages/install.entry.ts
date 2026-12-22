import { startInstallPage } from "./install.ts"

// The build replaces the placeholder with the address of the plugin files.
startInstallPage(document, "__PLUGIN_URL__")
