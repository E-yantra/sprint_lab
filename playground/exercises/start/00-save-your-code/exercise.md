---
title: "Start here: save your code with Git & GitHub"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/showcase/scene.xml
  aruco_4.png: ../../../robots/spark/arenas/showcase/aruco_4.png
controls:
  units: rad
camera:
  position: [0.2, -0.24, 0.18]
  target: [0.0, 0.0, 0.035]
grid: false
---
## Why this page comes first

Your code is the most valuable thing you make in eLSI-Sprint-2. This page shows you how to keep
it **safe**, **shared with your teammates**, and **in versions** you can go back to, using **Git**
and **GitHub**. It is also how you **submit** your tasks.

Never used Git before? That is completely fine: most students start here. You do **not** need to
install anything: the portal has its own **GIT** terminal. Follow the steps **in order, once**.
The set-up takes about **20 minutes**; after that, saving a version takes **about 1 minute a
day**. If a step does not work, read it again slowly, then ask your teammates or the organisers:
everyone gets stuck on something the first time.

The tasks (**Task 1**: 1A, 1B; **Task 2**: 2A, 2B) appear in the portal's list as they open.
There is nothing to accept or register for here: just open a task and start coding.

> **You will need a GitHub personal access token.** It is the key the portal uses to talk to your
> team's repository, and you make it yourself on GitHub in **section 4** (about 3 minutes, with a
> direct link). Do sections 3 and 4 before you try `git login`.

What you will do on this page:

| Step | What | Who | How often |
|---|---|---|---|
| 1 | Understand where the portal keeps your code | everyone | read once |
| 2 | Learn the five words of Git | everyone | read once |
| 3 | Make a GitHub account and accept the invitation to your team's repository | each member | once |
| 4 | Make a **personal access token** (your key for the portal) | each member | once |
| 5 | **Link a folder** and **clone** your repository in the **GIT** tab | each member, on each computer | once |
| 6 | Commit and push | everyone | every day |
| 7 | Go back to an earlier version | anyone | when needed |
| 8 | Work together without overwriting each other | the team | every day |
| 9 | **Submit a task** with a special commit message | the team | when you want a score |

## 1. Where the portal keeps your code

### 1.1 The browser saves it for you, automatically

The portal **saves your code in this browser automatically** as you type, **separately for every
task**: Task 1A, 1B, 2A and 2B each have their own `main.ino`. When you open a task again, its
code comes back. The **MY CODE** section in the Explorer (on the left) tells you when it last saved.

### 1.2 Why that is not enough

Browser storage is **not safe on its own**:

| Problem | What it means for you |
|---|---|
| It lives in **one browser on one computer** | Your teammates do not have it. A lab PC, another browser or a new laptop starts empty. |
| It can be **cleared** | "Clear browsing data", private windows and some cleanup tools **delete it**, with no undo. |
| It keeps **only the latest version** | If you break code that worked an hour ago, the working version is gone. |

So you also keep your code **in a folder on your computer**, and Git keeps **every version** of
that folder, online on GitHub.

### 1.3 Link a folder: the portal writes your code to your computer

In **MY CODE**, click **Link a folder** and choose a folder on your computer. From then on, **every
save** in the portal is **also written into that folder**, as `e-yugma/<task>/<part>/main.ino`,
for example `e-yugma/task1/1a-figure-eight/main.ino`.

| MY CODE control | What it does |
|---|---|
| **Link a folder** | Choose the folder. Every save also goes there, as `e-yugma/<task>/<part>/main.ino`. |
| **Load changes** | Brings the files of the task you have open **from the folder into the editor**, if that version is **committed** in Git (see below). |
| **Reconnect folder** | Appears when the browser needs your permission again (for example after a restart): click it and allow. |
| **Unlink** | Stops writing to the folder. The files already there stay. |
| **GitHub repo** box | Paste your team repository's address (section 5.3): the portal shows an **Open on GitHub** link, one click away. |

