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
| `GET /level` | The level of the wallet by its $TEXEL, and what it has left free today. |
| `GET /gpus` | The GPUs open to rent now, with their rates. No key needed. |
| `GET /ssh-keys` | The SSH keys of the wallet. |
| `POST /ssh-keys` | Adds a key: `{"name": "laptop", "publicKey": "ssh-ed25519 AAAA… texel"}`. |
| `DELETE /ssh-keys/{id}` | Deletes an SSH key. |
| `POST /instances` | Rents a GPU: `{"gpu": "rtx-4090"}`, or `{"minVramGb": 48}` for the cheapest. |
| `GET /instances` | The instances that run, and those that ended in the last day. |
| `GET /instances/{id}` | One instance: `starting`, then `running` with `ssh`, or `ended`. |
| `POST /instances/{id}/terminate` | Ends an instance. Its credits stop at that second. |
| `POST /computers` | Starts a computer: `{"size": "cpu-2"}`, and `"disk": false` to start it without the disk of the wallet. |
| `GET /computers` | The computers that run, and those that ended in the last day. |
| `GET /computers/{id}` | One computer: `starting`, then `running` with `ssh`, or `ended`. |
| `POST /computers/{id}/terminate` | Ends a computer. Its credits stop at that second. |
| `POST /serverless/texel-brain/v1/chat/completions` | Sends a chat to Texel Brain the way the OpenAI API takes it, and streams the answer when asked. |
| `GET /serverless/texel-brain` | The state of Texel Brain: `ready`, `starting`, or `off`. No key needed. |
| `GET /receipts` | The onchain receipts of the wallet. |

A key never buys or refunds credits, and never makes other keys. The wallet does that on
texel.run, signed in.

## The answer of GET /level

```json
{
  "level": 2,
  "standings": [
    { "level": 1, "state": "on" },
    { "level": 2, "state": "on" },
    { "level": 3, "state": "short", "missingWei": "3800000000000000000000000" }
  ],
  "free": {
    "outputs": { "image": 47, "video": 2 },
    "brainTokens": { "perDay": 1000000, "left": 812000 },
    "gpuMicros": null
  },
  "resetsAt": "2027-01-03T00:00:00.000Z"
}
```

`free` holds what is left today, and null for what the level does not give. A level that waits has
`"state": "waiting"` and the time it starts in `startsAt`. SKILL.md says what each level asks for.
What is free goes first, then the credits, and it does not count toward the spend cap of the key.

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

## Texel Brain with curl

```sh
curl https://texel.run/api/v1/serverless/texel-brain/v1/chat/completions \
  -H "Authorization: Bearer $TEXEL_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "texel-brain", "messages": [{"role": "user", "content": "Hello"}]}'
```

The answer is the one of the OpenAI API: the words in `choices[0].message.content`, and the tokens
in `usage`. A request holds up to 16,384 tokens, the prompt and the answer together, and costs 0.08
credits per million input tokens and 0.12 per million output tokens. Free tokens of level 2 go
first. The header `X-Texel-Credits-Micros` of an answer that is not streamed names what it cost. The
same base URL takes `/completions` too, and a chat takes `tools` and `response_format` as the OpenAI
API does.

## Statuses

| Status | Meaning |
|---|---|
| 400 | The request is not valid; the message says why. |
| 401 | No key, or a key that was deleted. |
| 402 | The wallet has too few Texel credits, and too little left free today. |
| 403 | The key is stopped. |
| 404 | No output, instance, or computer of this wallet has that id. |
| 409 | 4 outputs are being made already, an instance or 2 computers run already, or the SSH key was refused. |
| 429 | The spend cap of the key is spent until 00:00 UTC, 8 requests of the wallet to Texel Brain run at once, or 3 on its free tokens, or the free requests of all wallets fill their part of it. |
| 503 | Texel cannot do this right now; try again later. |

The full docs: https://texel.run/docs#api. Texel Serverless, your own model behind one endpoint,
takes the same key: https://texel.run/docs#serverless.
