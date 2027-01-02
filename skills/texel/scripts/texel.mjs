#!/usr/bin/env node
// The helper of the Texel skill: it makes images, video, voice, and 3D assets, rents NVIDIA GPUs
// and computers, and asks Texel Brain, through the API of Texel (https://texel.run/docs#api), with
// the API key in TEXEL_KEY. Node.js 18.3 or later, and no packages. Each command prints one JSON
// document on stdout. A refusal prints its reason on stderr and exits with 1.
import { readFileSync } from "node:fs";
import { readFile, mkdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const VERSION = "1.2.0";
const SITE = "https://texel.run";
const API = (process.env.TEXEL_API_URL || `${SITE}/api/v1`).replace(/\/+$/, "");

/** The API key: TEXEL_KEY of the environment, or a line TEXEL_KEY=… of .env in this folder. */
function keyOf() {
  const set = (process.env.TEXEL_KEY || "").trim();
  if (set) return set;
  let text;
  try {
    text = readFileSync(".env", "utf8");
  } catch {
    return "";
  }
  const line = /^\s*(?:export\s+)?TEXEL_KEY\s*=\s*(.*?)\s*$/m.exec(text);
  return line ? line[1].replace(/^(["'])(.*)\1$/, "$2") : "";
}

const KEY = keyOf();
/** How often a job is read again while it runs. */
const POLL_MS = Number(process.env.TEXEL_POLL_MS) || 3_000;
/** How long one request may take. */
const REQUEST_MS = 120_000;
/** The waits before a read that failed goes again: 2, 4, and 8 seconds by default. */
const READ_RETRIES = [1, 2, 4].map((times) => times * Math.min(POLL_MS, 2_000));
/** How long make and get wait for an output, and rent and start-computer for a machine, by default. */
const OUTPUT_WAIT_SECONDS = 1_200;
const INSTANCE_WAIT_SECONDS = 600;
/** How long a request to Texel Brain may take: a little longer than Texel gives it. */
const BRAIN_REQUEST_MS = 340_000;

/** The file types of an output, with the extensions a saved file may take. */
const EXTENSIONS = {
  "image/jpeg": ["jpeg", "jpg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "video/mp4": ["mp4"],
  "audio/mpeg": ["mp3"],
  "audio/wav": ["wav"],
  "model/gltf-binary": ["glb"],
};

/** The source image of a 3D asset: its types, and its largest size. */
const SOURCE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const SOURCE_MAX_BYTES = 2 * 1024 * 1024;

const OUTPUT_ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * The sizes of a computer, the smallest first, with their listed rates. The API lists none, so the
 * helper holds them; a test of Texel holds them equal to the sizes the gateway starts.
 */
const COMPUTER_SIZES = [
  { id: "cpu-2", name: "2 vCPU, 4 GB", vcpus: 2, ramGb: 4, diskGb: 20, rateCreditsPerHour: 0.06 },
  { id: "cpu-4", name: "4 vCPU, 8 GB", vcpus: 4, ramGb: 8, diskGb: 40, rateCreditsPerHour: 0.12 },
  { id: "cpu-8", name: "8 vCPU, 16 GB", vcpus: 8, ramGb: 16, diskGb: 80, rateCreditsPerHour: 0.24 },
];

/** One $TEXEL in the smallest part of it. */
const WEI_PER_TEXEL = 10n ** 18n;

/** Texel Brain: its model, its route, and the header of an answer that names what it cost. */
const BRAIN = {
  model: "texel-brain",
  path: "/serverless/texel-brain/v1/chat/completions",
  creditsHeader: "x-texel-credits-micros",
};

const USAGE = `Texel skill helper ${VERSION}: outputs, GPU rentals, computers, and Texel Brain on Texel,
paid in Texel credits.

Usage: node texel.mjs <command> [options]

Outputs
  models [--kind image|video|voice|3d]   The models that make outputs now, with their prices
  make --model <id> [options]            Makes an output, waits for it, and saves its file
    --prompt <text>                      What to make, or the words a voice says
    --size <WxH> | --width <px> --height <px>   The size of an image
    --aspect-ratio <16:9|9:16|1:1>       The shape of a video
    --seconds <n>                        The length of a video
    --image <file or output id>          The source image of a 3D asset
    --out <path>                         Where the file goes (a folder or a file name)
    --no-wait                            Start it, print its id, and stop
    --wait-seconds <n>                   How long to wait (default ${OUTPUT_WAIT_SECONDS})
  get <id> [--out <path>] [--wait]       Reads an output, and saves its file once ready
  outputs                                Your outputs of the last day

Credits
  balance                                Your Texel credits, and what you spent today
  level                                  Your level with $TEXEL, and what is left free today

SSH keys, for GPU rentals and computers
  ssh-keys                               Your SSH keys
  add-ssh-key --file <key.pub> [--name <name>]   Adds the public SSH key of that file

GPU rental
  gpus                                   The GPUs open to rent, with their rates
  rent --gpu <id> | --min-vram <GB>      Rents a GPU and waits until it runs
  instances                              Your instances
  instance <id> [--wait]                 One instance, with its SSH command
    --jupyter-token                      Adds the token of its Jupyter, for the user to read
  end <id>                               Ends an instance

Computers
  computer-sizes                         The sizes of a computer, with their rates
  start-computer --size <id>             Starts a computer and waits until it runs
    --no-disk                            Starts it without the disk of the wallet
  computers                              Your computers
  computer <id> [--wait]                 One computer, with its SSH command
  end-computer <id>                      Ends a computer

Texel Brain
  brain --prompt <text>                  Asks Texel Brain, and prints its answer and its price
    --system <text>                      What Texel Brain is told before the prompt
    --max-tokens <n>                     The most tokens of the answer

Environment
  TEXEL_KEY       Your API key (txk_...), made on ${SITE}/api
  TEXEL_API_URL   The API (default ${SITE}/api/v1)
`;

class Refusal extends Error {}

function refuse(message) {
  throw new Refusal(message);
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

/** Credits from micro-credits. */
function credits(micros) {
  return Math.round(micros) / 1_000_000;
}

/** What to do after a refusal of the API, by its status. */
const HINTS = {
  401: `Set TEXEL_KEY to an API key made on ${SITE}/api.`,
  402: `The wallet of this key has too few Texel credits: buy credits on ${SITE}/billing.`,
  403: `The owner of this key changes its stop and its spend cap on ${SITE}/api.`,
  429: `Wait, or raise the spend cap of the key on ${SITE}/api.`,
  503: "Texel cannot do this right now. Try again later.",
};

/**
 * One request to the API. A route open to everyone sends the key when there is one; any other
 * route needs it, since a request with no key would ask for an x402 payment. `withHeaders` gives
 * the headers of the answer beside its data.
 */
async function request(
  method,
  path,
  { body, open = false, raw = false, withHeaders = false, timeoutMs = REQUEST_MS } = {},
) {
  if (!KEY && !open) {
    refuse(
      `No API key. Make one on ${SITE}/api (sign in with your wallet, buy Texel credits in Billing, then press Make key), and set TEXEL_KEY to it.`,
    );
  }
  const headers = { "User-Agent": `texel-skill/${VERSION}` };
  if (KEY) headers.Authorization = `Bearer ${KEY}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  let failure;
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      response = undefined;
      failure = error;
    }
    // A read goes again when it met no answer or a gateway between failed (27 Nov 2026: one
    // dropped read of a voice stopped the helper while the voice was made). A POST never goes
    // twice, so it never pays twice.
    const again =
      method === "GET" &&
      attempt < READ_RETRIES.length &&
      (!response || [502, 503, 504].includes(response.status));
    if (!again) break;
    await sleep(READ_RETRIES[attempt]);
  }
  if (!response) refuse(`Texel did not answer ${method} ${path}: ${failure.message}`);
  if (raw && response.ok) {
    return {
      bytes: Buffer.from(await response.arrayBuffer()),
      type: (response.headers.get("content-type") || "").split(";")[0].trim(),
    };
  }
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (!response.ok) {
    const message = data?.error?.message || text.slice(0, 300) || "no reason given";
    const hint = HINTS[response.status];
    refuse(`Texel answered ${response.status}: ${message}${hint ? `\n${hint}` : ""}`);
  }
  return withHeaders ? { data, headers: response.headers } : data;
}

// Outputs.

function modelView(model) {
  return {
    id: model.id,
    kind: model.kind,
    name: model.model,
    priceCredits: model.priceUsd,
    per: model.unit,
    ...(model.imageSizes
      ? { sizes: model.imageSizes.map((size) => `${size.width}x${size.height}`) }
      : {}),
    ...(model.videoAspectRatios ? { aspectRatios: model.videoAspectRatios } : {}),
    ...(model.kind === "video" ? { seconds: model.videoSeconds ?? [5] } : {}),
    ...(model.typicalSeconds === undefined ? {} : { typicalSeconds: model.typicalSeconds }),
    ...(model.typicalSecondsLongest === undefined
      ? {}
      : { typicalSecondsLongest: model.typicalSecondsLongest }),
  };
}

/** An output as the helper prints it: never its base64. */
function outputView(job) {
  const { output } = job;
  return {
    id: job.id,
    model: job.model,
    status: job.status,
    createdAt: job.createdAt,
    ...(job.prompt ? { prompt: job.prompt } : {}),
    priceCredits: credits(job.price.micros),
    free: job.free,
    ...(job.failure === undefined
      ? {}
      : { failure: job.failure, note: "Its credits, or its free output, came back." }),
    ...(output
      ? {
          kind: output.kind,
          mimeType: output.mimeType,
          ...(output.kind === "image" ? { width: output.width, height: output.height } : {}),
          ...(output.kind === "video"
            ? { seconds: output.seconds, aspectRatio: output.aspectRatio }
            : {}),
          ...(output.kind === "voice" ? { characters: output.characters } : {}),
        }
      : {}),
  };
}

function wholeNumber(value, name) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) refuse(`--${name} takes a whole number`);
  return number;
}

/** The source image of a 3D asset as a data URL: a file, or an image output of yours. */
async function sourceImage(source) {
  const path = resolve(source);
  const file = await stat(path).catch(() => null);
  let bytes;
  let type;
  if (file?.isFile()) {
    type = SOURCE_TYPES[extname(path).slice(1).toLowerCase()];
    if (!type) refuse("--image takes a PNG, JPEG, or WebP file");
    bytes = await readFile(path);
  } else if (OUTPUT_ID.test(source)) {
    ({ bytes, type } = await request("GET", `/outputs/${source}/file`, { raw: true }));
    if (!Object.values(SOURCE_TYPES).includes(type)) {
      refuse(`The output ${source} is no image: it is ${type || "a file of no type"}`);
    }
  } else {
    refuse(`--image takes a file or the id of an image output: no file at ${path}`);
  }
  if (bytes.length > SOURCE_MAX_BYTES) {
    refuse(
      `The source image holds ${bytes.length} bytes, and a 3D asset takes at most ${SOURCE_MAX_BYTES} (2 MB). Make it smaller first.`,
    );
  }
  return `data:${type};base64,${bytes.toString("base64")}`;
}

/** The extensions of media files that a saved file trades for the extension of its real type. */
const MEDIA_EXTENSIONS = new Set([
  ...Object.values(EXTENSIONS).flat(),
  ...["gif", "avif", "mov", "webm", "m4a", "ogg", "gltf", "obj", "fbx", "usdz"],
]);

/**
 * Where a file goes: a folder takes <id>.<ext>, and a file name takes the extension of the type of
 * the file, so hero.png holding a JPEG is saved as hero.jpeg. The answer names the path.
 */
async function filePathFor(job, out) {
  const extensions = EXTENSIONS[job.output.mimeType] ?? ["bin"];
  const name = `${job.id}.${extensions[0]}`;
  if (!out) return resolve(name);
  const path = resolve(out.replace(/^~(?=$|\/)/, homedir()));
  const existing = await stat(path).catch(() => null);
  if (existing?.isDirectory() || /[/\\]$/.test(out)) return join(path, name);
  const extension = extname(path).slice(1).toLowerCase();
  if (extensions.includes(extension)) return path;
  const stem = MEDIA_EXTENSIONS.has(extension) ? path.slice(0, -extension.length - 1) : path;
  return `${stem}.${extensions[0]}`;
}

async function saveFile(job, out) {
  const path = await filePathFor(job, out);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, Buffer.from(job.output.base64, "base64"));
  return path;
}

/** A read during a wait: a refusal names the command that reads the job again. */
async function readAgain(path, next) {
  try {
    return await request("GET", path);
  } catch (error) {
    if (error instanceof Refusal) refuse(`${error.message}\n${next}`);
    throw error;
  }
}

/** Reads an output until it is ready or failed, or until the wait ends. */
async function waitForOutput(job, seconds) {
  const until = Date.now() + seconds * 1_000;
  let current = job;
  while (current.status === "making" && Date.now() + POLL_MS <= until) {
    await sleep(POLL_MS);
    current = await readAgain(
      `/outputs/${current.id}`,
      `The output goes on at Texel. Read it again with: node texel.mjs get ${current.id} --wait`,
    );
  }
  return current;
}

/** Prints a read output; saves its file once ready. A failed one exits with 1. */
async function finishOutput(job, out) {
  if (job.status === "ready" && job.output) {
    print({ ...outputView(job), file: await saveFile(job, out) });
    return;
  }
  if (job.status === "making") {
    print({
      ...outputView(job),
      next: `Still being made. Read it again with: node texel.mjs get ${job.id} --wait`,
    });
    return;
  }
  print(outputView(job));
  process.exitCode = 1;
}

async function models(options) {
  const kinds = ["image", "video", "voice", "3d"];
  if (options.kind && !kinds.includes(options.kind)) {
    refuse(`--kind takes ${kinds.join(", ")}`);
  }
  const { data } = await request("GET", "/models", { open: true });
  print(
    data
      .filter((model) => model.listed !== false)
      .filter((model) => !options.kind || model.kind === options.kind)
      .map(modelView),
  );
}

async function make(options) {
  if (!options.model) refuse("make takes --model <id>: run models for the ids");
  const body = { model: options.model };
  if (options.prompt !== undefined) body.prompt = options.prompt;
  if (options.size !== undefined) {
    const size = /^(\d+)x(\d+)$/i.exec(options.size);
    if (!size) refuse("--size takes WIDTHxHEIGHT, such as 1024x768");
    body.width = Number(size[1]);
    body.height = Number(size[2]);
  }
  const width = wholeNumber(options.width, "width");
  const height = wholeNumber(options.height, "height");
  if (width !== undefined) body.width = width;
  if (height !== undefined) body.height = height;
  if (options["aspect-ratio"] !== undefined) body.aspectRatio = options["aspect-ratio"];
  const seconds = wholeNumber(options.seconds, "seconds");
  if (seconds !== undefined) body.seconds = seconds;
  if (options.image !== undefined) body.image = await sourceImage(options.image);
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? OUTPUT_WAIT_SECONDS;
  // Checked before the request, so a bad path costs nothing.
  if (options.out !== undefined && !options.out.trim()) refuse("--out takes a path");
  const started = await request("POST", "/outputs", { body });
  if (options["no-wait"]) {
    print({
      ...outputView(started),
      next: `Read it with: node texel.mjs get ${started.id} --wait`,
    });
    return;
  }
  await finishOutput(await waitForOutput(started, wait), options.out);
}

async function get(id, options) {
  if (!id || !OUTPUT_ID.test(id)) refuse("get takes the id of an output");
  const job = await request("GET", `/outputs/${id}`);
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? OUTPUT_WAIT_SECONDS;
  await finishOutput(options.wait ? await waitForOutput(job, wait) : job, options.out);
}

async function outputs() {
  const { data } = await request("GET", "/outputs");
  print(data.map(outputView));
}

async function balance() {
  const answer = await request("GET", "/credits?days=1");
  const today = new Date().toISOString().slice(0, 10);
  const spent = answer.spend?.find((day) => day.day === today)?.micros ?? 0;
  print({
    balanceCredits: credits(answer.balanceMicros),
    spentTodayCredits: credits(spent),
    ...(answer.pending?.length ? { depositsWaiting: answer.pending.length } : {}),
  });
}

/** The level of the wallet by its $TEXEL, and what it has left free today. */
async function level() {
  const { level, standings, free, resetsAt } = await request("GET", "/level");
  const { outputs, brainTokens, gpuMicros } = free;
  print({
    level,
    freeToday: {
      ...(outputs ? { images: outputs.image, videos: outputs.video } : {}),
      ...(brainTokens ? { brainTokens: brainTokens.left } : {}),
      ...(gpuMicros ? { gpuTimeInCredits: credits(gpuMicros.left) } : {}),
      resetsAt,
    },
    nextLevel: nextLevelOf(standings),
  });
}

/** What the wallet needs for its next level: more $TEXEL, or to keep what it holds until a time. */
function nextLevelOf(standings) {
  const next = standings.find((standing) => standing.state !== "on");
  if (!next) return null;
  if (next.state === "waiting") return { level: next.level, startsAt: next.startsAt };
  // The whole $TEXEL it lacks, rounded up, so that much is enough.
  const needsTexel = Number((BigInt(next.missingWei) + WEI_PER_TEXEL - 1n) / WEI_PER_TEXEL);
  return { level: next.level, needsTexel };
}

// GPU rental.

/** The free GPU time that a rental took so far, in credits at its rate; nothing when it took none. */
function freeTimeView({ freeMicros }) {
  return freeMicros > 0 ? { freeTimeInCredits: credits(freeMicros) } : {};
}

/**
 * An instance as the helper prints it. The token of its Jupyter is a credential, so it stays out
 * of the answer an agent reads unless `jupyterToken` asks for it (Snyk W007, 21 Dec 2026).
 */
function instanceView(instance, { jupyterToken = false } = {}) {
  const { ssh, jupyter } = instance;
  const login = ssh ? `${ssh.user}@${ssh.host} -p ${ssh.port}` : null;
  return {
    id: instance.id,
    gpu: instance.gpu,
    status: instance.status,
    createdAt: instance.createdAt,
    runningAt: instance.runningAt,
    endedAt: instance.endedAt,
    endReason: instance.endReason,
    rateCreditsPerHour: credits(instance.rateMicrosPerHour),
    creditsSoFar: credits(instance.creditsMicros),
    ...freeTimeView(instance),
    paidSeconds: instance.paidSeconds,
    diskGb: instance.diskGb,
    ssh: login ? `ssh ${login}` : null,
    jupyter:
      jupyter && login
        ? {
            tunnel: `ssh -N -L ${jupyter.port}:localhost:${jupyter.port} ${login}`,
            ...(jupyterToken
              ? { url: `http://localhost:${jupyter.port}/?token=${jupyter.token}` }
              : {
                  url: `http://localhost:${jupyter.port}/`,
                  tokenLeftOut: `Jupyter asks for a token, left out of this answer. The user reads it in their own terminal with: node texel.mjs instance ${instance.id} --jupyter-token`,
                }),
          }
        : null,
  };
}

async function gpus() {
  const answer = await request("GET", "/gpus", { open: true });
  if (Array.isArray(answer.data)) {
    print(answer.data);
    return;
  }
  print({
    open: answer.open,
    note: `Rates per hour are on ${SITE}/marketplace, and rent prints the rate of the instance.`,
  });
}

async function sshKeys() {
  const { data } = await request("GET", "/ssh-keys");
  print(data);
}

/**
 * Adds the public key of the file the user names. It never picks a key of ~/.ssh by itself, so
 * no key reaches the wallet unless the user chose it (Snyk E004, 21 Dec 2026).
 */
async function addSshKey(options) {
  if (!options.file) {
    refuse(
      'add-ssh-key takes --file <key.pub>: ask the user which public key to add, such as ~/.ssh/id_ed25519.pub. With no key yet, the user makes one with: ssh-keygen -t ed25519 -f ~/.ssh/texel -C "texel"',
    );
  }
  const path = resolve(options.file.replace(/^~(?=$|\/)/, homedir()));
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined) refuse(`No file at ${path}`);
  // Only the public half ever leaves the computer.
  if (!path.endsWith(".pub") || /PRIVATE KEY/.test(text)) {
    refuse("add-ssh-key takes the public key, a .pub file, never the private key");
  }
  const publicKey = text.trim().split(/\r?\n/)[0];
  const name = (options.name || basename(path, ".pub")).slice(0, 40);
  print(await request("POST", "/ssh-keys", { body: { name, publicKey } }));
}

async function waitForInstance(instance, seconds) {
  const until = Date.now() + seconds * 1_000;
  let current = instance;
  while (current.status === "starting" && Date.now() + POLL_MS <= until) {
    await sleep(POLL_MS);
    current = await readAgain(
      `/instances/${current.id}`,
      `The instance goes on at Texel. Read it again with: node texel.mjs instance ${current.id} --wait, or end it with: node texel.mjs end ${current.id}`,
    );
  }
  return current;
}

function printInstance(instance, { jupyterToken = false } = {}) {
  const view = instanceView(instance, { jupyterToken });
  if (instance.status === "starting") {
    print({
      ...view,
      next: `Still starting. Read it again with: node texel.mjs instance ${instance.id} --wait`,
    });
    return;
  }
  if (instance.status === "running") {
    print({
      ...view,
      next: `It costs ${view.rateCreditsPerHour} credits an hour until you end it: node texel.mjs end ${instance.id}`,
    });
    return;
  }
  print(view);
}

async function rent(options) {
  let body;
  if (options.gpu) body = { gpu: options.gpu };
  else if (options["min-vram"] !== undefined) {
    body = { minVramGb: wholeNumber(options["min-vram"], "min-vram") };
  } else refuse("rent takes --gpu <id> or --min-vram <GB>: run gpus for the ids");
  const { data: keys } = await request("GET", "/ssh-keys");
  if (keys.length === 0) {
    refuse("Add a public SSH key first: node texel.mjs add-ssh-key --file ~/.ssh/id_ed25519.pub");
  }
  const started = await request("POST", "/instances", { body });
  if (options["no-wait"]) {
    printInstance(started);
    return;
  }
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? INSTANCE_WAIT_SECONDS;
  printInstance(await waitForInstance(started, wait));
}

async function instances() {
  const { data } = await request("GET", "/instances");
  print(data.map(instanceView));
}

async function instance(id, options) {
  if (!id || !OUTPUT_ID.test(id)) refuse("instance takes the id of an instance");
  const read = await request("GET", `/instances/${id}`);
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? INSTANCE_WAIT_SECONDS;
  printInstance(options.wait ? await waitForInstance(read, wait) : read, {
    jupyterToken: options["jupyter-token"] === true,
  });
}

async function end(id) {
  if (!id || !OUTPUT_ID.test(id)) refuse("end takes the id of an instance");
  print(instanceView(await request("POST", `/instances/${id}/terminate`)));
}

// Computers.

/** A computer as the helper prints it. */
function computerView(computer) {
  const { ssh } = computer;
  return {
    id: computer.id,
    size: computer.size,
    status: computer.status,
    createdAt: computer.createdAt,
    runningAt: computer.runningAt,
    endedAt: computer.endedAt,
    endReason: computer.endReason,
    rateCreditsPerHour: credits(computer.rateMicrosPerHour),
    creditsSoFar: credits(computer.creditsMicros),
    ...freeTimeView(computer),
    paidSeconds: computer.paidSeconds,
    diskGb: computer.diskGb,
    homeOnDisk: computer.diskId != null,
    ssh: ssh ? `ssh ${ssh.user}@${ssh.host} -p ${ssh.port}` : null,
  };
}

function computerSizes() {
  print(COMPUTER_SIZES);
}

async function waitForComputer(computer, seconds) {
  const until = Date.now() + seconds * 1_000;
  let current = computer;
  while (current.status === "starting" && Date.now() + POLL_MS <= until) {
    await sleep(POLL_MS);
    current = await readAgain(
      `/computers/${current.id}`,
      `The computer goes on at Texel. Read it again with: node texel.mjs computer ${current.id} --wait, or end it with: node texel.mjs end-computer ${current.id}`,
    );
  }
  return current;
}

function printComputer(computer) {
  const view = computerView(computer);
  if (computer.status === "starting") {
    print({
      ...view,
      next: `Still starting. Read it again with: node texel.mjs computer ${computer.id} --wait`,
    });
    return;
  }
  if (computer.status === "running") {
    print({
      ...view,
      next: `It costs ${view.rateCreditsPerHour} credits an hour until you end it: node texel.mjs end-computer ${computer.id}`,
    });
    return;
  }
  print(view);
}

async function startComputer(options) {
  const ids = COMPUTER_SIZES.map((size) => size.id);
  if (!options.size) {
    refuse(`start-computer takes --size <id>: ${ids.join(", ")}. Run computer-sizes for their rates`);
  }
  if (!ids.includes(options.size)) {
    refuse(`No computer size ${options.size}: take ${ids.join(", ")}`);
  }
  const { data: keys } = await request("GET", "/ssh-keys");
  if (keys.length === 0) {
    refuse("Add a public SSH key first: node texel.mjs add-ssh-key --file ~/.ssh/id_ed25519.pub");
  }
  const body = { size: options.size };
  if (options["no-disk"]) body.disk = false;
  const started = await request("POST", "/computers", { body });
  if (options["no-wait"]) {
    printComputer(started);
    return;
  }
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? INSTANCE_WAIT_SECONDS;
  printComputer(await waitForComputer(started, wait));
}

async function computers() {
  const { data } = await request("GET", "/computers");
  print(data.map(computerView));
}

async function computer(id, options) {
  if (!id || !OUTPUT_ID.test(id)) refuse("computer takes the id of a computer");
  const read = await request("GET", `/computers/${id}`);
  const wait = wholeNumber(options["wait-seconds"], "wait-seconds") ?? INSTANCE_WAIT_SECONDS;
  printComputer(options.wait ? await waitForComputer(read, wait) : read);
}

async function endComputer(id) {
  if (!id || !OUTPUT_ID.test(id)) refuse("end-computer takes the id of a computer");
  print(computerView(await request("POST", `/computers/${id}/terminate`)));
}

// Texel Brain.

async function brain(options) {
  if (!options.prompt || !options.prompt.trim()) refuse("brain takes --prompt <text>");
  const messages = [];
  if (options.system !== undefined) messages.push({ role: "system", content: options.system });
  messages.push({ role: "user", content: options.prompt });
  const body = { model: BRAIN.model, messages };
  const most = wholeNumber(options["max-tokens"], "max-tokens");
  if (most !== undefined) body.max_tokens = most;
  const { data: answer, headers } = await request("POST", BRAIN.path, {
    body,
    withHeaders: true,
    timeoutMs: BRAIN_REQUEST_MS,
  });
  const choice = answer?.choices?.[0];
  print({
    model: BRAIN.model,
    answer: choice?.message?.content ?? "",
    finishReason: choice?.finish_reason ?? null,
    inputTokens: answer?.usage?.prompt_tokens ?? 0,
    outputTokens: answer?.usage?.completion_tokens ?? 0,
    // 0 when the free tokens of the wallet paid for it.
    priceCredits: credits(Number(headers.get(BRAIN.creditsHeader))),
    ...(choice?.finish_reason === "length"
      ? { note: "The answer stopped at its most tokens. Ask again with a higher --max-tokens." }
      : {}),
  });
}

const OPTIONS = {
  kind: { type: "string" },
  model: { type: "string" },
  prompt: { type: "string" },
  size: { type: "string" },
  width: { type: "string" },
  height: { type: "string" },
  "aspect-ratio": { type: "string" },
  seconds: { type: "string" },
  image: { type: "string" },
  out: { type: "string" },
  "no-wait": { type: "boolean" },
  wait: { type: "boolean" },
  "wait-seconds": { type: "string" },
  gpu: { type: "string" },
  "min-vram": { type: "string" },
  file: { type: "string" },
  name: { type: "string" },
  "jupyter-token": { type: "boolean" },
  "no-disk": { type: "boolean" },
  system: { type: "string" },
  "max-tokens": { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" },
};

async function main() {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    refuse(`${error.message}\nRun: node texel.mjs --help`);
  }
  const { values: options, positionals } = parsed;
  const [command, argument] = positionals;
  if (options.version) {
    print({ version: VERSION });
    return;
  }
  if (options.help || !command || command === "help") {
    process.stdout.write(USAGE);
    return;
  }
  const commands = {
    models: () => models(options),
    make: () => make(options),
    get: () => get(argument, options),
    outputs: () => outputs(),
    balance: () => balance(),
    level: () => level(),
    gpus: () => gpus(),
    "ssh-keys": () => sshKeys(),
    "add-ssh-key": () => addSshKey(options),
    rent: () => rent(options),
    instances: () => instances(),
    instance: () => instance(argument, options),
    end: () => end(argument),
    "computer-sizes": () => computerSizes(),
    "start-computer": () => startComputer(options),
    computers: () => computers(),
    computer: () => computer(argument, options),
    "end-computer": () => endComputer(argument),
    brain: () => brain(options),
  };
  const run = commands[command];
  if (!run) refuse(`No command ${command}. Run: node texel.mjs --help`);
  await run();
}

main().catch((error) => {
  process.stderr.write(
    `texel: ${error instanceof Refusal ? error.message : error.stack || error}\n`,
  );
  process.exitCode = 1;
});
