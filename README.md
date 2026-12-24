# Texel skills

Agent skills of [Texel](https://texel.run), the onchain GPU cloud on Robinhood Chain.

## texel

The skill lets a coding agent make images, video, voice, and 3D assets with AI models on Texel, rent
NVIDIA GPUs and CPU computers by the second with SSH, and ask Texel Brain, Texel's OpenAI-compatible
model. It pays with the Texel credits of your wallet, at the listed prices.

### Install

In any agent that reads skills, such as Claude Code, Codex, or Cursor:

```sh
npx skills add texellabs/skills
```

In Claude Code, as a plugin:

```
/plugin marketplace add texellabs/skills
/plugin install texel@texellabs
```

Or tell your agent: `Read https://texel.run/skill.md and follow it.`

### Set it up

1. Make an API key on [texel.run/api](https://texel.run/api): sign in with your wallet, buy Texel
   credits in Billing, and press Make key. Give the key a spend cap per day for what the agent may
   spend.
2. Set the key as `TEXEL_KEY` in your shell, or in the `.env` file of your project.
3. Ask your agent for an image, a video, a voice, a 3D asset, a GPU, a computer, or an answer of
   Texel Brain.

The agent asks you before an output of more than 1 credit, and before every GPU rental and
computer, with its rate per hour. It ends each instance and computer once its work is done.

### What is inside

- `skills/texel/SKILL.md`: when and how the agent uses Texel.
- `skills/texel/scripts/texel.mjs`: a helper with no packages that calls the API of Texel. It
  needs Node.js 18.3 or later.
- `skills/texel/references/`: the API, GPU rentals, and x402 payments for outputs, GPU rentals,
  computers, and Texel Brain.

The docs: [texel.run/docs#skill](https://texel.run/docs#skill)

## License

MIT
