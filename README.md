<img src="branding/viva-icon.png" width="96" alt="Viva icon" />

# Viva

Practise with questions in the format of your exam. Your AI writes them from your lecture summaries and past exams; the app asks them, checks your answers and brings the weak ones back until the exam.

For Mac, Windows and Android, with sync over your own Wi-Fi. No account, no cloud.

## Install

Get the files from the [latest release](https://github.com/thatBiologyStudent/viva/releases/latest).

- **Mac** (Apple silicon): open the `.dmg` and drag Viva to Applications. It has no paid Apple certificate, so macOS blocks the first start. Open it once, then go to System Settings, Privacy & Security, "Open Anyway".
- **Android**: open the `.apk` on the phone and allow the installation. [Obtainium](https://github.com/ImranR98/Obtainium) can keep it up to date from this page.
- **Windows**: run the `-setup.exe`, once a release has one.

## How it works

1. **Give your AI the skill.** In the app: Settings, "Save viva-deck.skill". Install it in Claude, or any tool that reads Claude skills. If the tool wants a `.zip`, rename the file.
2. **Ask for questions**, for example: "Write a question file for the lecture of 3 November from this summary. The past exams are attached." You get one `.viva` file per lecture. A whole past exam can be a file of its own: "Make a Viva file of this past exam".
3. **Add questions**: choose the files, or drop them on the window. They are grouped by subject. If a file has errors, "Copy problems for the AI" gives you a text to paste back.

Importing a corrected file again updates its questions and keeps your progress.

You can also write questions yourself, without an AI: "New question" in any lecture or past exam, or "Add questions", "Write my own" to start a new one. Pictures can come from your computer or phone. Importing a file again never removes questions you wrote.

## Questions and scoring

| Type | Checked by |
|---|---|
| Multiple choice, one or several right | the app |
| Fill in the gaps, with or without a word bank | the app |
| Label an image: type names, pick them, or click the spot | the app |
| Short answer with a definitive answer: a term, a number, a list | the app |
| Short or long answer in your own words | an AI, or you with a checklist |

An AI is never asked about anything with a definitive answer. Capitals, accents and umlaut spellings do not matter. For a near miss the app asks whether it was a typo.

Written answers are marked point by point. You can change every mark. Who grades is set in Settings:

- **Mistral Vibe** on a computer where `vibe-acp` is installed and signed in
- **An AI provider**: Mistral, Claude, LiteRouter, OpenRouter, Ollama, LM Studio or anything OpenAI-compatible. The app loads its list of models
- **You**, with the list of key points

Answers given offline or on the phone can be graded later.

## Practice and mock exams

A question below 75 % comes back in the same session. Across days, the FSRS algorithm plans the reviews. Set the exam date of a subject and reviews are fitted in before it, important questions first.

A mock exam is timed and has the format of the real one. It draws from everything in the subject, past exams included. A past exam file can also be taken as it was, in full. Both count towards your reviews.

## Sync

1. On the main computer: Settings, Sync, "This is the main device", then "Add a device".
2. On the other device: Settings, Sync, "Connect to the main device", and enter the code.

Both must be on the same network with the app open on the main device. Answers from all devices are merged. If the same question was edited on two devices, the newer edit wins.

## Building

| For | On | Command |
|---|---|---|
| Mac | Mac | `scripts/build-mac.command` |
| Android | Mac | `scripts/build-android.command` |
| Windows and Android | Windows | `powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1` |

Results are in `release/`. What each script needs is listed at its top. The Android script for the Mac downloads its tools into `~/.viva-android` (about 4 GB, can be deleted afterwards, or use `--clean`). The Android signing key (`viva.keystore`, `password.txt`) belongs in `~/.viva-signing` (`%USERPROFILE%\.viva-signing` on Windows), the same one on every computer. Back it up. If you build your own version, make your own keys.

## Updates

On Mac and Windows the app looks for a new release at every start and every six hours, fetches it in the background and shows "Restart now" when it is ready. It never restarts by itself, and says nothing during practice or an exam. On Android it only says that there is a new version.

Updates are only accepted when signed with the key in `~/.viva-signing/updater.key` (`%USERPROFILE%\.viva-signing\updater.key` on Windows). It is not in this repository. The same file is needed on both computers. **Back it up: without it, installed copies can never be updated again.**

For a release: raise `version` in `src-tauri/tauri.conf.json`, run the build scripts, put all files in one `release/` folder, run `python3 scripts/update-manifest.py`, and upload everything in `release/` for that version to a GitHub release with the tag `v<version>`. The repository has to be public for the app to see it.

For development: `bun install`, `bun run dev`, `bun run test`, `bun run lint`.

- `src/format`: the file format and its validator. `skill/viva-deck/references/format.md` describes it.
- `skill/viva-deck`: the skill. `bun run skill` packs it.
- `scripts/build-icons.py`: draws the logo and makes all icons from it.
- `src/services`: scoring, schedule, grading, exam and sync, without interface code.

## License

GPL-3.0-or-later. The sync code comes from Mezzanine.