> **Use Chrome or Edge for the portal.** Linking a folder needs a browser feature that only
> Chrome and Edge (and other Chromium-based browsers) have. **Firefox and Safari cannot link a
> folder**, so your code would stay only in the browser, and the GIT tab cannot work.

### 1.4 The GIT tab: Git inside the portal

At the bottom of the portal, next to **BUILD OUTPUT**, there is a **GIT** tab. It is a small
terminal that runs Git **on the folder you linked**. You type the same `git` commands as
everyone else in the world, and you need **no Git installation** on Windows, macOS or Linux.

So the portal writes your code into the linked folder, and the GIT tab takes snapshots of that
same folder: everything stays in **one folder**.

### 1.5 Load changes loads committed code only

When Git changes a file in the folder (after `git pull` or `git restore`), the editor **picks up
the new version by itself**. You can also click **Load changes** in MY CODE.

On the graded tasks (1A, 1B, 2A, 2B), the editor only loads a file from the folder if **that exact
version is committed** in the folder's Git repository. Versions that came from `git pull`,
`git restore` or `git checkout` are committed, so they load. A file changed outside the portal
and **not** committed is refused: write your code in the portal's editor. (Pasting text from
outside the editor is also turned off on the graded tasks; copying and pasting inside the editor
still works.)

## 2. Git and GitHub in five words

| Word | Meaning |
|---|---|
| **Git** | A program that takes **snapshots** of a folder. The portal's GIT tab runs it for you. |
| **commit** | One snapshot, with a message: "the code as it was at 14:05: *Task 1A: loops now 50 cm*". |
| **repository** ("repo") | The folder together with all its snapshots (its **history**). |
| **GitHub** | A website that keeps a copy of your repository online, shared with your team. |
| **push / pull** | **push** sends your new commits to GitHub; **pull** brings your teammates' commits to you. |

Because you can look at any old commit, compare it with today's code, or bring it back,
**trying something risky costs nothing**. Your history is also a record of your own work, step by
step, which helps if your code is ever questioned.

## 3. GitHub account and your team's repository (each member, once)

### 3.1 Create a GitHub account

Go to <https://github.com> and **sign up** (free). **Every team member needs their own account.**
**Important:** GitHub only lets you accept e-Yantra's invitation if the e-mail address you
registered with e-Yantra is a **verified** e-mail on your GitHub account. Sign up with that
address, or add it to an existing account (*Settings → Emails → Add email address*, then click
the link GitHub sends you to verify it).

### 3.2 Accept the invitation

You do **not** create the repository yourself. e-Yantra creates **one private repository per
team** in its GitHub organisation **eYantra-classroom**, named

```text
es2_<team_id>          for example  es2_1234
```

Only **your team** and **the organisers** can see it; other teams cannot. On this page, replace
`1234` and `<team_id>` with your own team ID.

1. **Find the invitation.** e-Yantra invites **every team member by e-mail**, at the address you
   registered with. Look for an e-mail from GitHub saying that you have been invited to join the
   `eYantra-classroom` organisation (check your spam folder too).
2. **Accept it.** Click the button in the e-mail, **or** open
   `https://github.com/orgs/eYantra-classroom/invitation` in your browser. Sign in with **your
   GitHub account** (the one with your registration e-mail verified on it, section 3.1) and click
   **Join**.
3. **Open your repository.** Go to `https://github.com/eYantra-classroom/es2_<team_id>`. If you
   see "404", you are either signed in with another account or have not accepted yet.

> Invitations **expire after 7 days**. If yours has expired, or you never received it, ask the
> organisers to send it again (tell them your team ID and the e-mail you registered with).
> Until then, keep coding: the portal saves your code in the browser.

### 3.3 What is in the repository

