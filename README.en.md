# dsh-classroom

**A shared whiteboard classroom for DeepSeek Harness (DSH), co-written by AI and the learner.**

[简体中文](README.md) · [English](README.en.md)

`dsh-classroom` is a community plugin for DeepSeek Harness (DSH). It puts a multi-page interactive classroom in DSH's right sidebar. After reading material in your workspace, the AI teaches through structured pages on the whiteboard. The learner predicts first, writes notes, answers on-page quizzes and drags live experiment controls. The AI can then read those choices and words and respond to them.

The classroom is not tied to one subject. The package ships with a complete interactive **DC motor** course and a four-mode live lab. The same authoring tools can build multi-page lessons on computer science, control, or any other topic from workspace material.

<p align="center">
  <img src="docs/lru-preview.webp" width="560" alt="dsh-classroom in DSH's right sidebar showing a two-page LRU page-replacement lesson with a stage bar, explanation, frame-state table, navigation buttons and a learner note box.">
</p>

<sub>The screenshot shows a sample LRU lesson generated through the generic authoring tools. It is not a mockup; it is a recorded run in DSH. The sample was created during acceptance testing and is not preloaded in a fresh install. A fresh library starts with the built-in DC motor course. The interface and injected teaching protocol are currently in Simplified Chinese.</sub>

## Why it is different from a Markdown handout

- **The AI teaches on the board, not only in chat.** Headings, formulas, bullets, steps, highlighted code, comparison cards, tables and callouts are rendered in the classroom. Chat is kept for short prompts, discussion and feedback.
- **Both sides write.** The learner's **你的粉笔** ("your chalk") box turns a prediction or question into a sticky note on the board. Rewriting the AI's board preserves those notes, and the AI receives their original wording when it reads the classroom.
- **Predict, then verify.** Quizzes are real controls with 2–4 options. Feedback and explanations appear after a choice; the AI can read what was chosen. It must not assume an answer before the learner submits one.
- **The learning atlas navigates back to the lesson.** Concepts are grouped by stage and updated from evidence (`seen`, `practiced`, `mastered`, `review`). Clicking a concept with a mapped page jumps straight back to it.
- **Any page is reachable again.** Back and Forward traverse the actual browsing history. Previous and Next follow teaching order. The page list and atlas provide direct jumps to earlier material.
- **Some concepts are worth touching.** The built-in motor course recomputes curves and numerical readouts as armature voltage, flux, series resistance, load torque or inertia change. The AI and learner discuss the same live state.
- **Progress is local to the workspace.** Courses, boards, notes, answers, evidence and navigation state live in `.dsh-classroom/studio.json` under the current workspace. They survive a new conversation or reopening the tab in that workspace.

## Installation

**Verified runtime:** DSH `0.4.0-rc.1`, running on its bundled Node 24. The manifest declares `engines.dsh: ^0.4.0-rc.1`. The Host provides `@deepseek-ai/dsh-tools`; there are no third-party runtime dependencies. Version `0.2.1` fixes the version-range incompatibility with DSH `0.4.0-rc.1`: the sidebar whiteboard, the saved library and all AI tools were reloaded and checked in that release. Version `0.2.0` targets `0.3.0-rc.3` and cannot be used directly on `0.4`.

> Upgrading: reinstall this directory in DSH. If the profile still records the old tarball, run `plugin_manager(action="remove_bundle", target="dsh-classroom")` and then `plugin_manager(action="install_bundle", target="<absolute path to this directory>")`; refresh the page and open **Start → 共学讲堂** in the right sidebar. Reinstalling the plugin never overwrites `.dsh-classroom/studio.json` in your workspace.

### From the GitHub repository

