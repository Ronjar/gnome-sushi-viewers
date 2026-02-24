# GNOME Sushi Custom Viewers

Additional file preview plugins for [GNOME Sushi](https://gitlab.gnome.org/GNOME/sushi)

## Installation

Copy all `.js` files into the sushi viewers directory:

```bash
mkdir -p ~/.local/share/sushi/viewers
cp *.js ~/.local/share/sushi/viewers/
```

No restart of GNOME Shell is needed — Sushi reloads viewers on next launch (i.e. next <kbd>Space</kbd> press in Nautilus).

## Viewers

### csv.js — CSV & TSV

Tabular preview with sortable columns, auto-detected separator (`,` `;` `\t` `|`), and header row.

| | |
|---|---|
| **MIME types** | `text/csv`, `text/tab-separated-values` |
| **Requirements** | *None* |

---

### markdown.js — Markdown

Rendered markdown preview with dark theme, MathJax support, and proper typography.

| | |
|---|---|
| **MIME types** | `text/markdown`, `text/x-markdown` |
| **Requirements** | `pandoc`, `gir1.2-webkit2-4.1` |

```bash
sudo apt install pandoc gir1.2-webkit2-4.1
# Optional, for math rendering:
sudo apt install libjs-mathjax
```

---

### epub.js — EPUB Books

Rendered book preview using pandoc's EPUB reader, with extracted images and dark theme.

| | |
|---|---|
| **MIME types** | `application/epub+zip` |
| **Requirements** | `pandoc`, `unzip`, `gir1.2-webkit2-4.1` |

```bash
sudo apt install pandoc unzip gir1.2-webkit2-4.1
```

---

### tar.js — Tar Archives

Hierarchical file listing with icons, indentation, and file sizes.

| | |
|---|---|
| **MIME types** | `application/x-tar`, `application/x-compressed-tar`, `application/x-xz-compressed-tar`, `application/x-gzip`, `application/x-bzip-compressed-tar` |
| **Requirements** | `tar` (preinstalled on most systems) |

---

### zip.js — ZIP Archives

Hierarchical file listing with icons, indentation, and file sizes.

| | |
|---|---|
| **MIME types** | `application/zip`, `application/x-zip-compressed` |
| **Requirements** | `unzip` |

```bash
sudo apt install unzip
```

---

### sevenzip.js — 7-Zip & RAR Archives

Hierarchical file listing with icons, indentation, and file sizes.

| | |
|---|---|
| **MIME types** | `application/x-7z-compressed`, `application/x-rar` |
| **Requirements** | `7z` |

```bash
sudo apt install 7zip
```

---

### ics.js — iCalendar

Preview of calendar events, todos, and journal entries. Sorted by date (most recent first), completed items faded out. Shows date, location (with geo fallback), categories, recurrence, and description.

| | |
|---|---|
| **MIME types** | `text/calendar` |
| **Requirements** | *None* |

---

### vcf.js — vCard Contacts

Preview of contact cards with name, organization, email, phone, address, URL, and notes. Sorted alphabetically.

| | |
|---|---|
| **MIME types** | `text/vcard`, `text/x-vcard` |
| **Requirements** | *None* |

---

### eml.js — Email Messages

Preview of `.eml` files with subject, from, to, cc, date, attachments header and body text. Handles multipart MIME, base64, quoted-printable, and RFC 2047 encoded headers.

| | |
|---|---|
| **MIME types** | `message/rfc822` |
| **Requirements** | *None* |

---

### sqlite.js — SQLite Databases

Shows all tables with row counts, column names/types, and the first 50 rows per table in a sortable grid.

| | |
|---|---|
| **MIME types** | `application/vnd.sqlite3`, `application/x-sqlite3` |
| **Requirements** | `sqlite3` |

```bash
sudo apt install sqlite3
```

---

### drawio.js — draw.io Diagrams

Renders `.drawio` diagrams to PNG via the draw.io desktop export. Rendering takes like 2 seconds, shows a loading spinner while rendering.

| | |
|---|---|
| **MIME types** | `application/x-drawio` |
| **Requirements** | `drawio` desktop app (Snap, Flatpak, or .deb) |

```bash
# Snap:
sudo snap install drawio

# Or Flatpak:
flatpak install com.jgraph.drawio.desktop
```

Since `.drawio` is not a standard MIME type, you need to register it manually:

1. Create the MIME type definition:
    ```bash
    sudo nano /usr/share/mime/packages/application-x-drawio.xml
    ```

    ```xml
    <?xml version="1.0" encoding="UTF-8"?>
    <mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
        <mime-type type="application/x-drawio">
            <comment>draw.io Diagram</comment>
            <glob pattern="*.drawio"/>
            <glob pattern="*.dio"/>
        </mime-type>
    </mime-info>
    ```

2. Update the MIME database:
    ```bash
    sudo update-mime-database /usr/share/mime
    ```

3. Associate the MIME type with the draw.io app:
    ```bash
    sudo nano /usr/share/applications/defaults.list
    ```

    Add the following line:

    ```
    application/x-drawio=drawio.desktop
    ```

> **Note:** The viewer creates a temporary PNG next to the source file during rendering and deletes it immediately after. If using the Snap version, the file must be in a location accessible to the Snap sandbox (typically anywhere under `~/`).

---

## All Dependencies at a Glance

```bash
# Install everything in one go (Ubuntu/Debian):
sudo apt install pandoc unzip sqlite3 7zip gir1.2-webkit2-4.1
sudo snap install drawio     # or Flatpak
```

| Dependency | Used by | Notes |
|---|---|---|
| `pandoc` | markdown, epub | Markdown/EPUB → HTML conversion |
| `unzip` | zip, epub | Archive listing, EPUB image extraction |
| `sqlite3` | sqlite | Database queries |
| `7z` | sevenzip | 7z/RAR archive listing |
| `gir1.2-webkit2-4.1` | markdown, epub | HTML rendering (WebKit2 GIR bindings) |
| `drawio` | drawio | Diagram → PNG export |
| `tar` | tar | Usually preinstalled |
| `libjs-mathjax` | markdown | Optional, for math equations |