```text
es2_1234/
├── README.md               what is where, and the daily commands
├── .gitignore              files Git should never save (system junk)
├── notes/
│   └── tuning-log.md       write down what you tried (PID gains, timings) and how it went
└── e-yugma/                your code, in the same layout the portal writes
    ├── task1/
    │   ├── 1a-figure-eight/main.ino
    │   └── 1b-line-sensors/main.ino
    └── task2/
        ├── 2a-line-following/main.ino
        └── 2b-obstacles/main.ino
```

The `e-yugma` folder has exactly the layout the portal writes when you link a folder. That is
on purpose: clone the repository into the linked folder, and every save lands on the right file.

## 4. Make a personal access token (each member, once)

The repository is private, so the portal must prove to GitHub that it is you. It does this with a
**personal access token**: a long secret text that works like a password, but only for your team's
repository. **Each team member makes their own.**

**Shortcut:** sign in to GitHub, then open
<https://github.com/settings/personal-access-tokens/new> and go straight to step 4. Or follow
steps 1 to 3:

1. On <https://github.com>, click **your profile picture** (top right) → **Settings**.
2. In the menu on the left, at the very bottom: **Developer settings**.
3. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
4. Fill in the form:

   | Field | What to choose |
   |---|---|
   | **Token name** | e.g. `e-yugma portal` |
   | **Expiration** | a date **after 31 January 2027** |
   | **Resource owner** | **eYantra-classroom** (**not** your own account) |
   | **Repository access** | **Only select repositories** → choose `es2_<team_id>` |
   | **Permissions** | **Repository permissions** → **Contents** → **Read and write** |

   GitHub adds **Metadata: Read-only** by itself. Leave everything else as it is.
5. Click **Generate token**, then **copy the token** (it starts with `github_pat_`). GitHub shows
   it **only once**: keep the page open until you have used it in section 5.2.

> If the token shows **pending**, the organisation must approve it first. Wait until an organiser
> has approved it, then continue.

**Keep your token secret**, like a password: do not send it to anyone, not even a teammate, and
never put it in a file in the repository. If you lose it, delete it on the same GitHub page and
generate a new one.

## 5. Link a folder and clone your repository (each member, on each computer, once)

**Cloning** makes a copy of the repository, with all its history, in a folder on your computer.
You do it in the portal's **GIT** tab.

### 5.1 Link a new, empty folder

1. Open the portal in **Chrome or Edge**.
2. Make a **new, empty folder** on your computer, e.g. `es2_1234` in *Documents*.
3. In the Explorer on the left, open **MY CODE**, click **Link a folder** and choose that new
   folder.
4. When the browser asks whether the portal may **view and edit files**, click **Edit files** /
   **Allow**.

### 5.2 Sign in and clone, in the GIT tab

Open the **GIT** tab at the bottom (next to **BUILD OUTPUT**) and type these commands, one at a
time, pressing Enter after each.

1. **Sign in** with your token:

   ```bash
   git login
   ```

   Paste your token when it asks for it. The token is stored **only in this browser**; on a
   shared computer, run `git logout` when you finish to remove it.
2. **Clone** your repository (use your team ID):

   ```bash
   git clone https://github.com/eYantra-classroom/es2_1234
   ```

   This clones **into the linked folder itself**: the folder now contains `README.md`, `notes`
   and `e-yugma`.
3. **Tell Git who you are.** Every commit records who made it. Use **your own name** and the
   **e-mail of your GitHub account** (keep the quotes):

   ```bash
   git config user.name "Your Name"
   git config user.email "you@example.com"
   ```

4. **Check:**

   ```bash
   git status
   ```

   `On branch main … nothing to commit, working tree clean` means everything is right.

### 5.3 Add the GitHub link

Paste your repository's address, `https://github.com/eYantra-classroom/es2_<team_id>`, into the
**GitHub repo** box in MY CODE. The portal shows an **Open on GitHub** link, so your repository is
always one click away.

> **Optional:** the linked folder is an ordinary Git repository on your computer. If you already
> use **VS Code** or **GitHub Desktop**, they can open the same folder and see the same history.
> You do not need them for anything on this page.

