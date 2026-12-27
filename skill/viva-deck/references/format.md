# The `.viva` format, version 1

```
Cell biology 2026-11-03.viva   (a zip)
├── deck.json
├── images/
│   └── cell.png
└── sources/            (.md, .txt or .tex, UTF-8, up to 2 MB each)
    └── Lecture 4.md
```

`sources/` holds the text the questions were written from. The app uses it when the student asks why an answer is wrong. The app also opens files without it, but the script only packs them with `--no-source`.

A deck without images may also be a bare `.json` file.

## Deck

| Field | Required | Content |
|---|---|---|
| `format` | yes | `"viva"` |
| `version` | yes | `1` |
| `id` | yes | Stable id without spaces or slashes, e.g. `cellbio-2026-11-03` |
| `subject` | yes | Exactly the same in all files of a subject |
| `title` | yes | Topic of the lecture, or name of the past exam |
| `kind` | no | `lecture` (default) or `past_exam` for a whole past exam |
| `lecture_date` | recommended | `YYYY-MM-DD`; for a past exam the day it was held |
| `language` | no | `en`, `de`, ... AI feedback is written in this language |
| `sources` | no | `[{ "kind": "summary", "name": "Lecture 4.pdf" }]` |
| `exam_profile` | no | The real exam: see below |
| `questions` | yes | List of questions |

`kind` is `past_exam`, `summary`, `slides` or `other`.

```json
"exam_profile": {
  "duration_minutes": 90,
  "sections": [
    { "type": "multiple_choice", "count": 20, "points_each": 1 },
    { "type": "long_answer", "count": 2, "points_each": 10 }
  ]
}
```

## Fields of every question

| Field | Required | Content |
|---|---|---|
| `id` | yes | Unique in the deck and stable, no spaces or slashes |
| `type` | yes | `multiple_choice`, `fill_gaps`, `short_answer`, `long_answer`, `image_label` |
| `prompt` | yes | The question |
| `points` | yes | As in the real exam |
| `importance` | yes | 1 to 5 |
| `importance_reason` | recommended | The evidence for it, one line |
| `topic` | recommended | Short, and the same wording for all questions of the topic. Leave it out in past exams where it is not obvious |
| `source` | recommended | `{ "kind": "past_exam", "ref": "Exam 2024, question 3" }` |
| `explanation` | recommended | Shown after answering |
| `image` | for `image_label` | Any type may show an image: `{ "file": "images/cell.png", "alt": "...", "masks": [...] }` |

`prompt`, `text`, options, `model_answer` and `explanation` may use Markdown, and formulas between `$...$` or `$$...$$`. In JSON a backslash is written twice: `"$\\frac{1}{2}$"`. Write a dollar sign that is not a formula as `\\$`.

## multiple_choice

```json
{
  "id": "atp-site", "type": "multiple_choice", "points": 1, "importance": 5,
  "prompt": "Where does the citric acid cycle take place?",
  "options": [
    { "text": "Mitochondrial matrix", "correct": true, "why": "All of its enzymes but one are dissolved here." },
    { "text": "Cytosol", "why": "This is where glycolysis happens." }
  ]
}
```

Several options may be `correct`. The app then says that more than one can be right; wrong picks cost points. Options are shuffled. If their order matters, add `"shuffle": false`.

## fill_gaps

```json
{
  "id": "membrane-gaps", "type": "fill_gaps", "points": 2, "importance": 4,
  "prompt": "Complete the text.",
  "text": "Water moves by {{1}} towards the {{2}} solution.",
  "gaps": [
    { "id": "1", "accepted": ["osmosis"] },
    { "id": "2", "accepted": ["hypertonic", "more concentrated"] }
  ],
  "word_bank": false
}
```

Every `{{id}}` in `text` has exactly one entry in `gaps`. Do not put gaps inside formulas. A gap can have `numeric` instead of `accepted`. With `"word_bank": true` the words are offered to pick from; add wrong ones as `"distractors": ["hypotonic"]`.

## short_answer

Exactly one of these four:

| Field | For | Checked by |
|---|---|---|
| `"accepted": ["ribosome", "ribosomes"]` | a term | the app |
| `"numeric": { "value": 36, "tolerance": 2, "unit": "ATP" }` | a number | the app |
| `"list": { "required": 3, "items": [["nucleus"], ["mitochondrion", "mitochondria"], ["lysosome"], ["peroxisome"]] }` | "Name three..." | the app |
| `"key_points": [...]` with `"model_answer"` | an explanation | AI or the user |

In `list`, each item holds all accepted spellings of **one** answer. There may be more items than `required`.

## long_answer

```json
{
  "id": "action-potential", "type": "long_answer", "points": 6, "importance": 5,
  "prompt": "Describe the phases of an action potential.",
  "model_answer": "At rest ... ",
  "key_points": [
    { "text": "Depolarisation: voltage-gated sodium channels open, sodium flows in", "points": 2 },
    { "text": "Repolarisation: sodium channels inactivate, potassium flows out", "points": 2 }
  ]
}
```

The points of the key points are weights. They do not have to add up to `points`.

## image_label

```json
{
  "id": "cell-parts", "type": "image_label", "points": 3, "importance": 4,
  "prompt": "Name the marked parts of the cell.",
  "image": {
    "file": "images/cell.png",
    "masks": [{ "x": 0.80, "y": 0.10, "w": 0.18, "h": 0.06 }]
  },
  "modes": ["word_bank", "type", "click"],
  "targets": [
    { "id": "nucleus", "x": 0.45, "y": 0.50, "accepted": ["nucleus", "cell nucleus"], "radius": 0.10 }
  ],
  "distractors": ["Golgi apparatus"]
}
```

- `modes`: `type` (type each name), `word_bank` (pick from a list), `click` (the app names a part, the user clicks it). List those that fit, easiest first. The app rotates through them. Put the one the exam uses last, because mock exams use the last one.
- `targets`: `x`, `y` is the marker. The clickable area is a circle with `radius` (fraction of the image **width**, default 0.05), or an outline: `"polygon": [[0.3, 0.4], [0.5, 0.4], [0.4, 0.6]]`.
- `accepted`: the first name is the one shown in the word bank and as the solution.
- `masks`: `x`, `y` is the top left corner, `w`, `h` the size.
