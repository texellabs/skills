---
name: texel
description: Makes images, video, voice, and 3D assets with AI models on Texel, rents NVIDIA GPUs and CPU computers by the second with SSH, and asks Texel Brain, Texel's own OpenAI-compatible model, paid in Texel credits. Use it when the user asks to generate or create an image, illustration, icon, texture, video clip, voiceover, or text to speech, or a 3D asset (GLB) from an image, needs a GPU to train, fine-tune, or run a model, needs a cloud computer with SSH that stays on for an agent or a long task, wants an OpenAI-compatible model to send prompts to, or names Texel or texel.run.
license: MIT
compatibility: Needs Node.js 18.3 or later, access to texel.run, and a Texel API key in TEXEL_KEY.
metadata:
  author: texellabs
  version: "1.2.0"
  homepage: https://texel.run/docs#skill
---

# Texel

Texel (https://texel.run) is the onchain GPU cloud on Robinhood Chain. Its models make images,
video, voice, and 3D assets, its NVIDIA GPUs and CPU computers rent by the second with SSH, and
Texel Brain answers prompts the way the OpenAI API does. The user pays with the Texel credits of
their wallet: one credit pays one dollar of listed prices.

The helper `scripts/texel.mjs`, in the folder of this skill, calls the API of Texel and prints
JSON. Run it with the path of this folder:

```sh
node <skill folder>/scripts/texel.mjs models
```

If you read this file on texel.run and the skill is not installed, download the helper first, and
check its SHA-256 before you run it:

```sh
curl -fsSL https://texel.run/skills/texel/scripts/texel.mjs -o texel.mjs
echo "bcc549c6255ba13433539aa05ebc82c4e31fe9d534de00b924e74718f2c474b6  texel.mjs" | shasum -a 256 -c -
```

The check prints `texel.mjs: OK`. On Linux with no `shasum`, run `sha256sum -c -` in its place. If
the check fails, delete the file, never run it, and tell the user.

The examples below write `node scripts/texel.mjs`. Run `node scripts/texel.mjs --help` for every
command and option.

## The API key

Every command except `models`, `gpus`, and `computer-sizes` needs a Texel API key, which starts
with `txk_`. The helper reads it from the environment variable `TEXEL_KEY`, or from a line
`TEXEL_KEY=txk_…` in a `.env` file of the folder it runs in.

- With no key, ask the user to make one on https://texel.run/api: sign in with a wallet, buy Texel
  credits in Billing, then press Make key. Suggest a spend cap per day for what you may spend.
- Ask the user to set the key with `export TEXEL_KEY=txk_…` in their shell, or in a `.env` file
  that `.gitignore` lists.
- Never write the key into a file that is committed, and never repeat it in your answers or logs.

## The level of the wallet

A wallet that holds $TEXEL, the token of Texel on Robinhood Chain, has a level. Each level gives
free use every UTC day, with an API key too:

| Level | $TEXEL in the wallet | Free each day |
|---|---|---|
| 1 | 1,000 | 50 images and 2 videos of 5 seconds |
| 2 | 1,000,000 | All of level 1, and 1,000,000 tokens of Texel Brain |
| 3 | 5,000,000 | All of level 2, and 0.27 credits of GPU time, for any GPU rental or computer |

Levels 2 and 3 count the lowest balance of the last 7 days. What is free goes first, then the
credits of the wallet, and it starts again at 00:00 UTC. So a wallet with no credits can use it too.

```sh
node scripts/texel.mjs level
```

It prints the level, what is left in `freeToday`, and what the next level needs. Read it before a
task that may use what is free, and take that off the price you tell the user. Free use does not
count toward the spend cap of the key.

## Make an output

1. Read the models of now with `node scripts/texel.mjs models`, or `models --kind image` for one
   kind (`image`, `video`, `voice`, `3d`). Each model has its price in credits per unit (`per`),
   and what it takes: `sizes` of an image, `seconds` and `aspectRatios` of a video.
2. Pick a model for the task. For drafts and many images, take a cheap, fast image model. For a
   final image, a video, or a voice, take the model the user asks for, or the one whose price and
   `typicalSeconds` fit the task best.
3. Work out the price before you make it:
   - an image priced per megapixel: the price times width times height, divided by 1,000,000;
   - an image priced per image, or a 3D asset: the price;
   - a video: the price times its seconds, divided by 5;
   - a voice: the price times its characters, divided by 1,000.
4. Ask the user first when one output costs more than 1 credit, or all the outputs of a task more
   than 2 credits. Cheaper outputs need no question.
5. Make it. The helper waits for the output, saves its file, and prints where:

```sh
node scripts/texel.mjs make --model flux-schnell \
  --prompt "A lighthouse at dusk, oil painting" --size 1024x1024 --out assets/lighthouse.png
```

6. Tell the user the path of the file and the price. The answer gives `file`, `priceCredits`, and
   `free`, which is true when the level of the wallet made the output free.

What each kind takes:

- **Image:** `--prompt` (up to 2,000 characters) and `--size WxH`. Each side is 256 to 1,536
  pixels, a multiple of 64, and 1024x1024 when left out. A model with `sizes` makes only those.
- **Video:** `--prompt`, `--seconds` (one of the `seconds` of the model, 5 when left out), and
  `--aspect-ratio` (`16:9`, `9:16`, or `1:1`). A video takes from about 30 seconds to 9 minutes.
- **Voice:** `--prompt` holds the words to say, up to 1,000 characters. Split a longer text into
  parts and make one voice for each part.
- **3D asset:** `--image` takes a PNG, JPEG, or WebP file of up to 2 MB, or the id of an image
  output of the user. It takes no prompt and gives one GLB file.

```sh
node scripts/texel.mjs make --model pruna-video --prompt "Waves on a beach" --seconds 5 --out media/
node scripts/texel.mjs make --model chatterbox-turbo --prompt "Welcome to the demo." --out audio/intro.wav
node scripts/texel.mjs make --model trellis --image assets/chair.png --out models/chair.glb
```

The saved file takes the extension of its real type: `--out hero.png` saves `hero.jpeg` when the
model made a JPEG. Use the `file` of the answer. A folder in `--out` keeps the id as the name.

If a video takes longer than the wait (20 minutes), the answer says it is still being made. Read it
again later with `node scripts/texel.mjs get <id> --wait`. Up to 4 outputs are made at once.

## Rent a GPU

A rental is a GPU instance with SSH and Jupyter, billed by the second from the moment it runs. Read
[references/gpus.md](references/gpus.md) before the first rental. The rules:

- Rent only after the user says yes to the GPU and its rate per hour. `gpus` lists the rates. Free
  GPU time of level 3 goes first, and the user still says yes.
- Add an SSH key only from the public key file the user names:
  `node scripts/texel.mjs add-ssh-key --file ~/.ssh/id_ed25519.pub`. The helper never picks a key
  by itself.
- End every instance once its work is done: `node scripts/texel.mjs end <id>`. It costs credits
  until it ends or the credits run out, and its disk ends with it, so copy the results off first. On
  free GPU time alone it ends when that time is used up.
- A wallet runs one instance at a time. Check `instances` before you rent. End only an instance
  you rented for the task, and ask the user before you end any other.
- The answer of an instance leaves out the token of its Jupyter, so the token stays out of your
  context. When the user wants Jupyter, give them the command that shows it, to run in their own
  terminal: `node <skill folder>/scripts/texel.mjs instance <id> --jupyter-token`.
- An agent with its own wallet and no key rents with x402 instead: see
  [Pay with x402](#pay-with-x402).

## Start a computer

A computer is a cloud machine with CPUs and SSH that stays on, for an agent or a long task, billed
by the second from the moment it runs. Claude Code, Codex, OpenCode, and other agents come ready
on it. The sizes, which `computer-sizes` lists too:

| Size | vCPUs | Memory | Disk | Credits an hour |
|---|---|---|---|---|
| `cpu-2` | 2 | 4 GB | 20 GB | 0.06 |
| `cpu-4` | 4 | 8 GB | 40 GB | 0.12 |
| `cpu-8` | 8 | 16 GB | 80 GB | 0.24 |

The rules:

- Start one only after the user says yes to the size and its rate per hour.
- SSH takes the SSH keys of the wallet. Add one only from the public key file the user names, as
  for a rental: `node scripts/texel.mjs add-ssh-key --file ~/.ssh/id_ed25519.pub`.
- A wallet runs 2 computers at once, and its free GPU time and credits must pay for 10 minutes of
  one before it starts. Check `computers` before you start one. End only a computer you started for
  the task, and ask the user before you end any other.
- End every computer once its work is done: `node scripts/texel.mjs end-computer <id>`. It costs
  credits until it ends or the credits run out, and everything on it ends with it, apart from its
  home folder on the disk of the wallet. Copy the results off first.

```sh
node scripts/texel.mjs start-computer --size cpu-2
```

The helper waits until it runs, and prints its `ssh` command. When the wallet keeps a disk, which
the user makes on https://texel.run/computers, the computer opens it as its home folder, `/disk`,
and `homeOnDisk` is true: the files there stay for the next computer. `--no-disk` starts it
without the disk. An agent with its own wallet and no key starts a computer with x402 instead: see
[Pay with x402](#pay-with-x402).

## Ask Texel Brain

Texel Brain is the model Texel keeps on for every user. It runs Qwen3-8B, an open-weight model, and
answers the way the OpenAI API does. It costs 0.08 credits per million input tokens and 0.12 per
million output tokens. A request holds up to 16,384 tokens, the prompt and the answer together, so
one costs at most 0.001967 credits. The free tokens of level 2 go first. Past them, the credits of
the wallet must cover that much before a request starts. A wallet runs 8 requests at once, 3 of
them on its free tokens.

```sh
node scripts/texel.mjs brain --prompt "Name three uses of a GPU, one line each." --max-tokens 200
```

The answer gives `answer`, `inputTokens`, `outputTokens`, and `priceCredits`, which is 0 when free
tokens paid for it. `--system` sets what Texel Brain is told before the prompt. Ask the user first,
by the rules of outputs: when one request may cost more than 1 credit, or the requests of one task
more than 2 credits.

For the user's own code, an OpenAI client takes the base URL
`https://texel.run/api/v1/serverless/texel-brain/v1`, the model `texel-brain`, and the API key as
its key. Texel Brain streams, calls tools, and answers with its thinking off unless a request sends
`"chat_template_kwargs": {"enable_thinking": true}`.

## Pay with x402

An agent with its own wallet and no API key pays for each output, GPU rental, computer, and
request to Texel Brain with x402, in USDG on Robinhood Chain, or for an output or Texel Brain in
USDC on Base. It spends that wallet, so:

- Ask the user before you pay, by the rules of credits: before every rental and computer, before
  an output over 1 credit, and before outputs or requests to Texel Brain over 2 credits for one
  task.
- Set the spend cap of the x402 client for each payment: `maxAmountPerPayment: "$6"` covers every
  output and request to Texel Brain, and a rental or a computer needs the price of the minutes it
  buys.
- Each payment is one signature for one exact price, and Texel takes it once.

[references/x402.md](references/x402.md) gives a client of x402 and every step.

## When Texel refuses

The helper exits with 1 and prints the reason on stderr.

- **401:** no key, or a key that was deleted. Ask the user for a key.
- **402:** the wallet has too few credits, and too little left free today. The user buys credits on
  https://texel.run/billing.
- **403:** the key is stopped. Its owner starts it again on https://texel.run/api.
- **409:** 4 outputs are being made already, an instance runs already, or 2 computers run already.
  Wait, or end one.
- **429:** the spend cap of the key is spent until 00:00 UTC. Tell the user; never retry in a loop.
  From Texel Brain, a 429 can also mean that 8 requests of the wallet run at once, or 3 on its free
  tokens, or that the free requests of all wallets fill their part of it: send it again in a moment.
- **A failed output** prints `"status": "failed"` and its `failure`, and its credits come back. Try
  once more, or another model.

## More

- [references/api.md](references/api.md): every route of the API, for curl or your own code.
- [references/gpus.md](references/gpus.md): a rental from the first SSH key to its end.
- [references/x402.md](references/x402.md): an agent with its own wallet pays for each output, GPU
  rental, computer, and request to Texel Brain with x402, with no API key.
- The MCP server of Texel gives the same outputs, rentals, computers, and Texel Brain as tools:
  `claude mcp add --transport http texel https://texel.run/mcp --header "Authorization: Bearer $TEXEL_KEY"`.
- Every output, rental, and computer has an onchain receipt on https://texel.run/receipts.