## 6. Every day: portal → folder → commit → GitHub

All the commands below are typed in the portal's **GIT** tab.

1. **Start of a session:** get your teammates' work:

   ```bash
   git pull
   ```

   If it brought changes to a task you are working on, the editor shows the new version by itself
   (or click **Load changes**).
2. **Work in the portal** as usual. Every save is written to your linked folder by itself. (If MY
   CODE shows **Reconnect folder**, click it and allow, or your saves stay only in the browser.)
3. **When something works** (or **before** you try something risky), save a version:

   ```bash
   git status                       # what changed since the last commit
   git add -A                       # take all the changes
   git commit -m "Task 1A: loops 50 cm, end within 10 cm"
   git push                         # send it to GitHub
   ```

   `git add -A` and `git commit -m "…"` can be done in one step: `git commit -am "…"`. To take
   just one file, give its path: `git add e-yugma/task1/1a-figure-eight/main.ino`.
4. **Check on GitHub:** click **Open on GitHub** in MY CODE. Your commit message is shown next to
   the files you changed.

**Good commit messages** say what changed and why, so you can find versions later:

| Useful | Not useful |
|---|---|
| `Task 2A: Kd 300 -> 400, less wobble on the S-bend` | `update` |
| `Task 1B: calibrate sensors for 2 s at start` | `changes` |
| `Task 2B: stop 8 cm before obstacles (was 5)` | `final final 2` |

**How often?** Every time you have something that works better than before, and at least at the
end of every session. Commits are free; lost work is not.

## 7. Going back to an earlier version

First list your history, newest first:

```bash
git log --oneline
```

```text
9f2c1e4 Task 2A: Kd 300 -> 400, less wobble on the S-bend
51ab0d7 Task 2A: first full lap to the END box
c0ffee1 Starter repository for eLSI-Sprint-2
```

The code on the left (`51ab0d7`) is the **commit ID**: you use it to name a version.

| You want to… | Command |
|---|---|
| **see** what changed since the last commit | `git diff` |
| **bring back** an old version of one file | `git restore --source 51ab0d7 e-yugma/task2/2a-line-following/main.ino` |
| **find** your submissions | `git log --oneline --grep submission_` |

After bringing a version back:

1. The editor shows it by itself (or click **Load changes** in MY CODE): it comes from a commit,
   so it loads.
2. Commit it, so the team has it too:

   ```bash
   git commit -am "Back to 51ab0d7: Kd 300 was better"
   git push
   ```

## 8. Working as a team

| When | Do |
|---|---|
| **Before you start** | `git pull` to get your teammates' latest commits. |
| **When you finish** | `git add -A`, `git commit -m "…"`, `git push` (section 6). |
| **Planning** | Agree **who works on which task**. Two people editing the same `main.ino` at the same time makes your changes collide. |

**If `git push` is rejected** because a teammate pushed before you: that is normal. Run
`git pull`, then `git push` again.

**If `git pull` reports a conflict**, you and a teammate changed the same lines of the same file.
Stop, and ask the organisers for help before you change anything else. The best cure is
prevention: one person per task at a time, and `git pull` before you start.

## 9. Submitting a task

You submit **only your code**, and you submit it **with Git**. Each task is graded from its own
file in your repository:

| Task | File | Commit message starts with |
|---|---|---|
| 1A | `e-yugma/task1/1a-figure-eight/main.ino` | `submission_task1a` |
| 1B | `e-yugma/task1/1b-line-sensors/main.ino` | `submission_task1b` |
| 2A | `e-yugma/task2/2a-line-following/main.ino` | `submission_task2a` |
| 2B | `e-yugma/task2/2b-obstacles/main.ino` | `submission_task2b` |

### 9.1 Submit

Save the task in the portal (it is written to the linked folder), then in the **GIT** tab make a
commit whose message's **first line starts with** the word from the table, and push:

