# PDF Reader Normal Prompt

**Folio** is a local-first PDF reader with a document agent. Ask it to find a passage, compare pages, make a quiz, or bookmark a topic. Click a citation to open the source and highlight its words.

![Folio showing the sample field guide, page thumbnails and assistant](docs/reader.png)

## Run it

Use Node.js 24 and npm.

```sh
git clone https://github.com/Dodaios/PDF-Reader-Normal-Prompt.git
cd PDF-Reader-Normal-Prompt
npm ci
npm run dev
```

Open the loopback address printed by Vite. Choose **Open PDF** or drop a PDF onto the window. An original eight-page field guide opens on first launch so you can try the reader immediately.

- Ask **What is a sound map?** and click a page reference.
- Try **Compare pages 4 and 8** or **Bookmark the page about sound maps**.
- Select a passage to ask about it, highlight it or attach a note.
- Open **Notes** to review annotations or export a separate PDF. Highlights are painted into the copy and comments use PDF text annotations. The document menu downloads the unchanged original.
- Use the bottom toolbar to pan, select, annotate, bookmark or enter focus mode. On narrow screens the two side panels open from the top bar.

| Shortcut                        | Action                                     |
| ------------------------------- | ------------------------------------------ |
| Ctrl or Cmd + O                 | Open a PDF                                 |
| Ctrl or Cmd + F                 | Search the document                        |
| Enter / Shift + Enter in search | Next / previous match                      |
| Left / right arrow              | Previous / next page                       |
| Home / End                      | First / last page                          |
| B                               | Toggle bookmark                            |
| Esc                             | Exit the current tool, panel or focus mode |
| ?                               | Show shortcuts                             |

## How the agent works

The built-in agent works without an account, API key or model download. It reads embedded text, selects tools from the request, ranks sentences by matching terms and document frequency, and returns passages linked to their pages. Its summaries are extractive. It can compare pages side by side, generate fill-in-the-blank questions and act on explicit navigation and bookmark commands. The built-in planner understands English commands. Text search works independently.

For generated answers, choose **Assistant settings → Find local models**. This optional mode requires a running Ollama service on `127.0.0.1:11434` that accepts the reader's origin. Select an installed local model that can produce JSON. The app excludes models marked as remote or cloud. It checks the model list again before each question.

The model gets excerpts, the question and limited context from the previous exchange. It can request additional searches or pages within the selected scope, up to three times. It cannot change the document, run commands or browse the web. Answers with no verifiable quotes fall back to the built-in agent. A quote match establishes that the words appear in the evidence. Check the citation to judge the model's interpretation.

## Data and limits

- PDF.js and the built-in agent run in the browser. The reader serves its fonts, worker and PDF resources locally. It has no upload endpoint or telemetry.
- The browser stores page position, bookmarks, selected highlights and notes in local storage under a SHA-256 digest of the PDF. Anyone with access to that browser profile may be able to read saved annotations. Clear site data to remove them.
- Full PDF files, passwords, chat history and model choices stay in memory for the session. Reopen the same file to recover saved annotations. Export important work before clearing browser storage.
- The reader displays scans. Search and question answering need an embedded text layer. Run OCR on image-only PDFs first. Unusual reading order or missing font mappings can reduce extraction quality.
- Password-protected PDFs can be read after unlocking. Exporting encrypted PDFs is unsupported. Annotations in the copy may display differently across viewers. Editing a signed file can invalidate its signatures.
- The app renders pages near the viewport and indexes text across the document. Very large documents may take time and memory to index.

## Build and test

```sh
npm run lint
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
```

The browser tests run against the production build on loopback port 43157. They exercise navigation, password handling, uploads, citations, mobile layouts, annotation export and persistence. The optional model tests use simulated Ollama responses. The blank encrypted test fixture uses the public test password `folio-test`.

To preview the production build run `npm run preview`. For static hosting, serve `dist/` over HTTPS or loopback HTTP. Opening the files directly from disk will prevent the PDF worker from loading.

See [the sample source](art/README.md) to regenerate the illustrated PDF and [the design notes](DESIGN.md) for the interface conventions.

## License

The application and original sample are available under the [Apache License 2.0](LICENSE). The sample uses [Newsreader](art/LICENSE-Newsreader.txt) and [Geist](art/LICENSE-Geist.txt) under the SIL Open Font License. Dependencies retain their own licenses.
