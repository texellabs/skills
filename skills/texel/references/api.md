# The API of Texel

Every request goes to `https://texel.run/api/v1` and sends the key in a header:
`Authorization: Bearer txk_…`. Answers are JSON. A refusal is `{"error": {"message": "…"}}` with
its status. Amounts in `micros` are millionths of a credit: 4000 micros are 0.004 credits.

The helper `scripts/texel.mjs` calls these routes. Use them directly from curl or your own code
when Node.js is not there.

## Routes

| Request | What it does |
|---|---|
| `GET /models` | The models that make outputs now, with their prices. No key needed. |
| `POST /outputs` | Makes an image, a video, a voice, or a 3D asset. Answers 202 with its id. |
| `GET /outputs/{id}` | One output: `making`, then `ready` with its file in base64, or `failed`. |
| `GET /outputs/{id}/file` | The file of a ready output itself. |
| `GET /outputs` | The outputs of the last day, newest first. |
| `GET /credits?days=1` | The balance in `balanceMicros`, and the spend of each day in `spend`. |
| `GET /gpus` | The GPUs open to rent now, with their rates. No key needed. |
| `GET /ssh-keys` | The SSH keys of the wallet. |
| `POST /ssh-keys` | Adds a key: `{"name": "laptop", "publicKey": "ssh-ed25519 AAAA… texel"}`. |
| `DELETE /ssh-keys/{id}` | Deletes an SSH key. |
| `POST /instances` | Rents a GPU: `{"gpu": "rtx-4090"}`, or `{"minVramGb": 48}` for the cheapest. |
| `GET /instances` | The instances that run, and those that ended in the last day. |
| `GET /instances/{id}` | One instance: `starting`, then `running` with `ssh`, or `ended`. |
| `POST /instances/{id}/terminate` | Ends an instance. Its credits stop at that second. |
| `GET /receipts` | The onchain receipts of the wallet. |

A key never buys or refunds credits, and never makes other keys. The wallet does that on
texel.run, signed in.

## The body of POST /outputs

| Field | For | What it holds |
|---|---|---|
| `model` | every output | The id of a model of `GET /models`. |
| `prompt` | image, video, voice | The text of an image or a video, up to 2,000 characters, or the words of a voice, up to 1,000. |
| `width`, `height` | image | Pixels, 256 to 1,536, a multiple of 64; 1024 when left out. |
| `aspectRatio` | video | `16:9`, `9:16`, or `1:1`, among the `videoAspectRatios` of the model. |
| `seconds` | video | One of the `videoSeconds` of the model; 5 when left out. |
| `image` | 3D asset | The source image as a data URL: `data:image/png;base64,…`, up to 2 MB. |

## An image with curl

```sh
curl https://texel.run/api/v1/outputs \
  -H "Authorization: Bearer $TEXEL_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "flux-schnell", "prompt": "A lighthouse at dusk", "width": 1024, "height": 1024}'
```

The answer has the `id`, `"status": "making"`, and the `price`. Read it every few seconds until it
is ready, then take its file:

```sh
curl https://texel.run/api/v1/outputs/OUTPUT_ID -H "Authorization: Bearer $TEXEL_KEY"
curl -o lighthouse.jpeg https://texel.run/api/v1/outputs/OUTPUT_ID/file \
  -H "Authorization: Bearer $TEXEL_KEY"
```

A ready output carries `output.mimeType`, which names the file type: `image/jpeg`, `image/png`,
`image/webp`, `video/mp4`, `audio/mpeg`, `audio/wav`, or `model/gltf-binary` (GLB).

## Statuses

| Status | Meaning |
|---|---|
| 400 | The request is not valid; the message says why. |
| 401 | No key, or a key that was deleted. |
| 402 | The wallet has too few Texel credits. |
| 403 | The key is stopped. |
| 404 | No output or instance of this wallet has that id. |
| 409 | 4 outputs are being made already, an instance runs already, or the SSH key was refused. |
| 429 | The spend cap of the key is spent until 00:00 UTC. |
| 503 | Texel cannot do this right now; try again later. |

The full docs: https://texel.run/docs#api. Texel Serverless, your own model behind one endpoint,
takes the same key: https://texel.run/docs#serverless.
