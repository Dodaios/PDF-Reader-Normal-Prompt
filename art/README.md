# The Shape of Silence

The reader ships with an eight-page field guide written for this project. The mountains, shadows, paper grain and trees are generated deterministically by `landscape.mjs`. The print layout, selectable text, chapter outline and internal links are in `book.py`. No photographs or remote assets are needed at runtime.

To rebuild the example, use Node.js, npm and uv from the repository root.

```sh
npm install --prefix tmp @fontsource/newsreader@5.3.1 @fontsource/geist@5.3.1
node art/landscape.mjs
uv run --python 3.12 --no-project --with reportlab==5.1.3 --with pillow==13.0.0 --with fonttools==4.69.1 --with brotli==1.2.1 art/book.py
```

The generator writes intermediate files to `tmp/` and the PDF to `public/the-shape-of-silence.pdf`. The font licenses are included in this directory.
