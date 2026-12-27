---
name: viva-deck
description: Turn a lecture summary and past exams into a .viva question file for the Viva exam practice app (multiple choice, fill in the gaps, short and long answers, labelling images). Use when the user asks for mock exam questions, practice questions, a question deck or a .viva file, or wants to revise one, or wants a whole past exam in the app.
---

# Writing Viva decks

A `.viva` file holds the practice questions for **one lecture**, or **one whole past exam**. It is a zip with `deck.json` and an `images/` folder. The user imports it into the Viva app, which asks the questions, scores them and repeats the weak ones.

Read `references/format.md` before writing `deck.json`. `example/` is a complete deck that uses every question type.

## Workflow

1. **Collect the material.** You need the summary (or slides) and, if there are any, past exams. If the subject name or lecture date is not clear, ask. Use the subject name exactly as in the user's earlier decks, since the app groups files by it.
2. **Read the past exams first.** Note which question types appear, how many, their points, the time allowed, how questions are phrased, and which topics keep coming back. Questions should look like the real exam. If the format is clear, add it as `exam_profile`.
3. **Read the whole summary** and list its topics with an importance for each (see below).
4. **Write the questions**, following the rules below.
5. **Check coverage.** Every section of the summary should have at least one question, unless it is trivial. Important topics get several, asked in different ways.
6. **Validate, check images, pack:**
   ```
   python3 scripts/viva.py validate <folder>
   python3 scripts/viva.py preview <folder>     # image questions only
   python3 scripts/viva.py pack <folder> -o "<Subject> <date>.viva"
   ```
   `<folder>` contains `deck.json` and `images/`. On Windows the command may be `python`. Fix every error, and the warnings too where you can.
7. **Report briefly**: number of questions per type, a table of topics with importance and question count, and anything you left out or were unsure about.

Make **one file per lecture date**. If the material covers several lectures, make several files. If one summary has no dates, ask how to split it.

## Importance (1 to 5)

This is an estimate of how likely the exam is to ask about it. Combine:

- **Space**: concepts the summary explains at length matter more than ones it mentions once.
- **Past exams**: a topic that came up before counts strongly, and more so if it came up repeatedly.
- **Emphasis**: "important", "know this", bold text, definitions, repeated explanations.

| Value | Meaning |
|---|---|
| 5 | Came up in several past exams, or is a central concept explained at length |
| 4 | Came up once, or is a main concept of the lecture |
| 3 | Explained properly, but not central |
| 2 | Mentioned briefly |
| 1 | Side detail |

Use the whole range. If most questions are 4 or 5, the value is useless. Give the evidence in `importance_reason`, e.g. "Exams 2023 and 2024; two pages in the summary".

## Choosing the question type

Follow the past exams. Without any, mix the types.

**Whenever an answer is definitive, use a form the app can check by itself:** `multiple_choice`, `fill_gaps`, `image_label`, or `short_answer` with `accepted`, `numeric` or `list`. Use `key_points` (graded by an AI or by the user) only when the answer has to be explained in the student's own words.

- A term, name or abbreviation → `accepted`
- A number or calculation → `numeric` with a sensible tolerance
- "Name three..." → `list`
- "Explain", "compare", "why" → `key_points`

## Rules for good questions

- **Only facts from the material.** If something in it looks wrong, tell the user; do not silently correct it. Do not add facts from memory.
- **Write in the language of the material**, and use its terminology.
- **Each question stands alone.** Never write "as shown in the summary".
- **Wrong options must be plausible**: common mix-ups, related terms, similar length. The correct one must not stand out. Vary which position is correct. Give a `why` for every option.
- **Accepted answers**: list every form a corrector would accept: synonyms, abbreviations, singular and plural, the English term if it is in use. The app already ignores capitals, accents, hyphens and spaces.
- **Do not give the answer away** in the prompt, in another gap, or in a printed image label.
- **Key points**: one checkable statement each, 2 to 6 per question. They should add up to what the model answer says.
- **Explanation**: say why the answer is right in one to three sentences. It is shown after answering and is where the learning happens.
- **Past exam questions**: mark them with `"source": {"kind": "past_exam", "ref": "Exam 2024, question 3"}`. Mark questions you wrote from the summary as `summary`, even if they imitate the exam.
- Aim for 15 to 40 questions per lecture. Quality before quantity.

## A past exam as its own file

When the user wants a past exam itself in the app, make one file per exam with `"kind": "past_exam"`. The app lists it under "Past exams" instead of "Lectures", and the user can take it in full against the clock.

- Keep **every question, in the original order**, with its original wording and points. Do not add any. If a question cannot be asked in the app (a drawing, for example), use the closest type and tell the user, or leave it out and say so.
- `title` is the name of the exam ("Exam winter 2024"), `lecture_date` the day it was held. Leave the date out if it is unknown. Put the time allowed into `exam_profile`.
- **Topics are optional.** An exam mixes them, so do not split it up. Set `topic` only where the lecture is obvious, with exactly the wording of the lecture files; otherwise leave the field out.
- Take answers from the official solution, or else from the user's material. If neither has the answer, ask the user, and never present your own answer as the official one.
- The importance rules above apply here too: a question that came up in several exams gets a 5.
- If a past exam has its own file, do not copy its questions into the lecture files as well. Use it there only as evidence for what is likely.

## Images

- Save images as PNG, JPEG or WebP in `images/`. Use figures from the user's material; do not draw replacements.
- Positions are **fractions of the image size**: `x: 0` is the left edge, `x: 1` the right edge, `y: 0` the top.
- **Cover printed labels with `masks`**, otherwise the picture gives the answer away. Cover the text, not the structure or its pointer line.
- Put each marker **on the structure**, or at the end of its pointer line.
- Look at the figure, estimate positions, then run `preview` and **open the resulting pictures**. It draws the markers, clickable areas and masks. Correct the numbers and repeat until they fit. If you cannot view images, say so, so that the user checks them in the app's editor.

## Revising a deck

Keep the deck `id` and the `id` of every question that still asks the same thing. The app then updates the deck and keeps the user's progress. Give new questions new ids, and never reuse the id of a removed one.

The app can copy its list of import problems. If the user pastes it, fix those and pack again.
