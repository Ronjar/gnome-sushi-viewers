const {Gdk, GLib, GObject, Gio, Gtk} = imports.gi;

var WebKit2;
try {
    imports.gi.versions.WebKit2 = '4.1';
    WebKit2 = imports.gi.WebKit2;
} catch(e) {
}

function _isAvailable() {
    return WebKit2 !== undefined;
}

const Renderer = imports.ui.renderer;

const CSS_BASE = `
    body {
        font-family: 'Cantarell', 'Segoe UI', sans-serif;
        font-size: 15px;
        line-height: 1.6;
        padding: 24px 32px;
        margin: 0;
        max-width: 800px;
    }
    h1, h2, h3, h4, h5, h6 {
        margin-top: 1.2em;
        margin-bottom: 0.4em;
        font-weight: 600;
    }
    h1 { font-size: 1.8em; padding-bottom: 0.3em; }
    h2 { font-size: 1.4em; padding-bottom: 0.2em; }
    h3 { font-size: 1.2em; }
    p { margin: 0.6em 0; }
    a { text-decoration: none; }
    a:hover { text-decoration: underline; }
    code {
        font-family: 'Source Code Pro', 'Fira Code', 'Noto Mono', monospace;
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 0.9em;
    }
    pre {
        border-radius: 6px;
        padding: 14px 18px;
        overflow-x: auto;
        margin: 0.8em 0;
    }
    pre code {
        background: none;
        padding: 0;
        font-size: 0.88em;
        line-height: 1.5;
    }
    blockquote {
        border-left-width: 4px;
        border-left-style: solid;
        margin: 0.8em 0;
        padding: 0.4em 1em;
        border-radius: 0 4px 4px 0;
    }
    table {
        border-collapse: collapse;
        margin: 0.8em 0;
        width: 100%;
    }
    th, td {
        padding: 8px 12px;
        text-align: left;
    }
    th { font-weight: 600; }
    img { max-width: 100%; border-radius: 4px; }
    figure { margin: 1em 0; padding: 0; clear: both; }
    figure img { display: block; }
    figcaption { font-size: 0.85em; color: #888; margin-top: 0.3em; }
    hr { border: none; margin: 1.5em 0; }
    ul, ol { padding-left: 1.8em; margin: 0.5em 0; }
    li { margin: 0.2em 0; }
    li > ul, li > ol { margin: 0.1em 0; }
`;

const CSS_DARK = `
    body { color: #d4d4d4; background: transparent; }
    h1, h2, h3, h4, h5, h6 { color: #e0e0e0; }
    h1 { border-bottom: 1px solid #444; }
    h2 { border-bottom: 1px solid #333; }
    a { color: #6ca4e8; }
    code { background: rgba(255,255,255,0.08); }
    pre { background: rgba(255,255,255,0.06); border: 1px solid #383838; }
    blockquote { border-left-color: #555; color: #aaa; background: rgba(255,255,255,0.03); }
    th, td { border: 1px solid #444; }
    th { background: rgba(255,255,255,0.08); }
    tr:nth-child(even) { background: rgba(255,255,255,0.03); }
    hr { border-top: 1px solid #444; }
`;

var Klass = _isAvailable() ? GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        fullscreen: GObject.ParamSpec.boolean('fullscreen', '', '',
                                              GObject.ParamFlags.READABLE,
                                              false),
        ready: GObject.ParamSpec.boolean('ready', '', '',
                                         GObject.ParamFlags.READABLE,
                                         false),
    },
}, class EpubRenderer extends WebKit2.WebView {
    get ready() {
        return !!this._ready;
    }

    get fullscreen() {
        return !!this._fullscreen;
    }

    _init(file) {
        super._init();

        this.connect('context-menu', function() { return true; });

        let settings = this.get_settings();
        settings.allow_file_access_from_file_urls = true;

        /* make WebView background transparent */
        let bgColor = new Gdk.RGBA();
        bgColor.parse('rgba(0,0,0,0)');
        this.set_background_color(bgColor);

        this._renderEpub(file);
    }

    _renderEpub(file) {
        let path = file.get_path();

        /* Create temp dir for extracted images */
        let tmpDir = GLib.dir_make_tmp('sushi-epub-XXXXXX');
        this._tmpDir = tmpDir;

        /* Extract images from EPUB so they render in the HTML */
        try {
            GLib.spawn_command_line_sync(
                `unzip -o -j "${path}" "*.jpg" "*.jpeg" "*.png" "*.gif" "*.svg" "*.webp" -d "${tmpDir}"`);
        } catch (e) {
            /* no images or unzip failed – not critical */
        }

        let [tmpFd, tmpPath] = GLib.file_open_tmp('sushi-epub-XXXXXX.html');
        GLib.close(tmpFd);
        this._tmpPath = tmpPath;

        let headerPath = this._writeHeaderFile(tmpPath);
        let templatePath = this._writeTemplateFile(tmpPath);

        let loaded = false;
        try {
            let cmd = 'pandoc'
                + ' --template="' + templatePath + '"'
                + ' -H "' + headerPath + '"'
                + ' --no-highlight'
                + ' --from=epub'
                + ' --extract-media="' + tmpDir + '"'
                + ' -o "' + tmpPath + '"'
                + ' "' + path + '"';
            let [success, _stdout, _stderr, exitStatus] =
                GLib.spawn_command_line_sync(cmd);

            if (success && exitStatus === 0) {
                let tmpFile = Gio.File.new_for_path(tmpPath);
                this.load_uri(tmpFile.get_uri());
                loaded = true;
            }
        } catch (e) {
            /* pandoc not available */
        }

        try { GLib.unlink(headerPath); } catch(e) {}
        try { GLib.unlink(templatePath); } catch(e) {}

        if (!loaded) {
            this.load_html(
                '<html><body style="color:#d4d4d4;background:transparent;font-family:sans-serif;padding:24px;">'
                + '<p>Error rendering EPUB. Is pandoc installed?</p></body></html>',
                file.get_parent().get_uri() + '/');
        }

        this._ready = true;
        this.notify('ready');
    }

    _writeTemplateFile(tmpBase) {
        let templatePath = tmpBase + '.tpl';
        let tpl = '<!DOCTYPE html>\n'
            + '<html>\n'
            + '<head>\n'
            + '<meta charset="utf-8">\n'
            + '$for(header-includes)$\n'
            + '$header-includes$\n'
            + '$endfor$\n'
            + '</head>\n'
            + '<body>\n'
            + '$body$\n'
            + '</body>\n'
            + '</html>\n';
        GLib.file_set_contents(templatePath, tpl);
        return templatePath;
    }

    _writeHeaderFile(tmpBase) {
        let headerPath = tmpBase + '.hdr';
        let content = '<style>\n'
            + CSS_BASE + '\n'
            + CSS_DARK + '\n'
            + '</style>\n';
        GLib.file_set_contents(headerPath, content);
        return headerPath;
    }

    get moveOnClick() {
        return false;
    }
}) : undefined;

var mimeTypes = [];
if (_isAvailable())
    mimeTypes = [
        'application/epub+zip',
    ];
