# Bad tool vs good tool

| | Bad (`do_note`, `src/bad-example.ts`) | Good (`delete_note`) |
|---|---|---|
| Name | Vague. The model cannot tell what it does, and a search for "delete" would never find it. | Says exactly what it does, in the words a user would use. |
| Description | None. | Says when to use it, that it cannot be undone, and where to get the id (`list_notes`). |
| Input schema | `a` and `b` with no type or meaning. | A required `id` string with a description. Wrong input fails early. |
| Annotations | None, so the host cannot ask "are you sure?". | `destructiveHint: true`, so the host can ask first. |
| Errors | Unknown. | Says "No note with id X. Call list_notes to see the valid ids." so the model can recover. |

The model chooses a tool by reading its name and description, so the good version is called correctly more often.