```bash
git commit -am "submission_task2a"
git push
```

You may add words after it: `git commit -am "submission_task2a faster corners"`. Any branch
counts. **Only commits with such a message are graded**; your ordinary commits are not, so keep
committing as often as you like.

### 9.2 Where the score appears

e-Yantra's server compiles that commit's `main.ino` for that task, runs it in **the same
simulator, from the same start**, and grades it with the rules on the task's page. Within a few
minutes the score appears **on the commit in GitHub**:

- a **status** next to the commit, for example **Task 2A: 87/100**, with a green tick or a red
  cross (click **Open on GitHub** in MY CODE, then the commit);
- a **comment** on the commit with the details.

GitHub also sends it to you by e-mail.

### 9.3 The rules

| | |
|---|---|
| **How often** | As often as you like, to improve: up to **10 graded submissions per task per day**, per team. |
| **Same code again** | A commit with exactly the same code as an earlier submission gets the same score again, without a new run. The simulator is deterministic: same code, same run, same score. |
| **Each commit once** | Every submission commit (named by its commit ID) is a separate submission, even with the same message. Pushing the same commit again does not count twice. |
| **Submission time** | When GitHub received your push, not the date written in the commit. |
| **Deadlines** | Task 1 (1A, 1B): **21 December 2026**. Task 2 (2A, 2B): **30 December 2026**. |
| **Late** | Submissions after the deadline are still graded, with a flat **20 % penalty** (score × 0.8). |
| **Your mark** | For each task, your team's **highest** score, after any penalty, over all its submissions. |

### 9.4 Good to know

- The simulation runs on **simulated time**, so a slow laptop does not change the result. The
  server's run is the one that counts.
- Tune in **Chrome or Edge**: the server uses the same engine. Other browsers can differ in tiny
  rounding.
- Use `millis()` or `micros()` for timing, not `time()` or `clock()`.

## 10. Cheat sheet

All of these work in the portal's **GIT** tab:

| Command | Meaning |
|---|---|
| `git login` / `git logout` | Store your token in this browser / remove it |
| `git clone https://github.com/eYantra-classroom/es2_<team_id>` | Copy your repository into the linked folder (once) |
| `git config user.name "…"`, `git config user.email "…"` | Tell Git who you are (once) |
| `git status` | What changed since the last commit |
| `git add -A` (or a file path) | Take changes into the next commit |
| `git commit -m "message"` | Save a version (a snapshot) with a message; `-am` also takes all changes |
| `git push` | Send your commits to GitHub |
| `git pull` | Get your teammates' commits from GitHub |
| `git log --oneline` | List the versions |
| `git diff` | Show what changed, line by line |
| `git restore --source <commit> <file>` | Bring back an old version of a file |
| `git branch` | Show the branches (you work on `main`) |
| `git remote -v` | Show the GitHub address the folder is connected to |
| `git help` | List the commands |
| `git commit -am "submission_task1a"` | Submit Task 1A (then `git push`); see section 9 |

And in MY CODE: **Link a folder** once (a new, empty folder, then clone into it). After `git pull`
or `git restore`, the editor loads the new committed version (or click **Load changes**).

## Rules

- Your team's repository is **private**: only your team and the organisers see it. Do not copy
  your code to a public repository, and do not add other people to it.
- Do not share your code with other teams. All submissions are checked for plagiarism.
- Keep your personal access token secret. Never put it in a file in the repository.

## Sources

- Git documentation: [Recording Changes to the Repository](https://git-scm.com/book/en/v2/Git-Basics-Recording-Changes-to-the-Repository),
  [Undoing Things](https://git-scm.com/book/en/v2/Git-Basics-Undoing-Things),
  [git-restore](https://git-scm.com/docs/git-restore)
- GitHub Docs: [Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens),
  [Accepting an invitation to join an organization](https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-your-membership-in-organizations/accepting-an-invitation-to-join-an-organization)
