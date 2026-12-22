import { startLoginPage } from "./login.ts"

// The build replaces the placeholders with the address of the pages and the version of the plugin.
startLoginPage(document, "__PAGES_URL__/login/done", "__VERSION__")
