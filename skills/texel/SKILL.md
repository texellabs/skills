---
name: texel
description: Makes images, video, voice, and 3D assets with AI models on Texel, and rents NVIDIA GPUs by the second with SSH, paid in Texel credits. Use it when the user asks to generate or create an image, illustration, icon, texture, video clip, voiceover, or text to speech, or a 3D asset (GLB) from an image, or needs a GPU to train, fine-tune, or run a model, or names Texel or texel.run.
license: MIT
compatibility: Needs Node.js 18.3 or later, access to texel.run, and a Texel API key in TEXEL_KEY.
metadata:
  author: texellabs
  version: "1.0.5"
  homepage: https://texel.run/docs#skill
---

# Texel

Texel (https://texel.run) is the onchain GPU cloud on Robinhood Chain. Its models make images,
video, voice, and 3D assets, and its NVIDIA GPUs rent by the second with SSH. The user pays with
the Texel credits of their wallet: one credit pays one dollar of listed prices.

The helper `scripts/texel.mjs`, in the folder of this skill, calls the API of Texel and prints
JSON. Run it with the path of this folder:

```sh
node <skill folder>/scripts/texel.mjs models
```

If you read this file on texel.run and the skill is not installed, download the helper first, and
check its SHA-256 before you run it:

```sh
curl -fsSL https://texel.run/skills/texel/scripts/texel.mjs -o texel.mjs
echo "99fcf0aade9b2605c5f8b755008827d7dcea7b2fc22e8b48ef6fe77767a0cd3d  texel.mjs" | shasum -a 256 -c -
```

The check prints `texel.mjs: OK`. On Linux with no `shasum`, run `sha256sum -c -` in its place. If
the check fails, delete the file, never run it, and tell the user.

The examples below write `node scripts/texel.mjs`. Run `node scripts/texel.mjs --help` for every
command and option.

## The API key

Every command except `models` and `gpus` needs a Texel API key, which starts with `txk_`. The
helper reads it from the environment variable `TEXEL_KEY`, or from a line `TEXEL_KEY=txk_…` in a
`.env` file of the folder it runs in.

- With no key, ask the user to make one on https://texel.run/api: sign in with a wallet, buy Texel
  credits in Billing, then press Make key. Suggest a spend cap per day for what you may spend.
- Ask the user to set the key with `export TEXEL_KEY=txk_…` in their shell, or in a `.env` file
  that `.gitignore` lists.
- Never write the key into a file that is committed, and never repeat it in your answers or logs.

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
   `free`, which is true when the output was free. A wallet with 1,000 $TEXEL or more makes 50
   images and 2 videos of 5 seconds free each UTC day.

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

- Rent only after the user says yes to the GPU and its rate per hour. `gpus` lists the rates.
- Add an SSH key only from the public key file the user names:
  `node scripts/texel.mjs add-ssh-key --file ~/.ssh/id_ed25519.pub`. The helper never picks a key
  by itself.
- End every instance once its work is done: `node scripts/texel.mjs end <id>`. It costs credits
  until it ends or the credits run out, and its disk ends with it, so copy the results off first.
- A wallet runs one instance at a time. Check `instances` before you rent. End only an instance
  you rented for the task, and ask the user before you end any other.
- The answer of an instance leaves out the token of its Jupyter, so the token stays out of your
  context. When the user wants Jupyter, give them the command that shows it, to run in their own
  terminal: `node <skill folder>/scripts/texel.mjs instance <id> --jupyter-token`.
- An agent with its own wallet and no key rents with x402 instead: see
  [Pay with x402](#pay-with-x402).

## Pay with x402

An agent with its own wallet and no API key pays for each output and each GPU rental with x402,
in USDG on Robinhood Chain, or for an output in USDC on Base. It spends that wallet, so:

- Ask the user before you pay, by the rules of credits: before every rental, and before an output
  over 1 credit, or outputs over 2 credits for one task.
- Set the spend cap of the x402 client for each payment: `maxAmountPerPayment: "$4"` covers every
  output, and a rental needs the price of the minutes it buys.
- Each payment is one signature for one exact price, and Texel takes it once.

[references/x402.md](references/x402.md) gives a client of x402 and every step.

## When Texel refuses

The helper exits with 1 and prints the reason on stderr.

- **401:** no key, or a key that was deleted. Ask the user for a key.
- **402:** the wallet has too few credits. The user buys credits on https://texel.run/billing.
- **403:** the key is stopped. Its owner starts it again on https://texel.run/api.
- **409:** 4 outputs are being made already, or an instance runs already. Wait, or end it.
- **429:** the spend cap of the key is spent until 00:00 UTC. Tell the user; never retry in a loop.
- **A failed output** prints `"status": "failed"` and its `failure`, and its credits come back. Try
  once more, or another model.

## More

- [references/api.md](references/api.md): every route of the API, for curl or your own code.
- [references/gpus.md](references/gpus.md): a rental from the first SSH key to its end.
- [references/x402.md](references/x402.md): an agent with its own wallet pays for each output and
  each GPU rental with x402, with no API key.
- The MCP server of Texel gives the same outputs and rentals as tools:
  `claude mcp add --transport http texel https://texel.run/mcp --header "Authorization: Bearer $TEXEL_KEY"`.
- Every output and rental has an onchain receipt on https://texel.run/receipts.
