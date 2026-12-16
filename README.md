# PDF Reader Normal Prompt

**Folio** is a local-first PDF reader and text editor with a document agent. Rewrite a passage with a language model, review the result and ask questions about the revised PDF. Click a citation to open the source and highlight its words.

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

## Edit text and ask about changes

1. Choose **Ollama** or **ChatGPT via Codex** below the assistant input. Select a model.
2. Select text on the page and click **Edit**, or switch to **Edit PDF** and name a passage in your instruction. Try selecting the first practice sentence on page 3 and asking “Change the exercise to twelve minutes.”
3. Compare the original with the proposed wording. You can revise a replacement by typing, skip individual changes or discard the proposal. An empty replacement deletes that passage.
4. Choose **Apply to PDF**. Folio rewrites the PDF in a local worker and reopens it with PDF.js to check the edited text before replacing the working copy. You can undo and redo changes.
5. In **Ask**, try “How long is the exercise on page 3?” Click the citation to see the revised sentence. Applying, undoing or redoing an edit starts a fresh conversation and rebuilds the text index.
6. **Save PDF** downloads an edited copy. To include highlights and notes, use **Notes → Export annotated PDF**. **Document menu → Download original** always returns the file you opened.

The built-in agent handles exact replacements such as `Replace "five minutes" with "ten minutes" on page 3`. Quotes constrain the replacement to those words even when a model proposes a broader rewrite. Select one instance if the same text occurs more than once. Model proposals can include up to ten non-overlapping changes.

Edits are kept in memory until you save a copy. Existing page positions and line breaks constrain the amount of replacement text. Shorter rewrites work best. Folio may compress a line or substitute a local font when necessary. It rejects edits it cannot fit or verify. Check the layout before sharing a copy. Text editing does not apply to images, digitally signed documents, encrypted files or every embedded font and layout. It is unsuitable for secure redaction.

## How the agent works

The built-in agent works without an account, API key or model download. It reads embedded text, selects tools from the request, ranks sentences by matching terms and document frequency, and returns passages linked to their pages. Its summaries are extractive. It can compare pages side by side, generate fill-in-the-blank questions and act on explicit navigation and bookmark commands. The built-in planner understands English commands. Text search works independently.

## Choose an assistant model

Open the model picker below the question box or use **Document menu → Assistant settings**. You can switch back to **Built-in agent** at any time.

| Choice            | Where the answer runs                   | Selection                   |
| ----------------- | --------------------------------------- | --------------------------- |
| Built-in agent    | In the browser                          | Default on first use        |
| Ollama            | Your local Ollama service               | Remembered in this browser  |
| ChatGPT via Codex | OpenAI through your signed-in Codex CLI | Only for this open document |

### Local Ollama models

1. Start [Ollama](https://ollama.com/) on the same computer. Run `ollama list` to see installed models. For a small first model, run `ollama pull qwen3:1.7b`.
2. Choose **Ollama** and select an installed text model. The picker skips cloud entries and lists smaller models first. Refresh the list after installing a model.
3. Ask a question. Folio checks that the model is local and can generate text. It accepts completed answers with matching quotes. Small models can repeat themselves or return incomplete JSON.

Folio calls `http://127.0.0.1:11434` from the browser. If the connection fails, check that Ollama is running and open Folio on the loopback address printed by Vite.

### ChatGPT via Codex

1. Install the [Codex CLI](https://developers.openai.com/codex/cli/) with `npm install -g @openai/codex`. Check `codex login status`. If needed, use `codex login` and choose **Sign in with ChatGPT**. Your ChatGPT plan must include Codex access.
2. Run `npm run dev` or `npm run build` followed by `npm run preview`. Open the local HTTP address printed by Vite. Restart the server after installing the CLI if needed.
3. Choose **ChatGPT via Codex**, then pick a model from the signed-in account. Questions use your ChatGPT plan and are subject to its usage limits. No API key is required. On reload or when opening a different PDF, Folio restores the last local option.

The loopback-only server checks the [Codex sign-in method](https://developers.openai.com/codex/auth/) and retrieves available models through the [app server](https://developers.openai.com/codex/app-server/). It rejects API-key sign-ins and strips API key environment variables from child processes. PDF questions run through [Codex exec](https://developers.openai.com/codex/noninteractive/) in a temporary directory with an ephemeral, read-only session, user configuration ignored, and shell, apps, hooks and web search disabled. Authentication stays with Codex. Never put credentials in the repository or browser.

### Sources and privacy

Both model options receive the question and relevant text excerpts. ChatGPT sends them to OpenAI. Whole-document follow-ups can include the last exchange with the same model. Page and selection questions omit chat history. Selecting text limits the evidence to that selection. Ollama can request up to three additional searches or pages within scope.

Folio checks each quoted source against the evidence. A link verifies the quoted words. Review the interpretation yourself. For questions, if a provider fails or returns no verifiable quotes, Folio labels the fallback and uses the built-in agent. Edit requests require review and cannot apply arbitrary commands or modify files directly. It never switches a local question to ChatGPT. Navigation, bookmarks and fill-in-the-blank quizzes run in the browser.

## Data and limits

- PDF.js and the built-in agent run in the browser. The reader serves its fonts, worker and PDF resources locally. Folio does not upload the PDF file or include telemetry.
- The browser stores page position, bookmarks, selected highlights and notes in local storage under a SHA-256 digest of the PDF. Anyone with access to that browser profile may be able to read saved annotations. Clear site data to remove them.
- Folio keeps the full PDF, passwords and chat history in browser memory. Only the local model preference is saved. Reopen the same file to recover saved annotations. Export important work before clearing browser storage.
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

The browser tests run against the production build on loopback port 43157. They exercise navigation, password handling, uploads, citations, mobile layouts, annotation export and persistence. Automated provider tests simulate Ollama and Codex so CI needs no account or model. To verify a live provider, select it and ask **What does a sound map record?** in the sample. Check that the reply names the selected model and the citation highlights page 4. The blank encrypted test fixture uses the public test password `folio-test`.

To preview the production build run `npm run preview`. For static hosting, serve `dist/` over HTTPS or loopback HTTP. Static hosting omits the Codex bridge. Opening the files directly from disk will prevent the PDF worker from loading.

See [the sample source](art/README.md) to regenerate the illustrated PDF and [the design notes](DESIGN.md) for the interface conventions.

## License

The text writer uses [EmbedPDF PDFium](https://www.embedpdf.com/docs/pdfium/introduction) locally via WebAssembly. The build copies the package and PDFium licenses to the PDF assets directory. The application and original sample are available under the [Apache License 2.0](LICENSE). The sample uses [Newsreader](art/LICENSE-Newsreader.txt) and [Geist](art/LICENSE-Geist.txt) under the SIL Open Font License. Dependencies retain their own licenses.
