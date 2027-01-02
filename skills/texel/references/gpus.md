# Rent a GPU on Texel

A rental is a whole NVIDIA GPU on an instance with SSH and Jupyter. PyTorch and CUDA come
installed, and the disk holds 50 GB. Billing starts the second SSH is ready, at the rate of the GPU
per hour, in Texel credits. It ends when you end the instance, when the credits run out, or when
the key that rented it reaches its spend cap. A wallet of level 3 has free GPU time every day, which
goes first: `node scripts/texel.mjs level` prints what is left of it.

Ask the user before you rent: name the GPU, its rate per hour, and about how long the work takes.

## 1. An SSH key

An instance takes every public SSH key of the wallet. List them, and if there is none, ask the
user which public key to add:

```sh
node scripts/texel.mjs ssh-keys
ssh-keygen -t ed25519 -f ~/.ssh/texel -C "texel"     # only if the user has no key yet
node scripts/texel.mjs add-ssh-key --file ~/.ssh/texel.pub
```

`add-ssh-key` takes the `.pub` file the user names with `--file`, and sends only that public half.
It never picks a key by itself, and refuses a private key.

## 2. Pick a GPU

```sh
node scripts/texel.mjs gpus
```

It lists the GPUs open to rent now, the lowest rate first, each with `vramGb` and
`rateCreditsPerHour`. Pick by the memory the work needs: a model of 7 to 8 billion parameters runs
in 16-bit on 24 GB, and a LoRA fine-tune of one fits on 48 GB.

## 3. Rent it

```sh
node scripts/texel.mjs rent --gpu rtx-4090
node scripts/texel.mjs rent --min-vram 48     # the cheapest GPU free now with 48 GB or more
```

`rent` waits until the instance runs, about 2 to 4 minutes, and prints it with `ssh`, the command
to connect, and `jupyter`. The free GPU time and the credits of the wallet must pay for at least 10
minutes, so `--min-vram` picks among the GPUs they cover that long. A wallet runs one instance at a
time. If the instance does not run within 10 minutes, read it again with
`node scripts/texel.mjs instance <id> --wait`. An instance that never runs costs nothing.

## 4. Use it

Run the `ssh` command of the answer. Add `-i` with the private key when it is not a default key of
SSH:

```sh
ssh <user>@<host> -p <port> -i ~/.ssh/texel
scp -P <port> -i ~/.ssh/texel train.py <user>@<host>:~/
```

For Jupyter, the user runs the `tunnel` command of the answer, with `-i`, and keeps it open, then
opens its `url`. Jupyter asks for a token, which the answer leaves out so that it stays out of
your context. Give the user this command, with the path of the skill folder, to run in their own
terminal:

```sh
node <skill folder>/scripts/texel.mjs instance <id> --jupyter-token
```

## 5. End it

Copy the results off first: the disk ends with the instance.

```sh
scp -P <port> -i ~/.ssh/texel -r <user>@<host>:~/out ./out
node scripts/texel.mjs end <id>
```

The answer gives `creditsSoFar`, what the rental took, and `freeTimeInCredits` when free GPU time
paid a part of it. What it paid ahead and did not run comes back to the wallet. Leaving SSH does not
end an instance; only `end` does.

## Notes

- `instances` lists the instances of the wallet: those that run, and those that ended in the last
  day with their `endReason`.
- 409 on `rent`: an instance runs already. End it, or use it.
- 402: the free GPU time and the credits do not pay for 10 minutes. The user buys credits on
  https://texel.run/billing.
- A GPU that is busy right now refuses the rent and charges nothing. Try another GPU, or
  `--min-vram`.