1. Clone this repository or download and extract the ZIP. The repository root is the package root containing `package.json`.
2. In DSH's plugin manager, install the local plugin directory and enable it. From a DSH conversation, the `plugin_manager` tool's `install_bundle` action can install the absolute repository path.
3. Open the right sidebar with `Ctrl + Alt + B`, then pick **共学讲堂** ("Classroom") on the Start page or under **更多工具** ("More tools").
4. On first activation DSH may reload or recompose plugins. If the entry has not appeared yet, open the right sidebar again. Host code changes require a reload or re-enable. Do not run another plugin that exposes the same tool names and route at the same time.

### From npm (after publication)

The package name is [`dsh-classroom`](https://www.npmjs.com/package/dsh-classroom). Once published, supply `dsh-classroom` as the bundle source in DSH's plugin manager. Maintainer steps are in [RELEASE.md](RELEASE.md).

## Quick start

1. Put your PDFs, lecture notes, code or other material in the current DSH workspace, or open a workspace that already contains it.
2. Ask in natural language, for example:

   > Read the material in this workspace and teach me with the classroom. Do not give the conclusion yet; ask me to predict first. Teach one idea per page.

   The AI is instructed to use the workspace material as its basis. It lists the library, reuses a fitting course or creates a new one, defines stages and concepts, writes one page at a time and adds a prediction question.
3. Work in the sidebar: read the page, write in **你的粉笔**, choose an answer, try an experiment, or ask a follow-up. The AI is instructed to call `classroom_read` first so it responds to your actual choice and wording.

Other useful prompts:

- "I did not understand that table. Re-teach it on the whiteboard with a smaller worked example."
- "Do not tell me the answer yet. I think armature current falls immediately when voltage drops; let us check the lab."
- "Take me back to the back-EMF page from the learning atlas."
- "Record the reason for my wrong answer on the map, then quiz me on a new context."

## What is inside the classroom?

### Multi-page whiteboard

The AI writes one main concept per page using typed blocks: `lead`, `formula`, `formulas`, `points`, `steps`, `callout`, `compare`, `note`, `code`, `table`. Formatting such as `**key idea**` and subscripted formula symbols is rendered; code blocks preserve indentation. Updating an older AI page preserves its quiz and the learner's notes.

### Learner notes

The composer at the bottom accepts up to 240 characters per note and 20 notes per page. Notes are stored separately from the AI board. Only the learner can add or erase their own notes. These are text notes, not freehand drawing, handwriting recognition or a general-purpose canvas.

### Quizzes

Each page can carry a 2–4 option prediction, causal-reasoning, error-finding or calculation question, with an optional hint, correct index and post-answer explanation. Before answering, no correct option is revealed. A question accepts one submission; afterwards the learner sees the selected option and feedback. The AI receives the question ID, selection, verdict and explanation. Re-asking the question clears the previous selection.

### Learning atlas and revisiting

The **学习地图** ("learning atlas") button opens:

- **我的书架** — the built-in course plus user-created courses in this workspace. Switch books without losing their current pages. Built-in courses cannot be deleted.
- **课堂页 · 随时回看** — a page list. The current and previously viewed pages are clickable jump targets.
- **Concept map** — grouped by stage. Concepts with a mapped page jump to that page and close the overlay. Evidence and notes appear with the concept.

The dark teal navigation strip has **后退 / 前进** (Back / Forward) for actual history and **上一页 / 下一页** (Previous / Next) for linear order. After going back, Forward returns; a new navigation truncates the forward branch. Clicking the current page title or directory also opens the learning atlas with its page list.

### Live DC-motor lab

The built-in **直流电机** course reorganizes the motor theory from three automatic-control practical-course lecture decks into six stages and fifteen checkable concepts. It shares the board, quizzes, notes, atlas and history with generic courses, and adds four computed modes:

| Mode | Controls | What updates |
|---|---|---|
| Motor cutaway | Armature voltage, flux, series resistance, load torque, polarity | Pole, armature and commutator/brush illustration; speed, current and torque; motoring and braking directions |
| Steady-state curves | `U`, `Φ`, series `R_add`, load torque; rated, reduced-voltage, weak-field and series-resistance presets | `n–T` mechanical characteristic against the rated reference, ideal no-load speed, operating point, speed drop, current, efficiency |
| Dynamic response | Step voltage, inertia, load torque | `τm = Ra J / (Ke Kt)`, `τe = La / Ra`, second-order speed and armature-current step responses |
| Selection check | Periodic load/timing/speed inputs and candidate rated/maximum torque | Acceleration, constant-speed and braking torque; peak and RMS torque; thermal, peak-overload and speed checks with pass/fail reasons |

<p align="center">
  <img src="docs/motor-preview.webp" width="560" alt="The built-in DC motor course in the right sidebar: an AI-written page about field weakening, a mechanical-characteristic curve below and the learner's chalk box.">
</p>

Example at the rated point: `U_N = 220 V`, `I_N = 41.4 A`, `Ra = 0.4 Ω`, `Ce Φ_N = 0.136`, about `1500 r/min`. With the same load, stepping voltage to `110 V` gives about `687 r/min`; reducing flux to `0.9 Φ_N` at rated voltage raises both ideal no-load speed and speed drop, giving about `1647 r/min`; adding `1.65 Ω` in series gives about `994 r/min`. The live model computes these values. Formulas and parameters are in `lib/engine.js`.

**Only the DC motor course has this real-time lab.** Generic courses do not get an automatically generated simulator for their subject. They use structured text, formulas, code, tables and steps for paper-and-pencil reasoning; the AI must not claim a motor experiment is running in another course.

## The ten model tools

While enabled, the plugin contributes the tools below and injects a teaching protocol into conversations: read workspace material first, teach on the board, ask the learner to predict, read their wording or selection before responding.

| Tool | Purpose |
|---|---|
| `classroom_course` | `list` the workspace library; `create` and switch to a new editable course (`title`, optional `subtitle`, `sources` actually read); `select` a course; `delete` an editable course. Built-in `dc-motor` cannot be deleted. |
| `lesson_outline` | `set` stages and concepts for the current editable course (1–8 stages, 1–40 concepts; 2–6 stages and 3–12 checkable concepts recommended); `link` a concept to a page. |
| `lesson_page` | `add` a new page and navigate to it; `update` + `pageId` revise an existing page while keeping its quiz. Up to 12 blocks per page; 3–5 blocks around one main concept are recommended. |
| `classroom_quiz` | Add a 2–4 option prediction/causal/error-finding/calculation question with optional `hint`, `correctIndex`, `explanation`. Re-asking clears the old answer. |
| `classroom_read` | Authoritative snapshot: current course/page, full board, question with learner selection/verdict/explanation, note wording, progress evidence, page list, recent actions and library. |
| `classroom_progress` | `mark` with `seen`, `practiced`, `mastered` or `review`; `reset` to clear evidence for one concept or all. |
| `motor_lab` | Built-in motor course only: `read`; `set` changes one or more parameters in `motor`, `curve`, `scope` or `select` mode. |
| `motor_whiteboard` | Legacy motor-course authoring: `show` appends a revisitable motor page; `clear` empties only the current board. |
| `motor_quiz` | Compatibility alias for `classroom_quiz` on the current course. |
| `motor_progress` | Compatibility alias for `classroom_progress` on the current course. |

All tools run in the same Host plugin. There is no external MCP server and the plugin does not call another model. Whether and when tools are used is up to the AI in the conversation. The plugin validates structure and state transitions; it does not verify the academic correctness of generated explanations.

## Data, permissions and privacy

- **Writes stay local.** Teaching state is saved to `<workspace>/.dsh-classroom/studio.json`. `~/.dsh/classroom/last-workspace.txt` stores only the most recently opened workspace's absolute path to speed up reload recovery.
- **No telemetry or external service.** The plugin has no account system, analytics, cloud sync, CDN requests or outbound network calls. UI assets are served by the local Host and its same-origin API is registered with DSH authentication.
- **The model can see classroom content.** When AI calls `classroom_read` or `motor_lab` with `action="read"`, the current board, and potentially your notes and selections, become a tool result in the model context. Your configured DSH model provider processes that context. This is part of the teaching loop, not an offline product.
- **Enabling affects every conversation in the profile.** The protocol and tools are visible to all conversations until the plugin is disabled. Disabling removes the injected protocol, tools and sidebar entry, but leaves the saved files.
- **Deleting state.** With DSH closed or on another workspace, remove that workspace's `.dsh-classroom` directory. "Reset" inside the atlas only resets the classroom library; it never deletes your original study material.

See [PRIVACY.md](PRIVACY.md) for details. Chinese is the current UI and classroom language; metadata has English and Simplified Chinese variants.

## Boundaries and known limitations

`0.2.1` is the verified compatibility release for DSH 0.4 (same features as `0.2.0` plus the updated runtime declaration), not a general-purpose AI teacher or a complete LMS. In particular it does **not** provide:

- automatic compilation of arbitrary PDFs into a course: AI reads and organizes the material; the plugin supplies authoring tools and the classroom;
- live simulators for subjects other than the built-in DC motor course;
- freehand drawing, handwriting recognition, shape dragging, real-time multi-user collaboration, cloud sync or multi-writer conflict merging;
- accounts, a cross-workspace cloud library, automatic spaced-repetition scheduling, a separate mistake notebook or a background agent that starts new conversations;
- deleting arbitrary pages, drag sorting or undoing AI edits; AI can revise its own pages, but the current UI does not let a learner hand-edit the AI board;
- guarantees for very large courses or heavy concurrent edits from many tabs. State is a local JSON file with schema hydration and corrupt-file fallback, not a database.

The project prioritizes shared attention and evidence the AI can revisit. Teaching quality still depends on the source material, the model following the protocol, and the learner engaging with predictions and explanations.

## Repository layout

```text
dsh-classroom/
├─ index.js                  Host entry: tools, protocol, same-origin HTTP routes, workspace persistence
├─ client.js                 DSH web client entry: right-sidebar tab and guide entry
├─ cordis.patch.yml          Bundle patch inserting the classroom row
├─ lib/
│  ├─ engine.js              DC motor model: cutaway, steady-state, dynamics, selection
│  ├─ classroom.js           Built-in motor board, quiz, notes, progress and transitions
│  └─ studio.js              Multi-course library, pages, outline, history, evidence, hydration
├─ web/
│  ├─ index.html / style.css / app.js   Self-contained sidebar UI, no external CDN
│  ├─ engine.js              Browser copy of the motor model, byte-identical to lib/engine.js
│  └─ icon.svg
├─ locale/{en,zh}.json       Plugin manager title, description and localized detail path
├─ docs/                     Detail documents and actual-run screenshots
├─ test/                     node:test suites for models, classroom, library and publishing metadata
├─ .github/workflows/ci.yml  CI on Node 22 and 24
├─ README.md / README.en.md / RELEASE.md / CONTRIBUTING.md
└─ LICENSE / SECURITY.md / PRIVACY.md / CHANGELOG.md
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Publisher checklist: [RELEASE.md](RELEASE.md).

## Development and tests

Requires Node.js 22 or newer. Tests use only built-in modules.

```bash
npm test
npm run check:pack
```

The tests cover motor calculations and all four experiment modes, quizzes and learner notes, evidence state, multi-page editing and history, save/restore and publishing metadata. Passing tests establish deterministic rules and calculations, not teaching effectiveness or rendered UI quality.

Issues and pull requests are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Acknowledgements and licence

The built-in motor course reorganizes standard electrical-machines teaching concepts; this repository does not redistribute the copyrighted source slides. The icon is original SVG. Screenshots show this plugin running in DSH. The LRU lesson is an original demo written to exercise the generic authoring tools.

Source and original documentation are released under the [MIT License](LICENSE). DeepSeek Harness and its marks belong to their respective owners. This is a community project, not an official DeepSeek release.
