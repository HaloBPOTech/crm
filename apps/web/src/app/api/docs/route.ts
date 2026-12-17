import { apiHeaders } from "@/lib/api/http"

const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>yourCRM API</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module">
      import { createApiReference } from "https://cdn.jsdelivr.net/npm/@scalar/api-reference/esm.js"
      createApiReference("#app", {
        url: "/api/v1/openapi.json",
        showDeveloperTools: "never",
        agent: { disabled: true },
      })
    </script>
  </body>
</html>
`

export function GET(request: Request) {
  const headers = apiHeaders(request)
  headers.set("content-type", "text/html; charset=utf-8")
  return new Response(page, { headers })
}
