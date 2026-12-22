# Rephrase

A browser-based paraphrasing tool backed by a Node.js server and a model provider.

## Run locally

Requires Node.js 18 or newer. No packages need to be installed.

```sh
REPHRASE_HOST=127.0.0.1 node server.js
```

Open http://127.0.0.1:8000. Select a provider and, if needed, enter a model name.
For a local OpenAI-compatible server, select **Local**; the default endpoint is
`http://127.0.0.1:11434/v1` and can be changed with `REPHRASE_LOCAL_URL`.

For a cloud provider, set `REPHRASE_API_KEY` in the server's environment and
select that provider in the page. In `index.html`, clear the corresponding
placeholder value in `API_CONFIG.apiKeys` so the server can use its environment
key. Do not put real keys in the HTML: anyone who can access the page can read
them. The selected provider and model in the page determine each request.

The server defaults to listening on all interfaces; setting `REPHRASE_HOST` to
`127.0.0.1` restricts it to the local machine. It has no authentication, so
anyone who can reach it can send requests using the configured key.
`REPHRASE_PORT` changes the default port (8000).

## Test

```sh
node --test
```
